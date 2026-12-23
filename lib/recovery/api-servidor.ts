import { createHash } from 'node:crypto'
import { decryptSecret, getTenantConfigWithFallback } from '@/lib/config'
import {
  apiActiva,
  cabecerasApi,
  leerResultadosApi,
  payloadEstado,
  payloadExportacion,
  validarConfigApi,
  type ConfigApiRecobro,
} from './api'
import {
  aplicarFilasResultado,
  datosDeCasosRevisados,
  ErrorRecobro,
  reclamarRevisados,
  revertirReclamo,
  type cliente,
  type ResultadoImportado,
} from './servidor'
import { pausarAccesosDeCasos } from './acceso'

// RECOBRO — canal API (RC-4 del plan 2026-12). Capa de servidor.
//
// Reglas para no duplicar ni perder casos:
//   · apagado por defecto: sin RECOBROS_API_ACTIVA en Integraciones no se llama a ninguna API;
//   · la URL, las rutas y la cabecera viven en `recovery_agencies.config`; el token va cifrado;
//   · exportar reclama revisado → enviado antes de la llamada; si falla, revierte a revisado;
//   · una fila con error o dudosa de la respuesta NO se aplica; los rechazos vuelven a revisado;
//   · todo pasa por `aplicarFilasResultado`: mismas transiciones y versión optimista que el CSV;
//   · queda registro en recovery_events y recovery_exports (api_export / api_sync).

type Sb = ReturnType<typeof cliente>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TIMEOUT_API_MS = 8000

type CtxApi = { agencia: { id: string; nombre: string }; config: ConfigApiRecobro; token: string | null }

async function leerAgenciaConfig(sb: Sb, tenantId: string, agencyId: string): Promise<CtxApi> {
  const cfg = await getTenantConfigWithFallback(tenantId, true)
  if (!apiActiva(cfg)) {
    throw new ErrorRecobro(
      'El canal API de recobro está apagado en esta subcuenta. Actívalo en Configuración › Integraciones › Recobro con agencias.'
    )
  }
  const { data, error } = await sb
    .from('recovery_agencies')
    .select('id, nombre, activa, canal, config')
    .eq('id', agencyId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la agencia: ${error.message}`)
  if (!data || !data.activa) throw new ErrorRecobro('La agencia no existe o está inactiva.')
  if (data.canal !== 'api') {
    throw new ErrorRecobro('Esta agencia no usa el canal API. Cambia el canal o usa su método de envío.')
  }
  const guardada = (data.config && typeof data.config === 'object' ? data.config : {}) as Record<string, unknown>
  let token: string | null = null
  if (typeof guardada.api_token === 'string' && guardada.api_token) {
    try {
      token = decryptSecret(guardada.api_token)
    } catch {
      throw new ErrorRecobro('No se pudo descifrar el token de la agencia. Vuelve a guardarlo.', 422)
    }
  }
  const valida = validarConfigApi({
    baseUrl: guardada.base_url,
    exportPath: guardada.export_path,
    statusPath: guardada.status_path,
    authHeader: guardada.auth_header,
    token,
  })
  if (!valida.ok) throw new ErrorRecobro(`La configuración API de la agencia no es válida: ${valida.error}`)
  return {
    agencia: { id: String(data.id), nombre: String(data.nombre) },
    config: valida.config,
    token: valida.token,
  }
}

async function postApi(
  config: ConfigApiRecobro,
  token: string | null,
  ruta: string,
  payload: unknown
): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(config.baseUrl + ruta, {
      method: 'POST',
      headers: cabecerasApi(config, token),
      body: JSON.stringify(payload),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_API_MS),
    })
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    throw new Error(timeout ? 'la API no respondió a tiempo' : 'no se pudo conectar con la API')
  }
  if (!res.ok) throw new Error(`la API respondió ${res.status}`)
  let texto = ''
  try {
    texto = await res.text()
  } catch {
    throw new Error('no se pudo leer la respuesta de la API')
  }
  if (texto.length > 2_000_000) throw new Error('la respuesta de la API es demasiado grande')
  try {
    return JSON.parse(texto)
  } catch {
    throw new Error('la respuesta de la API no es JSON válido')
  }
}

export type ResultadoExportacionApi = {
  casos: number
  aceptados: number
  rechazados: number
  aplicados: number
  externos: number
  errores: { idCaso: string; error: string }[]
  aviso: string | null
}

export async function exportarCasosApi(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  agencyIdInput: unknown
): Promise<ResultadoExportacionApi> {
  const agencyId = typeof agencyIdInput === 'string' ? agencyIdInput.trim() : ''
  if (!UUID.test(agencyId)) throw new ErrorRecobro('Elige la agencia a la que se exportan los casos.')
  const ctx = await leerAgenciaConfig(sb, tenantId, agencyId)

  const { filas, ids, hoy } = await datosDeCasosRevisados(sb, tenantId, agencyId)
  if (ids.length === 0) {
    throw new ErrorRecobro('No hay casos revisados para esta agencia. Aprueba primero los borradores.')
  }

  // Reclamo atómico antes del efecto externo (igual que el correo): si la API falla, se revierte.
  const reclamados = await reclamarRevisados(sb, tenantId, agencyId, ids)
  if (reclamados.length !== ids.length) {
    await revertirReclamo(sb, tenantId, reclamados)
    throw new ErrorRecobro(
      'Algún caso cambió de estado mientras se preparaba el envío. Recarga la pantalla y repite.',
      409
    )
  }

  const payload = payloadExportacion(ctx.agencia.nombre, filas)
  let respuesta: unknown
  try {
    respuesta = await postApi(ctx.config, ctx.token, ctx.config.exportPath, payload)
  } catch (e) {
    const motivo = e instanceof Error ? e.message : 'error desconocido'
    const errReversion = await revertirReclamo(sb, tenantId, ids)
    if (errReversion) {
      console.error('[recobro-api] falló la exportación y no se pudo revertir:', errReversion)
      throw new ErrorRecobro(
        `No se pudo exportar por API (${motivo}) y los casos quedaron marcados como enviados. Revísalos antes de reintentar.`,
        500
      )
    }
    throw new ErrorRecobro(`No se pudo exportar por API: ${motivo}.`, 422)
  }

  const leida = leerResultadosApi(respuesta, { exigirEstado: false, idsPermitidos: ids })
  let aviso: string | null = leida.error
    ? `La API aceptó el envío, pero su respuesta no se pudo leer: ${leida.error}`
    : null
  const idsSet = new Set(ids)
  const resultado = leida.filas

  // Los casos que la API rechaza explícitamente vuelven a revisado para corregirlos y reintentar.
  const rechazadas = resultado.filter((f) => f.error && f.idCaso && idsSet.has(f.idCaso))
  const idsRechazados = [...new Set(rechazadas.map((f) => f.idCaso))]
  if (idsRechazados.length > 0) {
    const errReversion = await revertirReclamo(sb, tenantId, idsRechazados)
    if (errReversion) {
      aviso =
        aviso ?? `La API rechazó ${idsRechazados.length} caso(s) y no se pudieron devolver a revisado: ${errReversion}`
    } else {
      const { error: errEventos } = await sb.from('recovery_events').insert(
        rechazadas.map((f) => ({
          tenant_id: tenantId,
          case_id: f.idCaso,
          tipo: 'estado',
          estado: 'revisado',
          detalle: `API rechazó el caso: ${f.error}`.slice(0, 500),
          actor: userId,
        }))
      )
      if (errEventos) aviso = aviso ?? 'La API rechazó algún caso, pero no se pudo guardar el historial.'
    }
  }

  // Identificador externo de la agencia: solo se guarda si la API lo devuelve.
  let externos = 0
  for (const f of resultado) {
    if (f.error || !f.idExterno || !f.idCaso || !idsSet.has(f.idCaso)) continue
    const { error: errExt } = await sb
      .from('recovery_cases')
      .update({ external_id: f.idExterno })
      .eq('id', f.idCaso)
      .eq('tenant_id', tenantId)
      .eq('agency_id', agencyId)
      .in('estado', ['enviado', 'en_recobro'])
    if (errExt) {
      aviso =
        aviso ??
        (errExt.code === '23505'
          ? 'El identificador externo ya estaba asignado a otro caso: no se guardó.'
          : `No se pudo guardar un identificador externo: ${errExt.message}`)
    } else externos++
  }

  // Estados devueltos en la propia exportación (si los trae): misma puerta que el CSV.
  const conEstado = resultado.filter(
    (f) => !f.error && f.estadoNuevo && f.tieneEstado && f.idCaso && idsSet.has(f.idCaso)
  )
  const aplicacion =
    conEstado.length > 0
      ? await aplicarFilasResultado(sb, tenantId, userId, conEstado, {
          aplicar: true,
          agencyId,
          prefijoDetalle: 'API · ',
        })
      : { filas: [], aplicados: 0, errores: 0, avisos: [] }
  if (aplicacion.errores > 0) {
    aviso = aviso ?? `${aplicacion.errores} estado(s) devuelto(s) por la API no se pudieron aplicar.`
  }
  if (aplicacion.avisos.length > 0) {
    aviso = aviso ? `${aviso} · ${aplicacion.avisos.join(' · ')}` : aplicacion.avisos.join(' · ')
  }

  const rechazadosSet = new Set(idsRechazados)
  const idsEnviados = ids.filter((id) => !rechazadosSet.has(id))
  let avisoHistorial: string | null = null
  if (idsEnviados.length > 0) {
    const { error: errEventos } = await sb.from('recovery_events').insert(
      idsEnviados.map((id) => ({
        tenant_id: tenantId,
        case_id: id,
        tipo: 'exportado_api',
        estado: 'enviado',
        detalle: `Exportado por API a ${ctx.agencia.nombre} (${hoy})`,
        actor: userId,
      }))
    )
    if (errEventos) avisoHistorial = 'Los casos se exportaron, pero no se pudo guardar el historial.'
  }

  const huella = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  const { error: errExport } = await sb.from('recovery_exports').insert({
    tenant_id: tenantId,
    agency_id: agencyId,
    tipo: 'api_export',
    filas: ids.length,
    huella,
    detalle: {
      casos: ids,
      agencia: agencyId,
      aceptados: idsEnviados.length,
      rechazados: idsRechazados.length,
      aplicados: aplicacion.aplicados,
      externos,
      respuesta_ilegible: leida.error ?? null,
    },
    actor: userId,
  })
  if (errExport || avisoHistorial) {
    aviso = aviso ?? avisoHistorial ?? 'La exportación se hizo, pero no se pudo guardar el registro de auditoría.'
  }

  // Pausa automática del acceso (si el interruptor está encendido); nunca tumba la exportación.
  const pausa = await pausarAccesosDeCasos(sb, tenantId, userId, idsEnviados)
  if (pausa.avisos.length > 0) {
    aviso = aviso ? `${aviso} · ${pausa.avisos.join(' · ')}` : pausa.avisos.join(' · ')
  }

  return {
    casos: ids.length,
    aceptados: idsEnviados.length,
    rechazados: idsRechazados.length,
    aplicados: aplicacion.aplicados,
    externos,
    errores: resultado
      .filter((f) => f.error)
      .map((f) => ({ idCaso: f.idCaso || `ext:${f.idExterno ?? ''}`, error: f.error ?? '' })),
    aviso,
  }
}

export type ResultadoSincronizacionApi = {
  consultados: number
  recibidos: number
  aplicados: number
  errores: number
  filas: ResultadoImportado[]
  aviso: string | null
}

export async function sincronizarEstadoApi(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  agencyIdInput: unknown
): Promise<ResultadoSincronizacionApi> {
  const agencyId = typeof agencyIdInput === 'string' ? agencyIdInput.trim() : ''
  if (!UUID.test(agencyId)) throw new ErrorRecobro('Elige la agencia que se va a sincronizar.')
  const ctx = await leerAgenciaConfig(sb, tenantId, agencyId)

  const { data: casos, error } = await sb
    .from('recovery_cases')
    .select('id, external_id, sale_id')
    .eq('tenant_id', tenantId)
    .eq('agency_id', agencyId)
    .in('estado', ['enviado', 'en_recobro'])
    .order('created_at', { ascending: true })
    .limit(200)
  if (error) throw new Error(`No se pudieron leer los casos abiertos: ${error.message}`)
  const abiertos = (casos ?? []) as { id: string; external_id: string | null; sale_id: string }[]
  if (abiertos.length === 0) {
    return { consultados: 0, recibidos: 0, aplicados: 0, errores: 0, filas: [], aviso: null }
  }

  const payload = payloadEstado(
    ctx.agencia.nombre,
    abiertos.map((c) => ({ id: c.id, externalId: c.external_id ?? null }))
  )
  let respuesta: unknown
  try {
    respuesta = await postApi(ctx.config, ctx.token, ctx.config.statusPath, payload)
  } catch (e) {
    const motivo = e instanceof Error ? e.message : 'error desconocido'
    throw new ErrorRecobro(`No se pudo sincronizar el estado por API: ${motivo}.`, 422)
  }
  const leida = leerResultadosApi(respuesta, {
    exigirEstado: true,
    idsPermitidos: abiertos.map((c) => c.id),
  })
  if (leida.error) {
    throw new ErrorRecobro(`La API de la agencia devolvió una respuesta no válida: ${leida.error}`, 422)
  }

  const aplicacion = await aplicarFilasResultado(sb, tenantId, userId, leida.filas, {
    aplicar: true,
    agencyId,
    prefijoDetalle: 'API · ',
  })

  const huella = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  const { error: errExp } = await sb.from('recovery_exports').insert({
    tenant_id: tenantId,
    agency_id: agencyId,
    tipo: 'api_sync',
    filas: leida.filas.length,
    huella,
    detalle: {
      consultados: abiertos.length,
      recibidos: leida.filas.length,
      aplicados: aplicacion.aplicados,
      errores: aplicacion.errores,
    },
    actor: userId,
  })
  const avisosSync = [
    errExp ? 'La sincronización se aplicó, pero no se pudo guardar el registro de auditoría.' : null,
    ...aplicacion.avisos,
  ].filter((x): x is string => !!x)
  return {
    consultados: abiertos.length,
    recibidos: leida.filas.length,
    aplicados: aplicacion.aplicados,
    errores: aplicacion.errores,
    filas: aplicacion.filas,
    aviso: avisosSync.length > 0 ? [...new Set(avisosSync)].join(' · ') : null,
  }
}

export type ResultadoLoteApi = {
  agencias: { agencia: string; omitida?: boolean; consultados?: number; aplicados?: number; error?: string }[]
  total: number
}

/**
 * Sincroniza el estado de todas las agencias activas con canal API de una subcuenta. Se usa en el
 * cron diario. Una agencia que falla no impide las demás y un corte de presupuesto se declara.
 */
export async function sincronizarAgenciasApi(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  deadlineMs?: number
): Promise<ResultadoLoteApi> {
  const { data: agencias, error } = await sb
    .from('recovery_agencies')
    .select('id, nombre')
    .eq('tenant_id', tenantId)
    .eq('activa', true)
    .eq('canal', 'api')
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las agencias: ${error.message}`)

  const salida: ResultadoLoteApi['agencias'] = []
  let total = 0
  for (const a of agencias ?? []) {
    const nombre = String(a.nombre ?? 'Agencia')
    if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
      salida.push({ agencia: nombre, omitida: true })
      continue
    }
    try {
      const res = await sincronizarEstadoApi(sb, tenantId, userId, a.id)
      salida.push({ agencia: nombre, consultados: res.consultados, aplicados: res.aplicados })
      total += res.aplicados
      if (res.aviso) console.warn('[recobro-api]', nombre, res.aviso)
    } catch (e) {
      salida.push({ agencia: nombre, error: e instanceof Error ? e.message : 'Error al sincronizar por API' })
    }
  }
  return { agencias: salida, total }
}
