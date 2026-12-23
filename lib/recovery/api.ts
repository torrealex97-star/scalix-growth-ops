// RECOBRO — canal API (RC-4 del plan 2026-12). Lógica PURA, sin BD ni red.
//
// No está atado a ninguna empresa de recobro: cada agencia con canal `api` guarda su URL base y sus
// rutas en `recovery_agencies.config`. El contrato es JSON y simétrico al CSV:
//   · exportar:   POST {base}{exportPath}   { agencia, casos: [...] } -> { resultados: [...] }
//   · estado:     POST {base}{statusPath}   { agencia, casos: [...] } -> { resultados: [...] }
// Cada fila de `resultados` admite `id_caso` o `external_id`, `estado`, `importe_recuperado`, `fecha`,
// `nota` y `error`. Una fila dudosa se marca con error y NO se aplica (ante la duda, no se decide).

import { estadoDesdeAgencia, type EstadoCaso, type FilaExportacion, type FilaImportacion } from './casos'

type Cfg = Record<string, string | undefined>

/** Interruptor por subcuenta (Configuración › Integraciones): apagado por defecto. */
export function apiActiva(cfg: Cfg): boolean {
  return /^(1|true)$/i.test((cfg.RECOBROS_API_ACTIVA ?? '').trim())
}

export type ConfigApiRecobro = {
  baseUrl: string
  exportPath: string
  statusPath: string
  authHeader: string
}

export type ResultadoConfigApi =
  { ok: true; config: ConfigApiRecobro; token: string | null } | { ok: false; error: string }

const MAX_TOKEN = 4000

function hostBloqueado(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }
  if (h === '::1') return true
  if (h.includes(':')) {
    if (/^f[cd][0-9a-f]{0,2}:/.test(h)) return true
    if (/^fe[89ab][0-9a-f]?:/.test(h)) return true
  }
  return false
}

function normalizarRuta(raw: unknown, defecto: string, nombre: string): { ruta: string } | { error: string } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return { ruta: defecto }
  if (typeof raw !== 'string') return { error: `La ${nombre} debe ser texto.` }
  const ruta = raw.trim()
  if (
    ruta.length > 200 ||
    !ruta.startsWith('/') ||
    ruta.startsWith('//') ||
    /[?#\s]/.test(ruta) ||
    ruta.includes('..') ||
    ruta.includes('\\')
  ) {
    return { error: `La ${nombre} debe empezar por «/» y no llevar «?», «#», espacios ni «..».` }
  }
  return { ruta: ruta.replace(/\/+$/, '') || '/' }
}

/**
 * Valida la configuración de una agencia API. Exige HTTPS y rechaza hosts locales o privados
 * (la URL la escribe un administrador y la llama el servidor: no se abre un SSRF interno).
 */
export function validarConfigApi(input: {
  baseUrl?: unknown
  exportPath?: unknown
  statusPath?: unknown
  authHeader?: unknown
  token?: unknown
}): ResultadoConfigApi {
  const baseRaw = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : ''
  if (!baseRaw) return { ok: false, error: 'La URL base de la API es obligatoria.' }
  if (baseRaw.length > 500) return { ok: false, error: 'La URL base de la API es demasiado larga.' }
  let url: URL
  try {
    url = new URL(baseRaw)
  } catch {
    return { ok: false, error: 'La URL base de la API no es válida.' }
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'La URL base de la API debe usar HTTPS.' }
  if (url.username || url.password) return { ok: false, error: 'La URL base no puede llevar usuario ni contraseña.' }
  if (url.search || url.hash) return { ok: false, error: 'La URL base no puede llevar parámetros ni fragmentos.' }
  if (hostBloqueado(url.hostname))
    return { ok: false, error: 'La URL base de la API apunta a un host local o privado.' }
  const baseUrl = (url.origin + url.pathname).replace(/\/+$/, '')
  if (!baseUrl) return { ok: false, error: 'La URL base de la API no es válida.' }

  const exportPath = normalizarRuta(input.exportPath, '/export', 'ruta de exportación')
  if ('error' in exportPath) return { ok: false, error: exportPath.error }
  const statusPath = normalizarRuta(input.statusPath, '/status', 'ruta de estado')
  if ('error' in statusPath) return { ok: false, error: statusPath.error }

  const authHeader =
    input.authHeader === undefined || input.authHeader === null || input.authHeader === ''
      ? 'Authorization'
      : typeof input.authHeader === 'string'
        ? input.authHeader.trim()
        : ''
  if (!/^[A-Za-z0-9-]{1,40}$/.test(authHeader)) {
    return { ok: false, error: 'La cabecera de autorización solo admite letras, números y guiones.' }
  }

  let token: string | null = null
  if (input.token !== undefined && input.token !== null) {
    if (typeof input.token !== 'string') return { ok: false, error: 'El token debe ser texto.' }
    const limpio = input.token.trim()
    if (/[\r\n]/.test(limpio)) return { ok: false, error: 'El token no puede tener saltos de línea.' }
    if (limpio.length > MAX_TOKEN) return { ok: false, error: 'El token es demasiado largo.' }
    token = limpio || null
  }

  return {
    ok: true,
    config: { baseUrl, exportPath: exportPath.ruta, statusPath: statusPath.ruta, authHeader },
    token,
  }
}

export function cabecerasApi(config: ConfigApiRecobro, token: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (token) headers[config.authHeader] = `Bearer ${token}`
  return headers
}

export type CasoApiPayload = {
  id_caso: string
  referencia: string
  contacto: string
  email: string
  telefono: string
  producto: string
  deuda_vencida: number
  deuda_futura: number
  moneda: string
  vencimiento_mas_antiguo: string
  notas: string
}

export function payloadExportacion(
  agencia: string,
  filas: readonly FilaExportacion[]
): { agencia: string; casos: CasoApiPayload[] } {
  return {
    agencia,
    casos: filas.map((f) => ({
      id_caso: f.idCaso,
      referencia: f.referencia,
      contacto: f.contacto,
      email: f.email,
      telefono: f.telefono,
      producto: f.producto,
      deuda_vencida: f.deudaVencida,
      deuda_futura: f.deudaFutura,
      moneda: f.moneda,
      vencimiento_mas_antiguo: f.vencimientoMasAntiguo,
      notas: f.notas,
    })),
  }
}

export function payloadEstado(
  agencia: string,
  casos: readonly { id: string; externalId: string | null }[]
): { agencia: string; casos: { id_caso: string; external_id: string | null }[] } {
  return {
    agencia,
    casos: casos.map((c) => ({ id_caso: c.id, external_id: c.externalId })),
  }
}

export type FilaResultadoApi = FilaImportacion & {
  idExterno: string | null
  tieneEstado: boolean
}

const FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/

function textoRecortado(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * Lee la lista `resultados` de una respuesta de la agencia. En exportación el estado es opcional
 * (la agencia puede devolver solo `external_id`); en sincronización de estado es obligatorio.
 * Un id repetido invalida todas sus filas y un id fuera de `idsPermitidos` se rechaza.
 */
export function leerResultadosApi(
  raw: unknown,
  opts: { exigirEstado?: boolean; idsPermitidos?: readonly string[] } = {}
): { filas: FilaResultadoApi[]; error: string | null } {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { resultados?: unknown }).resultados)) {
    return { filas: [], error: 'La respuesta de la API no trae la lista «resultados».' }
  }
  const lista = (raw as { resultados: unknown[] }).resultados
  if (lista.length > 5000) {
    return { filas: [], error: 'La respuesta de la API trae demasiadas filas (máximo 5000).' }
  }
  const permitidos = opts.idsPermitidos ? new Set(opts.idsPermitidos) : null
  const vistos = new Map<string, number>()

  const filas: FilaResultadoApi[] = lista.map((item, n) => {
    const linea = n + 1
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const idCaso = textoRecortado(obj.id_caso, 120)
    const idExterno = textoRecortado(obj.external_id, 200) || null
    const estadoRaw = textoRecortado(obj.estado, 80)
    const errorAgencia = textoRecortado(obj.error, 500)
    const estadoNuevo: EstadoCaso | null = estadoRaw ? estadoDesdeAgencia(estadoRaw) : null
    const tieneEstado = estadoRaw !== ''

    let error: string | null = errorAgencia ? `API: ${errorAgencia}` : null
    if (!idCaso && !idExterno && !error) error = 'Falta id_caso o external_id.'
    if (idCaso && permitidos && !permitidos.has(idCaso)) error = error ?? 'El caso no pertenece a este envío.'
    if (!error) {
      if (estadoRaw && !estadoNuevo) error = `Estado desconocido: «${estadoRaw}».`
      else if (!estadoRaw && opts.exigirEstado) error = 'Falta el estado.'
    }

    let importe: number | null = null
    const importeRaw = obj.importe_recuperado
    if (importeRaw !== undefined && importeRaw !== null && importeRaw !== '') {
      const num =
        typeof importeRaw === 'number'
          ? importeRaw
          : typeof importeRaw === 'string'
            ? Number(importeRaw.trim().replace(',', '.'))
            : NaN
      if (!Number.isFinite(num) || num < 0) error = error ?? `Importe no válido: «${String(importeRaw)}».`
      else importe = Math.round(num * 100) / 100
    }

    const fechaRaw = textoRecortado(obj.fecha, 20) || null
    if (fechaRaw && !FECHA_DIA.test(fechaRaw)) error = error ?? `Fecha no válida (YYYY-MM-DD): «${fechaRaw}».`

    const nota = textoRecortado(obj.nota, 500) || null

    const clave = idCaso || (idExterno ? `ext:${idExterno}` : '')
    if (clave) {
      const previa = vistos.get(clave)
      if (previa !== undefined) error = error ?? `Caso repetido en la respuesta (ya aparecía en la línea ${previa}).`
      else vistos.set(clave, linea)
    }

    return {
      linea,
      idCaso,
      idExterno,
      estado: estadoRaw,
      estadoNuevo,
      tieneEstado,
      importeRecuperado: importe,
      fecha: fechaRaw,
      nota,
      error,
    }
  })

  // Un id repetido invalida TODAS sus filas, aunque alguna tenga además otro error.
  const conteo = new Map<string, number>()
  for (const f of filas) {
    const clave = f.idCaso || (f.idExterno ? `ext:${f.idExterno}` : '')
    if (clave) conteo.set(clave, (conteo.get(clave) ?? 0) + 1)
  }
  for (const f of filas) {
    const clave = f.idCaso || (f.idExterno ? `ext:${f.idExterno}` : '')
    if (clave && (conteo.get(clave) ?? 0) > 1 && !f.error?.startsWith('Caso repetido')) {
      f.error = 'Caso repetido en la respuesta: no se aplica ninguna de sus filas.'
    }
  }

  return { filas, error: null }
}
