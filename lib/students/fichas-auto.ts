// La ficha del alumno se crea sola con su venta. Atención, Calidad, KPIs, Gamificación y Reseñas parten de ella: sin
// ficha, esas pantallas salen vacías aunque haya alumnos. No envía nada a nadie ni inventa datos: usa el producto y las
// fechas de la venta. Es idempotente (UNIQUE tenant_id + sale_id) y nunca toca una ficha existente.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { primero, type Relacion } from './formaciones-servidor'

export type VentaParaFicha = {
  id: string
  status: string | null
  sale_date: string | null
  onboarding_date: string | null
  products?: Relacion<{ name: string | null }>
  payment_plans?: Relacion<{ method: string | null }>
}

const ESTADOS_CON_ALUMNO = ['active', 'partial_refund']

/** Venta que ya es un alumno: activa, con producto y que no es una reserva. */
export function ventaNecesitaFicha(v: VentaParaFicha): boolean {
  return (
    ESTADOS_CON_ALUMNO.includes(v.status ?? '') &&
    !!primero(v.products)?.name?.trim() &&
    primero(v.payment_plans)?.method !== 'reserva'
  )
}

/** Mismo inicio que ya usa la pantalla de Alumnos: el onboarding y, si no consta, la fecha de la venta. */
export function fichaDeVenta(v: VentaParaFicha, tenantId: string, userId: string | null) {
  return {
    tenant_id: tenantId,
    sale_id: v.id,
    program_name: (primero(v.products)?.name ?? '').trim().slice(0, 160),
    start_date: (v.onboarding_date ?? v.sale_date)?.slice(0, 10) ?? null,
    created_by: userId,
  }
}

type Resultado = { ok: true; creadas: number } | { ok: false; error: string }

const CAMPOS_VENTA = 'id, status, sale_date, onboarding_date, products(name), payment_plans(method)'

async function crear(sb: SupabaseClient, tenantId: string, userId: string | null, ventas: VentaParaFicha[]) {
  const fichas = ventas.filter(ventaNecesitaFicha).map((v) => fichaDeVenta(v, tenantId, userId))
  if (!fichas.length) return { ok: true, creadas: 0 } as const
  const { data, error } = await sb
    .from('student_formations')
    .upsert(fichas, { onConflict: 'tenant_id,sale_id', ignoreDuplicates: true })
    .select('id')
  if (error) return { ok: false, error: error.message } as const
  return { ok: true, creadas: data?.length ?? 0 } as const
}

/** Ficha de una venta recién creada. */
export async function asegurarFicha(
  sb: SupabaseClient,
  tenantId: string,
  saleId: string,
  userId: string | null
): Promise<{ ok: true; formationId: string | null } | { ok: false; error: string }> {
  const { data, error } = await sb
    .from('sales')
    .select(CAMPOS_VENTA)
    .eq('tenant_id', tenantId)
    .eq('id', saleId)
    .maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: true, formationId: null }
  const creada = await crear(sb, tenantId, userId, [data as unknown as VentaParaFicha])
  if (!creada.ok) return creada
  const ficha = await sb
    .from('student_formations')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('sale_id', saleId)
    .maybeSingle()
  if (ficha.error) return { ok: false, error: ficha.error.message }
  return { ok: true, formationId: (ficha.data as { id: string } | null)?.id ?? null }
}

/** Tras registrar una venta en el servidor: si la ficha falla, la venta sigue siendo válida y se crea después a mano. */
export async function asegurarFichaSinBloquear(...args: Parameters<typeof asegurarFicha>): Promise<void> {
  try {
    const r = await asegurarFicha(...args)
    if (!r.ok) console.error('[fichas-auto] no se pudo crear la ficha del alumno:', r.error)
  } catch (e) {
    console.error('[fichas-auto] no se pudo crear la ficha del alumno:', e)
  }
}

/** Todas las que falten en la subcuenta. Solo lo lanza una persona, desde Alumnos. */
export async function crearFichasQueFaltan(sb: SupabaseClient, tenantId: string, userId: string): Promise<Resultado> {
  const { rows, error, truncated } = await fetchAllRows<VentaParaFicha>(() =>
    sb
      .from('sales')
      .select(CAMPOS_VENTA)
      .eq('tenant_id', tenantId)
      .in('status', ESTADOS_CON_ALUMNO)
      .order('id', { ascending: true })
  )
  if (error) return { ok: false, error }
  if (truncated) return { ok: false, error: 'Hay demasiadas ventas para leerlas de una vez' }
  return crear(sb, tenantId, userId, rows)
}
