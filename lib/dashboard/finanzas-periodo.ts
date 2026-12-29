// Caja y ventas del dashboard por periodo. Lógica pura para probar que:
// · una venta cuenta por su fecha de venta (booked) y un cobro por su fecha de cobro (collected),
//   aunque la venta sea de un periodo anterior;
// · la comparación usa el rango anterior completo, nunca las filas del periodo actual;
// · un rango nulo (sin periodo anterior comparable, p. ej. «Todo») no equivale a «todo el histórico»;
// · una colección cuya venta ya no existe no entra en la caja, ni siquiera sin filtro de persona.

import type { CollectionRow, SaleRow } from '@/lib/analytics'
import type { InternalCollectionRow, StripePaymentRow } from '@/lib/canonical/cash'
import { inPeriod, type PeriodRange } from '@/lib/filters/period'

export type EntradasCash = {
  internal: InternalCollectionRow[]
  stripe: StripePaymentRow[]
  devoluciones: StripePaymentRow[]
}

/** Solo hay comparación si el rango anterior tiene sus dos límites. `{null, null}` es «sin comparación». */
export function hayPeriodoAnterior(range: PeriodRange): boolean {
  return range.from !== null && range.to !== null
}

/** Ventas que cumplen el ámbito de persona y caen en el rango. `range: null` = sin filas. */
export function ventasDelPeriodo(
  sales: SaleRow[],
  range: PeriodRange | null,
  pertenece: (sale: SaleRow) => boolean
): SaleRow[] {
  if (!range) return []
  return sales.filter((sale) => pertenece(sale) && inPeriod(sale.sale_date, range))
}

/** Cobros del rango cuya venta existe dentro del ámbito. `range: null` = sin filas. */
export function coleccionesVinculadasDelPeriodo(
  collections: CollectionRow[],
  scopedSaleIds: Set<string>,
  range: PeriodRange | null
): CollectionRow[] {
  if (!range) return []
  return collections.filter((c) => scopedSaleIds.has(c.sale_id) && inPeriod(c.collected_at, range))
}

/**
 * Filas que alimentan `canonicalCash` y `serieCanonicaCash` en un rango.
 * `sinFiltroPersona` es el filtro «Todo el equipo»: los pagos de Stripe no se pueden atribuir a una
 * persona sin su referencia interna, pero las colecciones huérfanas siguen fuera en todos los casos.
 */
export function entradasCashDelPeriodo({
  collections,
  stripePayments,
  scopedSaleIds,
  range,
  sinFiltroPersona,
}: {
  collections: CollectionRow[]
  stripePayments: StripePaymentRow[]
  scopedSaleIds: Set<string>
  range: PeriodRange | null
  sinFiltroPersona: boolean
}): EntradasCash {
  if (!range) return { internal: [], stripe: [], devoluciones: [] }
  const vinculadas = collections.filter((c) => scopedSaleIds.has(c.sale_id))
  const internal: InternalCollectionRow[] = vinculadas
    .filter((c) => inPeriod(c.collected_at, range))
    .map((c) => ({
      id: c.id ?? '',
      payment_reference: c.payment_reference ?? null,
      gross_amount: Number(c.gross_amount),
      status: c.status,
      collected_at: c.collected_at,
    }))
  // Referencias de TODAS las colecciones del ámbito (cualquier fecha): un pago de Stripe del
  // periodo puede corresponder a una venta anterior.
  const references = new Set(vinculadas.map((c) => c.payment_reference).filter((ref): ref is string => !!ref))
  const delMiembro = (p: StripePaymentRow) =>
    sinFiltroPersona || references.has(p.payment_id) || (!!p.charge_id && references.has(p.charge_id))
  const stripe = stripePayments.filter((p) => inPeriod(p.paid_at, range) && delMiembro(p))
  // Devoluciones que OCURRIERON en el periodo (MONEY D5), aunque su cobro sea de otro mes.
  const devoluciones = stripePayments.filter((p) => !!p.refunded_at && inPeriod(p.refunded_at, range) && delMiembro(p))
  return { internal, stripe, devoluciones }
}
