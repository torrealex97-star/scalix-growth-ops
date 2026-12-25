import { estaPagada, leerEstadoDeCuotas } from '@/lib/sales/cuotas-servidor'
import { leerVentasCerradas } from '@/lib/payments/ventas-cerradas'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { encryptSecret } from '@/lib/config'
import { validarConfigApi } from './api'
import {
  agruparDeudaPorVenta,
  esEstadoAbierto,
  esEstadoCaso,
  esEstadoFinal,
  ETIQUETA_ESTADO,
  generarCsvRecobro,
  parsearResultadoAgencia,
  porcentajeComisionAgencia,
  puedeTransitar,
  validarPorcentajeComision,
  type CuotaDeuda,
  type EstadoCaso,
  type FilaExportacion,
  type FilaImportacion,
} from './casos'
import { pausarAccesosDeCasos } from './acceso'
import { aplicarEfectosRecuperado } from './cobros-recuperados'
import { leerTodas } from '@/lib/supabase/paginate'

// RECOBRO — capa de servidor. Todas las lecturas y escrituras filtran por tenant_id de forma
// explícita (service role salta RLS); nada que venga del cliente decide la subcuenta.

type Sb = ReturnType<typeof cliente>

export function cliente() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export const CANALES = ['csv', 'email', 'api'] as const
export type CanalRecobro = (typeof CANALES)[number]

export type AgenciaRecobro = {
  id: string
  nombre: string
  activa: boolean
  canal: CanalRecobro
  email_reporte: string | null
  comision_porcentaje: number
  created_at: string
}

export type CasoRecobro = {
  id: string
  sale_id: string
  estado: EstadoCaso
  deuda_vencida: number
  deuda_futura: number
  moneda: string
  notas: string | null
  version: number
  enviado_at: string | null
  cerrado_at: string | null
  created_at: string
  importe_recuperado: number | null
  fecha_recuperado: string | null
  collection_id: string | null
  agency_expense_id: string | null
  access_paused_at: string | null
  access_restored_at: string | null
  contacto: { nombre: string; email: string | null; telefono: string | null }
  agencia: { id: string; nombre: string } | null
  producto: string | null
}

export type DeudaElegible = {
  saleId: string
  contactoNombre: string
  contactoEmail: string | null
  contactoTelefono: string | null
  producto: string | null
  vencida: number
  futura: number
  vencimientoMasAntiguo: string | null
  cuotasVencidas: number
}

export type DatosRecobro = {
  hoy: string
  agencias: AgenciaRecobro[]
  casos: CasoRecobro[]
  elegibles: DeudaElegible[]
}

export class ErrorRecobro extends Error {
  status: number
  constructor(mensaje: string, status = 400) {
    super(mensaje)
    this.status = status
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type ContactoJoin = { full_name?: string | null; email?: string | null; phone?: string | null } | null
type VentaJoin = {
  id: string
  contact_id?: string | null
  contacts?: ContactoJoin | ContactoJoin[]
  products?: { name?: string | null } | { name?: string | null }[] | null
}

function primerContacto(raw: unknown): ContactoJoin {
  const c = Array.isArray(raw) ? raw[0] : raw
  return (c ?? null) as ContactoJoin
}

function contactoDeVenta(v: VentaJoin | undefined): ContactoJoin {
  return primerContacto(v?.contacts)
}

function productoDeVenta(v: VentaJoin | undefined): string | null {
  const p = v?.products
  if (!p) return null
  const nombre = Array.isArray(p) ? p[0]?.name : p.name
  return nombre ?? null
}

async function enLotes<T>(
  ids: string[],
  leer: (lote: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await leer(ids.slice(i, i + 100))
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
  }
  return out
}

/**
 * Quita las cuotas cuyo dinero ya entró sin enlazar y deja en las demás solo lo que falta (MONEY D14): a una
 * agencia nunca se le manda una deuda pagada, ni una venta que se decidió no reclamar (D15).
 */
async function soloLoQueSeDebe(sb: Sb, tenantId: string, cuotas: CuotaDeuda[], hoy: string): Promise<CuotaDeuda[]> {
  const [estado, cerradas] = await Promise.all([
    leerEstadoDeCuotas(
      sb,
      tenantId,
      cuotas.map((c) => c.sale_id),
      hoy
    ),
    leerVentasCerradas(sb, tenantId),
  ])
  return cuotas.flatMap((c) => {
    if (cerradas.has(c.sale_id)) return []
    const e = estado.get(c.id)
    if (!e) return [c]
    return estaPagada(e) ? [] : [{ ...c, expected_gross_amount: e.falta }]
  })
}

export async function listarRecobro(sb: Sb, tenantId: string, hoy: string): Promise<DatosRecobro> {
  const [{ data: agencias, error: errAgencias }, { data: casos, error: errCasos }, { data: cuotas, error: errCuotas }] =
    await Promise.all([
      sb
        .from('recovery_agencies')
        .select('id, nombre, activa, canal, email_reporte, config, created_at')
        .eq('tenant_id', tenantId)
        .order('nombre'),
      sb
        .from('recovery_cases')
        .select(
          'id, sale_id, estado, deuda_vencida, deuda_futura, moneda, notas, version, enviado_at, cerrado_at, created_at, agency_id, importe_recuperado, fecha_recuperado, collection_id, agency_expense_id, access_paused_at, access_restored_at'
        )
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(500),
      leerTodas(() =>
        sb
          .from('sale_expected_installments')
          .select('id, sale_id, due_date, expected_gross_amount, status, is_monitoring, installment_number')
          .eq('tenant_id', tenantId)
          .in('status', ['pending', 'overdue'])
          .order('id')
      ),
    ])
  if (errAgencias) throw new Error(`No se pudieron leer las agencias: ${errAgencias.message}`)
  if (errCasos) throw new Error(`No se pudieron leer los casos: ${errCasos.message}`)
  if (errCuotas) throw new Error(`No se pudieron leer las cuotas: ${errCuotas.message}`)

  // La configuración lleva el token API cifrado: nunca sale completa al cliente.
  const listaAgencias: AgenciaRecobro[] = (
    (agencias ?? []) as Array<Omit<AgenciaRecobro, 'comision_porcentaje'> & { config?: Record<string, unknown> | null }>
  ).map((a) => ({
    id: a.id,
    nombre: a.nombre,
    activa: a.activa,
    canal: a.canal,
    email_reporte: a.email_reporte,
    comision_porcentaje: porcentajeComisionAgencia(a.config?.comision_porcentaje),
    created_at: a.created_at,
  }))
  const listaCasos = (casos ?? []) as Array<Record<string, unknown>>
  const listaCuotas = await soloLoQueSeDebe(sb, tenantId, (cuotas ?? []) as CuotaDeuda[], hoy)

  const resumenes = agruparDeudaPorVenta(listaCuotas, hoy)

  // Datos de contacto y producto solo para las ventas que hacen falta (casos + elegibles).
  const ventaIds = [...new Set([...listaCasos.map((c) => String(c.sale_id)), ...resumenes.map((r) => r.saleId)])]
  const ventas = await enLotes<VentaJoin & { id: string }>(ventaIds, (lote) =>
    sb
      .from('sales')
      .select('id, contacts(full_name, email, phone), products(name)')
      .eq('tenant_id', tenantId)
      .in('id', lote)
  )
  const ventaPorId = new Map(ventas.map((v) => [v.id, v]))
  const agenciaPorId = new Map(listaAgencias.map((a) => [a.id, a]))

  const casosAbiertos = new Set(
    listaCasos.filter((c) => esEstadoCaso(c.estado) && esEstadoAbierto(c.estado)).map((c) => String(c.sale_id))
  )

  const casosDto: CasoRecobro[] = listaCasos.map((c) => {
    const venta = ventaPorId.get(String(c.sale_id))
    const contacto = contactoDeVenta(venta)
    const agencia = c.agency_id ? agenciaPorId.get(String(c.agency_id)) : undefined
    return {
      id: String(c.id),
      sale_id: String(c.sale_id),
      estado: (esEstadoCaso(c.estado) ? c.estado : 'borrador') as EstadoCaso,
      deuda_vencida: Number(c.deuda_vencida ?? 0),
      deuda_futura: Number(c.deuda_futura ?? 0),
      moneda: String(c.moneda ?? 'EUR'),
      notas: (c.notas as string | null) ?? null,
      version: Number(c.version ?? 1),
      enviado_at: (c.enviado_at as string | null) ?? null,
      cerrado_at: (c.cerrado_at as string | null) ?? null,
      created_at: String(c.created_at),
      importe_recuperado:
        c.importe_recuperado === null || c.importe_recuperado === undefined ? null : Number(c.importe_recuperado),
      fecha_recuperado: (c.fecha_recuperado as string | null) ?? null,
      collection_id: (c.collection_id as string | null) ?? null,
      agency_expense_id: (c.agency_expense_id as string | null) ?? null,
      access_paused_at: (c.access_paused_at as string | null) ?? null,
      access_restored_at: (c.access_restored_at as string | null) ?? null,
      contacto: {
        nombre: contacto?.full_name?.trim() || 'Sin nombre',
        email: contacto?.email ?? null,
        telefono: contacto?.phone ?? null,
      },
      agencia: agencia ? { id: agencia.id, nombre: agencia.nombre } : null,
      producto: productoDeVenta(venta),
    }
  })

  const elegibles: DeudaElegible[] = resumenes
    .filter((r) => !casosAbiertos.has(r.saleId))
    .slice(0, 300)
    .map((r) => {
      const venta = ventaPorId.get(r.saleId)
      const contacto = contactoDeVenta(venta)
      return {
        saleId: r.saleId,
        contactoNombre: contacto?.full_name?.trim() || 'Sin nombre',
        contactoEmail: contacto?.email ?? null,
        contactoTelefono: contacto?.phone ?? null,
        producto: productoDeVenta(venta),
        vencida: r.vencida,
        futura: r.futura,
        vencimientoMasAntiguo: r.vencimientoMasAntiguo,
        cuotasVencidas: r.cuotasVencidas.length,
      }
    })

  return { hoy, agencias: listaAgencias, casos: casosDto, elegibles }
}

export async function crearAgencia(
  sb: Sb,
  tenantId: string,
  userId: string,
  input: {
    nombre?: unknown
    canal?: unknown
    emailReporte?: unknown
    apiUrl?: unknown
    apiToken?: unknown
    apiExportPath?: unknown
    apiStatusPath?: unknown
    apiAuthHeader?: unknown
    comisionPorcentaje?: unknown
  }
): Promise<AgenciaRecobro> {
  const nombre = typeof input.nombre === 'string' ? input.nombre.trim() : ''
  if (nombre.length < 2 || nombre.length > 80)
    throw new ErrorRecobro('El nombre de la agencia debe tener entre 2 y 80 caracteres.')
  const canal = typeof input.canal === 'string' ? input.canal : 'csv'
  if (!(CANALES as readonly string[]).includes(canal)) throw new ErrorRecobro('Canal no válido (csv, email o api).')
  const emailRaw = typeof input.emailReporte === 'string' ? input.emailReporte.trim() : ''
  if (emailRaw && !EMAIL.test(emailRaw)) throw new ErrorRecobro('El correo de reporte no es válido.')
  if (canal === 'email' && !emailRaw) throw new ErrorRecobro('El canal correo necesita un correo de reporte.')
  if (canal === 'email' && !EMAIL.test(emailRaw)) throw new ErrorRecobro('El correo de reporte no es válido.')
  const comision = validarPorcentajeComision(input.comisionPorcentaje)
  if (!comision.ok) throw new ErrorRecobro(comision.error)

  // Configuración de la agencia: comisión en todos los canales y, en API, token cifrado que nunca
  // sale al cliente.
  const config: Record<string, unknown> = { comision_porcentaje: comision.valor }
  if (canal === 'api') {
    const valida = validarConfigApi({
      baseUrl: input.apiUrl,
      exportPath: input.apiExportPath,
      statusPath: input.apiStatusPath,
      authHeader: input.apiAuthHeader,
      token: input.apiToken,
    })
    if (!valida.ok) throw new ErrorRecobro(valida.error)
    let tokenCifrado: string | null = null
    if (valida.token) {
      try {
        tokenCifrado = encryptSecret(valida.token)
      } catch {
        throw new ErrorRecobro('No se pudo cifrar el token de la agencia: falta la clave de cifrado.', 500)
      }
    }
    config.base_url = valida.config.baseUrl
    config.export_path = valida.config.exportPath
    config.status_path = valida.config.statusPath
    config.auth_header = valida.config.authHeader
    config.api_token = tokenCifrado
  }

  const { data, error } = await sb
    .from('recovery_agencies')
    .insert({
      tenant_id: tenantId,
      nombre,
      canal,
      email_reporte: emailRaw || null,
      config,
      created_by: userId,
    })
    .select('id, nombre, activa, canal, email_reporte, created_at')
    .single()
  if (error) {
    if (error.code === '23505') throw new ErrorRecobro('Ya existe una agencia con ese nombre en esta subcuenta.')
    throw new Error(`No se pudo crear la agencia: ${error.message}`)
  }
  return { ...(data as Omit<AgenciaRecobro, 'comision_porcentaje'>), comision_porcentaje: comision.valor }
}

export async function crearCaso(
  sb: Sb,
  tenantId: string,
  userId: string,
  input: { saleId?: unknown; agencyId?: unknown; notas?: unknown }
): Promise<{ id: string }> {
  const saleId = typeof input.saleId === 'string' ? input.saleId.trim() : ''
  const agencyId = typeof input.agencyId === 'string' ? input.agencyId.trim() : ''
  const notas = typeof input.notas === 'string' ? input.notas.trim().slice(0, 500) : ''
  if (!UUID.test(saleId)) throw new ErrorRecobro('Venta no válida.')
  if (!UUID.test(agencyId)) throw new ErrorRecobro('Elige una agencia de recobro.')

  const [{ data: agencia, error: errAgencia }, { data: venta, error: errVenta }, { data: cuotas, error: errCuotas }] =
    await Promise.all([
      sb.from('recovery_agencies').select('id, activa').eq('id', agencyId).eq('tenant_id', tenantId).maybeSingle(),
      sb.from('sales').select('id, contact_id').eq('id', saleId).eq('tenant_id', tenantId).maybeSingle(),
      sb
        .from('sale_expected_installments')
        .select('id, sale_id, due_date, expected_gross_amount, status, is_monitoring, installment_number')
        .eq('tenant_id', tenantId)
        .eq('sale_id', saleId)
        .in('status', ['pending', 'overdue']),
    ])
  if (errAgencia || errVenta || errCuotas) throw new Error('No se pudo comprobar la venta o la agencia.')
  if (!agencia || !agencia.activa) throw new ErrorRecobro('La agencia no existe o está inactiva.')
  if (!venta || !venta.contact_id) throw new ErrorRecobro('La venta no existe en esta subcuenta.')

  // Si la elegibilidad cambió desde que se pintó la lista, se recalcula aquí: nunca se envía una
  // deuda que ya no existe. Se excluye la monitorización de SeQura (la gestiona la financiera).
  const hoy = new Date().toISOString().slice(0, 10)
  const propias = await soloLoQueSeDebe(
    sb,
    tenantId,
    ((cuotas ?? []) as CuotaDeuda[]).filter((c) => !c.is_monitoring),
    hoy
  )
  const resumen = agruparDeudaPorVenta(propias, hoy)[0]
  if (!resumen) throw new ErrorRecobro('La venta no tiene deuda vencida elegible para recobro.')

  const { data: creado, error: errCrear } = await sb
    .from('recovery_cases')
    .insert({
      tenant_id: tenantId,
      agency_id: agencyId,
      sale_id: saleId,
      contact_id: venta.contact_id,
      estado: 'borrador',
      deuda_vencida: resumen.vencida,
      deuda_futura: resumen.futura,
      notas: notas || null,
      created_by: userId,
    })
    .select('id')
    .single()
  if (errCrear) {
    if (errCrear.code === '23505') throw new ErrorRecobro('Ya existe un caso abierto para esta venta.')
    throw new Error(`No se pudo crear el caso: ${errCrear.message}`)
  }
  const caseId = (creado as { id: string }).id

  const items = propias
    .filter((c) => c.id && (resumen.cuotasVencidas.includes(c.id) || c.status === 'pending'))
    .map((c) => ({
      tenant_id: tenantId,
      case_id: caseId,
      installment_id: c.id,
      due_date: c.due_date,
      importe: Number(c.expected_gross_amount ?? 0),
    }))
    .filter((i) => Number.isFinite(i.importe) && i.importe > 0)
  if (items.length > 0) {
    const { error: errItems } = await sb.from('recovery_case_items').insert(items)
    if (errItems) {
      // Limpieza best-effort: no dejar un caso sin sus cuotas congeladas. Si la limpieza también
      // falla, se declara en el error para no ocultar un caso huérfano.
      const { error: errLimpieza } = await sb.from('recovery_cases').delete().eq('id', caseId).eq('tenant_id', tenantId)
      throw new Error(
        `No se pudieron guardar las cuotas del caso: ${errItems.message}` +
          (errLimpieza ? `; tampoco se pudo limpiar el caso: ${errLimpieza.message}` : '')
      )
    }
  }
  await registrarEvento(sb, tenantId, caseId, 'creado', 'borrador', notas || null, userId)
  return { id: caseId }
}

async function registrarEvento(
  sb: Sb,
  tenantId: string,
  caseId: string,
  tipo: string,
  estado: string | null,
  detalle: string | null,
  actor: string | null
): Promise<{ error: { message: string } | null }> {
  const { error } = await sb.from('recovery_events').insert({
    tenant_id: tenantId,
    case_id: caseId,
    tipo,
    estado,
    detalle,
    actor,
  })
  return { error }
}

export async function transitarCaso(
  sb: Sb,
  tenantId: string,
  userId: string,
  caseId: string,
  hasta: EstadoCaso,
  nota?: string | null
): Promise<{ estado: EstadoCaso }> {
  if (!UUID.test(caseId)) throw new ErrorRecobro('Caso no válido.')
  if (!esEstadoCaso(hasta)) throw new ErrorRecobro('Estado no válido.')
  const { data: caso, error } = await sb
    .from('recovery_cases')
    .select('id, estado, version, agency_id')
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el caso: ${error.message}`)
  if (!caso) throw new ErrorRecobro('Caso no encontrado.', 404)
  const actual = caso.estado as EstadoCaso
  if (actual === hasta) return { estado: hasta }
  if (!esEstadoCaso(actual) || !puedeTransitar(actual, hasta)) {
    throw new ErrorRecobro(`No se puede pasar de «${ETIQUETA_ESTADO[actual] ?? actual}» a «${ETIQUETA_ESTADO[hasta]}».`)
  }
  if (hasta === 'enviado' && !caso.agency_id) throw new ErrorRecobro('El caso no tiene agencia asignada.')
  const ahora = new Date().toISOString()
  const cambios: Record<string, unknown> = {
    estado: hasta,
    version: Number(caso.version ?? 1) + 1,
  }
  if (hasta === 'enviado') cambios.enviado_at = ahora
  if (esEstadoFinal(hasta)) cambios.cerrado_at = ahora
  const { data: upd, error: errUpd } = await sb
    .from('recovery_cases')
    .update(cambios)
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
    .eq('version', Number(caso.version ?? 1))
    .select('id')
  if (errUpd) throw new Error(`No se pudo actualizar el caso: ${errUpd.message}`)
  if (!upd || upd.length === 0) throw new ErrorRecobro('El caso cambió mientras lo editabas. Recarga la pantalla.', 409)
  const { error: errEvento } = await registrarEvento(
    sb,
    tenantId,
    caseId,
    'estado',
    hasta,
    typeof nota === 'string' && nota.trim() ? nota.trim().slice(0, 500) : null,
    userId
  )
  if (errEvento) throw new Error(`El caso se actualizó, pero no se pudo guardar el historial: ${errEvento.message}`)
  return { estado: hasta }
}

export type CsvRevisados = { csv: string; ids: string[]; hoy: string }
export type DatosRevisados = { filas: FilaExportacion[]; ids: string[]; hoy: string }

/** Casos revisados de una agencia, ya normalizados. No cambia estados. */
export async function datosDeCasosRevisados(sb: Sb, tenantId: string, agencyId: string): Promise<DatosRevisados> {
  const { data: casos, error } = await sb
    .from('recovery_cases')
    .select('id, sale_id, deuda_vencida, deuda_futura, moneda, notas, agency_id, contacts(full_name, email, phone)')
    .eq('tenant_id', tenantId)
    .eq('estado', 'revisado')
    .eq('agency_id', agencyId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`No se pudieron leer los casos revisados: ${error.message}`)
  const filasBase = (casos ?? []) as Array<Record<string, unknown>>
  const ids = filasBase.map((c) => String(c.id))
  const hoy = new Date().toISOString().slice(0, 10)
  if (ids.length === 0) return { filas: [], ids, hoy }

  const saleIds = [...new Set(filasBase.map((c) => String(c.sale_id)))]
  const [ventas, items] = await Promise.all([
    enLotes<VentaJoin & { id: string }>(saleIds, (lote) =>
      sb.from('sales').select('id, products(name)').eq('tenant_id', tenantId).in('id', lote)
    ),
    enLotes<{ case_id: string; due_date: string | null }>(ids, (lote) =>
      sb.from('recovery_case_items').select('case_id, due_date').eq('tenant_id', tenantId).in('case_id', lote)
    ),
  ])
  const ventaPorId = new Map(ventas.map((v) => [v.id, v]))
  const vencimientoPorCaso = new Map<string, string>()
  for (const it of items) {
    if (!it.due_date) continue
    const previo = vencimientoPorCaso.get(it.case_id)
    if (!previo || it.due_date < previo) vencimientoPorCaso.set(it.case_id, it.due_date)
  }

  const filas: FilaExportacion[] = filasBase.map((c) => {
    const contacto = primerContacto(c.contacts)
    const venta = ventaPorId.get(String(c.sale_id))
    return {
      idCaso: String(c.id),
      referencia: String(c.sale_id),
      contacto: contacto?.full_name?.trim() || '',
      email: contacto?.email ?? '',
      telefono: contacto?.phone ?? '',
      producto: productoDeVenta(venta) ?? '',
      deudaVencida: Number(c.deuda_vencida ?? 0),
      deudaFutura: Number(c.deuda_futura ?? 0),
      moneda: String(c.moneda ?? 'EUR'),
      vencimientoMasAntiguo: vencimientoPorCaso.get(String(c.id)) ?? '',
      notas: typeof c.notas === 'string' ? c.notas : '',
    }
  })
  return { filas, ids, hoy }
}

/** Casos revisados de una agencia convertidos al CSV común. No cambia estados. */
export async function csvDeCasosRevisados(sb: Sb, tenantId: string, agencyId: string): Promise<CsvRevisados> {
  const { filas, ids, hoy } = await datosDeCasosRevisados(sb, tenantId, agencyId)
  return { csv: ids.length === 0 ? '' : generarCsvRecobro(filas), ids, hoy }
}

/** Reclamo atómico revisado → enviado. Devuelve solo los ids reclamados de verdad. */
export async function reclamarRevisados(
  sb: Sb,
  tenantId: string,
  agencyId: string,
  ids: readonly string[]
): Promise<string[]> {
  const ahora = new Date().toISOString()
  const { data, error } = await sb
    .from('recovery_cases')
    .update({ estado: 'enviado', enviado_at: ahora })
    .eq('tenant_id', tenantId)
    .eq('estado', 'revisado')
    .eq('agency_id', agencyId)
    .in('id', [...ids])
    .select('id')
  if (error) throw new Error(`No se pudieron marcar los casos como enviados: ${error.message}`)
  return (data ?? []).map((r) => String(r.id))
}

/** Devuelve a revisado los casos reclamados que no llegaron a enviarse. */
export async function revertirReclamo(sb: Sb, tenantId: string, ids: readonly string[]): Promise<string | null> {
  if (ids.length === 0) return null
  const { error } = await sb
    .from('recovery_cases')
    .update({ estado: 'revisado', enviado_at: null })
    .eq('tenant_id', tenantId)
    .eq('estado', 'enviado')
    .in('id', [...ids])
  return error ? error.message : null
}

export async function exportarCasos(
  sb: Sb,
  tenantId: string,
  userId: string,
  input: { agencyId?: unknown }
): Promise<{ csv: string; filename: string; casos: number; aviso: string | null }> {
  const agencyId = typeof input.agencyId === 'string' ? input.agencyId.trim() : ''
  if (!UUID.test(agencyId)) throw new ErrorRecobro('Elige la agencia a la que se exportan los casos.')

  // La agencia debe ser de esta subcuenta: un CSV nunca lleva casos a una agencia de otra.
  const { data: agencia, error: errAgencia } = await sb
    .from('recovery_agencies')
    .select('id, activa')
    .eq('id', agencyId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (errAgencia) throw new Error(`No se pudo leer la agencia: ${errAgencia.message}`)
  if (!agencia || !agencia.activa) throw new ErrorRecobro('La agencia no existe o está inactiva.')

  const { csv, ids, hoy } = await csvDeCasosRevisados(sb, tenantId, agencyId)
  if (ids.length === 0) {
    throw new ErrorRecobro('No hay casos revisados para esta agencia. Aprueba primero los borradores.')
  }

  // Un solo UPDATE atómico: o pasan todos a «enviado» o no pasa ninguno.
  const reclamados = await reclamarRevisados(sb, tenantId, agencyId, ids)
  if (reclamados.length !== ids.length) {
    await revertirReclamo(sb, tenantId, reclamados)
    throw new ErrorRecobro(
      'Algún caso cambió de estado mientras se exportaba. Recarga la pantalla y repite la exportación.',
      409
    )
  }

  let aviso: string | null = null
  const { error: errEventos } = await sb.from('recovery_events').insert(
    ids.map((id) => ({
      tenant_id: tenantId,
      case_id: id,
      tipo: 'exportado',
      estado: 'enviado',
      detalle: null,
      actor: userId,
    }))
  )
  const huella = createHash('sha256').update(csv).digest('hex')
  const { error: errExport } = await sb.from('recovery_exports').insert({
    tenant_id: tenantId,
    agency_id: agencyId,
    tipo: 'csv_export',
    filas: ids.length,
    huella,
    detalle: { casos: ids, agencia: agencyId },
    actor: userId,
  })
  if (errEventos || errExport)
    aviso = 'Los casos se marcaron como enviados, pero no se pudo guardar el registro de la exportación.'
  const pausa = await pausarAccesosDeCasos(sb, tenantId, userId, ids)
  const avisos = [aviso, ...pausa.avisos].filter(Boolean)
  return { csv, filename: `recobro-${hoy}.csv`, casos: ids.length, aviso: avisos.length ? avisos.join(' · ') : null }
}

export type ResultadoImportado = {
  linea: number
  idCaso: string
  estado: string
  estadoActual: EstadoCaso | null
  estadoNuevo: EstadoCaso | null
  sinCambio: boolean
  importeRecuperado: number | null
  fecha: string | null
  nota: string | null
  error: string | null
  aviso: string | null
}

export type RespuestaImportacion = {
  aplicar: boolean
  filas: ResultadoImportado[]
  aplicados: number
  errores: number
  aviso: string | null
}

export type FilaAplicable = FilaImportacion & { idExterno?: string | null }

type CasoParaImportar = { id: string; estado: EstadoCaso; version: number; external_id?: string | null }

/**
 * Evalúa y (si `aplicar`) aplica el resultado que devuelve la agencia, venga del CSV pegado/subido o
 * de la API. Es la ÚNICA puerta de escritura de resultados: mismas transiciones, misma versión
 * optimista, mismo historial. Con `agencyId` solo puede tocar casos de esa agencia (canal API).
 */
export async function aplicarFilasResultado(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  crudas: FilaAplicable[],
  opts: { aplicar: boolean; agencyId?: string | null; prefijoDetalle?: string }
): Promise<{ filas: ResultadoImportado[]; aplicados: number; errores: number; avisos: string[] }> {
  const ids = [...new Set(crudas.map((f) => f.idCaso).filter((id) => UUID.test(id)))]
  const externos = [...new Set(crudas.map((f) => (f.idExterno ?? '').trim()).filter(Boolean))]

  const [casos, casosPorExterno] = await Promise.all([
    enLotes<CasoParaImportar>(ids, (lote) => {
      const q = sb
        .from('recovery_cases')
        .select('id, estado, version, external_id')
        .eq('tenant_id', tenantId)
        .in('id', lote)
      return opts.agencyId ? q.eq('agency_id', opts.agencyId) : q
    }),
    enLotes<CasoParaImportar>(externos, (lote) => {
      const q = sb
        .from('recovery_cases')
        .select('id, estado, version, external_id')
        .eq('tenant_id', tenantId)
        .in('external_id', lote)
      return opts.agencyId ? q.eq('agency_id', opts.agencyId) : q
    }),
  ])
  const casoPorId = new Map(casos.map((c) => [c.id, c]))
  const porExterno = new Map<string, CasoParaImportar[]>()
  for (const c of casosPorExterno) {
    const key = String(c.external_id ?? '')
    if (!key) continue
    const lista = porExterno.get(key) ?? []
    lista.push(c)
    porExterno.set(key, lista)
  }

  const filas: ResultadoImportado[] = crudas.map((f) => {
    let caso: CasoParaImportar | undefined
    let idCaso = f.idCaso
    let error = f.error
    if (!error) {
      if (f.idCaso) {
        caso = UUID.test(f.idCaso) ? casoPorId.get(f.idCaso) : undefined
        if (!caso) error = 'Caso no encontrado en esta subcuenta.'
      } else if (f.idExterno) {
        const candidatos = porExterno.get(f.idExterno) ?? []
        if (candidatos.length === 1) {
          caso = candidatos[0]
          idCaso = caso.id
          casoPorId.set(caso.id, caso)
        } else if (candidatos.length === 0) error = 'Caso no encontrado en esta subcuenta.'
        else error = 'El identificador externo coincide con más de un caso: no se aplica.'
      } else {
        error = 'Falta id_caso.'
      }
    }
    let sinCambio = false
    if (!error && caso) {
      if (!f.estadoNuevo) error = 'Estado desconocido.'
      else if (esEstadoCaso(caso.estado) && caso.estado === f.estadoNuevo) sinCambio = true
      else if (esEstadoCaso(caso.estado) && esEstadoFinal(caso.estado)) {
        error = `El caso ya está cerrado (${ETIQUETA_ESTADO[caso.estado]}).`
      } else if (!esEstadoCaso(caso.estado) || !puedeTransitar(caso.estado, f.estadoNuevo)) {
        error = `No se puede pasar de «${ETIQUETA_ESTADO[caso.estado] ?? caso.estado}» a «${ETIQUETA_ESTADO[f.estadoNuevo]}».`
      }
    }
    return {
      linea: f.linea,
      idCaso,
      estado: f.estado,
      estadoActual: caso && esEstadoCaso(caso.estado) ? caso.estado : null,
      estadoNuevo: f.estadoNuevo,
      sinCambio,
      importeRecuperado: f.importeRecuperado,
      fecha: f.fecha,
      nota: f.nota,
      error,
      aviso: null,
    }
  })

  let aplicados = 0
  const avisos: string[] = []
  if (opts.aplicar) {
    const ahora = new Date().toISOString()
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i]
      if (f.error || f.sinCambio || !f.estadoNuevo) continue
      const caso = casoPorId.get(f.idCaso)
      if (!caso) {
        f.error = 'Caso no encontrado en esta subcuenta.'
        continue
      }
      const cambios: Record<string, unknown> = {
        estado: f.estadoNuevo,
        external_estado: f.estado,
        version: Number(caso.version ?? 1) + 1,
      }
      const idExterno = crudas[i]?.idExterno?.trim()
      if (idExterno) cambios.external_id = idExterno
      if (esEstadoFinal(f.estadoNuevo)) cambios.cerrado_at = ahora
      if (f.estadoNuevo === 'recuperado') {
        cambios.importe_recuperado = f.importeRecuperado
        cambios.fecha_recuperado = f.fecha ?? ahora.slice(0, 10)
      }
      const { data: upd, error: errUpd } = await sb
        .from('recovery_cases')
        .update(cambios)
        .eq('id', caso.id)
        .eq('tenant_id', tenantId)
        .eq('version', Number(caso.version ?? 1))
        .select('id')
      if (errUpd) {
        f.error =
          errUpd.code === '23505'
            ? 'El identificador externo ya está asignado a otro caso.'
            : `No se pudo guardar: ${errUpd.message}`
        continue
      }
      if (!upd || upd.length === 0) {
        f.error = 'El caso cambió durante la importación. Repite la importación.'
        continue
      }
      // Actualizar versión en memoria evita que dos filas distintas del mismo caso choquen.
      casoPorId.set(caso.id, {
        ...caso,
        estado: f.estadoNuevo,
        version: Number(caso.version ?? 1) + 1,
        external_id: idExterno || caso.external_id || null,
      })
      const detalle = [
        opts.prefijoDetalle ?? '',
        f.importeRecuperado !== null ? `importe recuperado: ${f.importeRecuperado.toFixed(2)}` : null,
        f.fecha ? `fecha: ${f.fecha}` : null,
        f.nota,
      ]
        .filter(Boolean)
        .join(' · ')
      const { error: errEvento } = await registrarEvento(
        sb,
        tenantId,
        caso.id,
        'importado_agencia',
        f.estadoNuevo,
        detalle || null,
        userId
      )
      if (errEvento) f.error = `Guardado, pero sin historial: ${errEvento.message}`
      aplicados++
    }

    // Efectos del caso recuperado (cobro, comisión de agencia, restauración de acceso). Se ejecutan
    // también en filas sin cambio para poder reintentar efectos pendientes; son idempotentes.
    const recuperados = new Map<string, ResultadoImportado[]>()
    for (const f of filas) {
      if (f.error || f.estadoNuevo !== 'recuperado' || !f.idCaso) continue
      const lista = recuperados.get(f.idCaso) ?? []
      lista.push(f)
      recuperados.set(f.idCaso, lista)
    }
    for (const [caseId, filasCaso] of recuperados) {
      try {
        const efectos = await aplicarEfectosRecuperado(sb, tenantId, userId, caseId)
        for (const aviso of efectos.avisos) {
          avisos.push(aviso)
          for (const f of filasCaso) f.aviso = f.aviso ? `${f.aviso} · ${aviso}` : aviso
        }
      } catch (e) {
        const msg = `No se pudieron aplicar los efectos del caso recuperado: ${e instanceof Error ? e.message : String(e)}`
        avisos.push(msg)
        for (const f of filasCaso) f.aviso = f.aviso ? `${f.aviso} · ${msg}` : msg
      }
    }
  }

  return {
    filas,
    aplicados,
    errores: filas.filter((f) => f.error).length,
    avisos: [...new Set(avisos)],
  }
}

export async function importarResultados(
  sb: Sb,
  tenantId: string,
  userId: string,
  input: { csv?: unknown; aplicar?: unknown }
): Promise<RespuestaImportacion> {
  const csv = typeof input.csv === 'string' ? input.csv : ''
  if (!csv.trim()) throw new ErrorRecobro('Pega o sube el CSV con el resultado de la agencia.')
  if (csv.length > 2_000_000) throw new ErrorRecobro('El CSV es demasiado grande (máximo 2 MB).')
  const aplicar = input.aplicar === true
  const { filas: crudas, errorCabecera } = parsearResultadoAgencia(csv)
  if (errorCabecera) throw new ErrorRecobro(errorCabecera)
  if (crudas.length === 0) throw new ErrorRecobro('El CSV no tiene filas de resultado.')
  if (crudas.length > 5000) throw new ErrorRecobro('El CSV tiene demasiadas filas (máximo 5000).')

  const res = await aplicarFilasResultado(sb, tenantId, userId, crudas, { aplicar })
  let aviso: string | null = null
  if (res.avisos.length > 0) aviso = res.avisos.join(' · ')
  if (aplicar && res.aplicados > 0) {
    const { error: errExp } = await sb.from('recovery_exports').insert({
      tenant_id: tenantId,
      tipo: 'csv_import',
      filas: res.filas.length,
      huella: createHash('sha256').update(csv).digest('hex'),
      detalle: { aplicados: res.aplicados, errores: res.errores },
      actor: userId,
    })
    if (errExp) {
      // No se oculta: la importación ya se aplicó, pero el registro de auditoría no se guardó.
      const msg = 'La importación se aplicó, pero no se pudo guardar el registro de auditoría.'
      aviso = aviso ? `${aviso} · ${msg}` : msg
    }
  }

  return { aplicar, filas: res.filas, aplicados: res.aplicados, errores: res.errores, aviso }
}
