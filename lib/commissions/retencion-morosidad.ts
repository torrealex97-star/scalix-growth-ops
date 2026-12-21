// RETENCIÓN DE COMISIONES POR MOROSIDAD.
//
// El cron `reminders` aprobaba solo toda comisión `pending` al cerrarse la ventana de devolución, sin
// mirar si el cliente seguía pagando. Con esta regla, la comisión de una COLABORADORA queda retenida
// (sigue `pending`: ni se borra ni se cancela) mientras su venta tenga cobro atrasado, y se aprueba
// sola en la pasada siguiente a ponerse al corriente.
//
// "Atrasado" sale de CAJA, no de `sale_expected_installments.status`: los cobros de Stripe casi nunca
// se enlazan a su cuota, así que una venta pagada entera puede seguir con la cuota en `overdue`.
//   atrasado = precio − cobrado − cuotas que aún no han vencido
import type { SupabaseClient } from '@supabase/supabase-js'

/** Por debajo de esto es redondeo de pasarela/IVA, no un impago. */
export const TOLERANCIA_ATRASO_EUR = 1

// Ventas por consulta: acota el tamaño del `.in()` (límite de URL de PostgREST) y el egress.
const LOTE = 150

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Importe que el cliente ya debería haber pagado y no ha pagado. 0 si va al corriente o hay sobrecobro. */
export function importeAtrasado(v: { precio: number; cobrado: number; futuro: number }): number {
  const atrasado = v.precio - v.cobrado - v.futuro
  return atrasado > TOLERANCIA_ATRASO_EUR ? Math.round(atrasado * 100) / 100 : 0
}

function fallo(que: string, err: { message: string }): Error {
  // supabase-js no lanza: un fallo leído como "sin atraso" aprobaría justo lo que hay que retener.
  return new Error(`No se pudo leer ${que} para la retención por morosidad: ${err.message}`)
}

/**
 * Ids (de `saleIds`) con cobro atrasado. `hoy` = fecha del negocio YYYY-MM-DD: las cuotas con
 * `due_date >= hoy` cuentan como futuras (todavía no se le puede exigir pagarlas).
 * Todas las lecturas van por tenant, con proyección explícita y error comprobado.
 */
export async function ventasConCobroAtrasado(
  sb: SupabaseClient,
  tenantId: string,
  saleIds: string[],
  hoy: string
): Promise<Set<string>> {
  const atrasadas = new Set<string>()
  const unicos = [...new Set(saleIds)]

  for (let i = 0; i < unicos.length; i += LOTE) {
    const lote = unicos.slice(i, i + LOTE)

    const { data: ventas, error: ventasErr } = await sb
      .from('sales')
      .select('id, gross_amount')
      .eq('tenant_id', tenantId)
      .in('id', lote)
    if (ventasErr) throw fallo('las ventas', ventasErr)

    const { data: cobros, error: cobrosErr } = await sb
      .from('collections')
      .select('sale_id, gross_amount')
      .eq('tenant_id', tenantId)
      .eq('status', 'collected')
      .in('sale_id', lote)
    if (cobrosErr) throw fallo('los cobros', cobrosErr)

    const { data: cuotas, error: cuotasErr } = await sb
      .from('sale_expected_installments')
      .select('sale_id, expected_gross_amount')
      .eq('tenant_id', tenantId)
      .neq('status', 'cancelled')
      .gte('due_date', hoy)
      .in('sale_id', lote)
    if (cuotasErr) throw fallo('las cuotas', cuotasErr)

    const cobrado = new Map<string, number>()
    for (const c of (cobros ?? []) as { sale_id: string; gross_amount: unknown }[]) {
      cobrado.set(c.sale_id, (cobrado.get(c.sale_id) ?? 0) + num(c.gross_amount))
    }
    const futuro = new Map<string, number>()
    for (const q of (cuotas ?? []) as { sale_id: string; expected_gross_amount: unknown }[]) {
      futuro.set(q.sale_id, (futuro.get(q.sale_id) ?? 0) + num(q.expected_gross_amount))
    }

    for (const v of (ventas ?? []) as { id: string; gross_amount: unknown }[]) {
      const atraso = importeAtrasado({
        precio: num(v.gross_amount),
        cobrado: cobrado.get(v.id) ?? 0,
        futuro: futuro.get(v.id) ?? 0,
      })
      if (atraso > 0) atrasadas.add(v.id)
    }
  }
  return atrasadas
}
