// Lectura en servidor del estado real de las cuotas (la regla vive en ./cuotas-cubiertas, MONEY D14).
import type { SupabaseClient } from '@supabase/supabase-js'
import { businessToday } from '@/lib/dates/business'
import { estadoRealDeCuotas, type CobroDeVenta, type CuotaDeCalendario, type CuotaReal } from './cuotas-cubiertas'

// Mismo criterio que la retención por morosidad: PostgREST corta en 1000 filas SIN error, y con ~20 cuotas
// como máximo por venta 40 ventas caben de sobra.
const LOTE = 40

function fallo(que: string, err: { message: string }): Error {
  // Un fallo leído como «sin cobros» convertiría en morosa a gente que ha pagado.
  return new Error(`No se pudo leer ${que} para saber qué cuotas están pagadas: ${err.message}`)
}

/** Estado real por id de cuota, de todas las ventas pedidas. */
export async function leerEstadoDeCuotas(
  sb: SupabaseClient,
  tenantId: string,
  saleIds: readonly string[],
  hoy: string = businessToday()
): Promise<Map<string, CuotaReal>> {
  const out = new Map<string, CuotaReal>()
  const ids = [...new Set(saleIds)]
  const lotes: string[][] = []
  for (let i = 0; i < ids.length; i += LOTE) lotes.push(ids.slice(i, i + LOTE))

  for (const lote of lotes) {
    const [ventas, cobros, cuotas] = await Promise.all([
      sb.from('sales').select('id, gross_amount').eq('tenant_id', tenantId).in('id', lote),
      sb
        .from('collections')
        .select('sale_id, gross_amount, status, expected_installment_id')
        .eq('tenant_id', tenantId)
        .eq('status', 'collected')
        .in('sale_id', lote),
      sb
        .from('sale_expected_installments')
        .select('id, sale_id, installment_number, due_date, expected_gross_amount, status, is_monitoring')
        .eq('tenant_id', tenantId)
        .in('sale_id', lote),
    ])
    if (ventas.error) throw fallo('las ventas', ventas.error)
    if (cobros.error) throw fallo('los cobros', cobros.error)
    if (cuotas.error) throw fallo('las cuotas', cuotas.error)

    const cobrosDe = Map.groupBy((cobros.data ?? []) as (CobroDeVenta & { sale_id: string })[], (c) => c.sale_id)
    const cuotasDe = Map.groupBy((cuotas.data ?? []) as (CuotaDeCalendario & { sale_id: string })[], (q) => q.sale_id)
    for (const v of (ventas.data ?? []) as { id: string; gross_amount: number | string }[]) {
      const estado = estadoRealDeCuotas({
        precio: v.gross_amount,
        cobros: cobrosDe.get(v.id) ?? [],
        cuotas: cuotasDe.get(v.id) ?? [],
        hoy,
      })
      for (const [id, e] of estado) out.set(id, e)
    }
  }
  return out
}

/** ¿El dinero de esta cuota ya entró (enlazado o no)? */
export const estaPagada = (e: CuotaReal | undefined): boolean => e?.estado === 'cobrada' || e?.estado === 'sin_enlazar'

/** De unas cuotas marcadas como impago, las ventas que deben dinero de verdad. */
export async function ventasQueDeben(
  sb: SupabaseClient,
  tenantId: string,
  marcadas: readonly { id: string; sale_id: string }[]
): Promise<Set<string>> {
  if (marcadas.length === 0) return new Set()
  const estado = await leerEstadoDeCuotas(
    sb,
    tenantId,
    marcadas.map((q) => q.sale_id)
  )
  return new Set(marcadas.filter((q) => !estaPagada(estado.get(q.id))).map((q) => q.sale_id))
}
