import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { businessToday } from '@/lib/dates/business'
import { leerPaginado, trozos } from '@/lib/launch/filas'
import { esReservaAbierta } from '@/lib/metrics/agregados'
import { cubierta, revisionVigente, type Revision } from '@/lib/payments/revision-cobro'
import { leerEstadoDeCuotas } from '@/lib/sales/cuotas-servidor'
import { clientesConAcceso, normalizarEmail, type ClienteAcceso, type VentaAcceso } from './acceso'
import { claveDeCabecera, hashDeClave } from './clave'

export type ConexionApp = { id: string; tenant_id: string; producto_ids: string[] | null; ultimo_uso_at: string | null }
export type RespuestaClientes = {
  version: 1
  generado_at: string
  total: number
  sin_email: number
  clientes: ClienteAcceso[]
}

const MAX_FILAS = 20_000
const CADA_CUANTO_ANOTAR_USO_MS = 5 * 60_000

export function sbConexiones(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/** La subcuenta sale SIEMPRE de la clave, nunca de lo que mande quien llama. Lanza si no se puede comprobar. */
export async function conexionDeCabecera(sb: SupabaseClient, cabecera: string | null): Promise<ConexionApp | null> {
  const clave = claveDeCabecera(cabecera)
  if (!clave) return null
  const { data, error } = await sb
    .from('conexiones_app')
    .select('id, tenant_id, producto_ids, ultimo_uso_at, tenants!inner(status)')
    .eq('clave_hash', hashDeClave(clave))
    .is('revocada_at', null)
    .eq('tenants.status', 'active')
    .maybeSingle()
  if (error) throw new Error(`No se pudo comprobar la clave: ${error.message}`)
  if (!data) return null
  const conexion = data as unknown as ConexionApp
  if (!conexion.ultimo_uso_at || Date.now() - Date.parse(conexion.ultimo_uso_at) > CADA_CUANTO_ANOTAR_USO_MS) {
    const { error: errUso } = await sb
      .from('conexiones_app')
      .update({ ultimo_uso_at: new Date().toISOString() })
      .eq('id', conexion.id)
      .eq('tenant_id', conexion.tenant_id)
    if (errUso) console.error('[conexiones-app] no se pudo anotar el uso:', errUso.message)
  }
  return conexion
}

type FilaVenta = {
  id: string
  status: string
  access_email: string | null
  reservation_completed_at: string | null
  course_access_granted_at: string | null
  course_access_revoked_at: string | null
  payment_plans: { method: string | null } | null
  contacts: { email: string | null } | null
}
type FilaCuota = { id: string; sale_id: string; due_date: string }

/**
 * Lista COMPLETA o error: quien la recibe corta accesos con ella, y una lectura a medias parecería que faltan
 * clientes. Por eso cualquier fallo o truncado lanza.
 */
export async function leerClientes(sb: SupabaseClient, conexion: ConexionApp): Promise<RespuestaClientes> {
  const { tenant_id: tenantId, producto_ids: productos } = conexion
  const hoy = businessToday()
  const [ventas, cuotas, casos, morosos, notas] = await Promise.all([
    leerPaginado<FilaVenta>(
      (desde, hasta) => {
        let q = sb
          .from('sales')
          .select(
            'id, status, access_email, reservation_completed_at, course_access_granted_at, course_access_revoked_at, payment_plans(method), contacts(email)'
          )
          .eq('tenant_id', tenantId)
        if (productos?.length) q = q.in('product_id', productos)
        return q.order('id').range(desde, hasta).returns<FilaVenta[]>()
      },
      { max: MAX_FILAS }
    ),
    leerPaginado<FilaCuota>(
      (desde, hasta) =>
        sb
          .from('sale_expected_installments')
          .select('id, sale_id, due_date')
          .eq('tenant_id', tenantId)
          .in('status', ['pending', 'overdue'])
          .lt('due_date', hoy)
          .order('id')
          .range(desde, hasta),
      { max: MAX_FILAS }
    ),
    leerPaginado<{ sale_id: string }>(
      (desde, hasta) =>
        sb
          .from('recovery_cases')
          .select('sale_id')
          .eq('tenant_id', tenantId)
          .not('access_paused_at', 'is', null)
          .is('access_restored_at', null)
          .order('id')
          .range(desde, hasta),
      { max: MAX_FILAS }
    ),
    leerPaginado<{ customer_email: string | null; overdue_since: string | null; last_synced_at: string | null }>(
      (desde, hasta) =>
        sb
          .from('sequra_delinquent_customers')
          .select('customer_email, overdue_since, last_synced_at')
          .eq('tenant_id', tenantId)
          .neq('status', 'recuperado')
          .order('id')
          .range(desde, hasta),
      { max: MAX_FILAS }
    ),
    leerPaginado<{ sale_id: string; note: string; created_at: string }>(
      (desde, hasta) =>
        sb
          .from('payment_follow_ups')
          .select('sale_id, note, created_at')
          .eq('tenant_id', tenantId)
          .like('note', 'Revisión: %')
          .order('created_at', { ascending: false })
          .order('id')
          .range(desde, hasta),
      { max: MAX_FILAS }
    ),
  ])
  if (ventas.truncado || cuotas.truncado || casos.truncado || morosos.truncado || notas.truncado) {
    throw new Error('Hay más datos de los que se pueden leer de una vez: no se devuelve una lista incompleta')
  }

  // Solo las ventas vivas con algo vencido necesitan el cálculo de caja (D14).
  const vivas = new Set(
    ventas.filas.filter((v) => v.status === 'active' || v.status === 'partial_refund').map((v) => v.id)
  )
  const vencidas = cuotas.filas.filter((q) => vivas.has(q.sale_id))
  const revisiones = new Map<string, Revision | null>()
  for (const [saleId, suyas] of Map.groupBy(notas.filas, (n) => n.sale_id)) {
    revisiones.set(saleId, revisionVigente(suyas.map((n) => ({ ...n, quien: '' }))))
  }
  const debeDesde = new Map<string, string>()
  for (const lote of trozos([...new Set(vencidas.map((q) => q.sale_id))], 200)) {
    const estado = await leerEstadoDeCuotas(sb, tenantId, lote, hoy)
    for (const q of vencidas) {
      if (estado.get(q.id)?.estado !== 'vencida') continue
      // D15: «No cobrar», «Pagará más tarde» o «Se acordó otro plan» no es un impago; una cuota posterior sí.
      const revision = revisiones.get(q.sale_id)
      if (revision && revision.clave !== 'cobrar' && cubierta(revision, q.due_date, hoy)) continue
      const previa = debeDesde.get(q.sale_id)
      if (!previa || q.due_date < previa) debeDesde.set(q.sale_id, q.due_date)
    }
  }

  const pausadas = new Set(casos.filas.map((c) => c.sale_id))
  const financiera = new Map<string, string>()
  for (const m of morosos.filas) {
    const email = normalizarEmail(m.customer_email)
    const desde = (m.overdue_since ?? m.last_synced_at ?? hoy).slice(0, 10)
    if (email && desde < (financiera.get(email) ?? '9999')) financiera.set(email, desde)
  }
  const filas: VentaAcceso[] = ventas.filas.map((v) => ({
    id: v.id,
    status: v.status,
    email: normalizarEmail(v.access_email) ?? v.contacts?.email ?? null,
    reservaAbierta: esReservaAbierta({
      payment_plan_method: v.payment_plans?.method ?? null,
      reservation_completed_at: v.reservation_completed_at,
    }),
    esBaja: revisiones.get(v.id)?.clave === 'baja',
    accesoRetirado:
      pausadas.has(v.id) ||
      (!!v.course_access_revoked_at &&
        (!v.course_access_granted_at || v.course_access_granted_at <= v.course_access_revoked_at)),
    debeDesde: debeDesde.get(v.id) ?? null,
  }))
  const { clientes, sinEmail } = clientesConAcceso(filas, financiera, hoy)
  return {
    version: 1,
    generado_at: new Date().toISOString(),
    total: clientes.length,
    sin_email: sinEmail,
    clientes,
  }
}
