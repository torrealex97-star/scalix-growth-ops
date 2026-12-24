import {
  canonicalCash,
  type InternalCollectionRow,
  type InternalRefundRow,
  type StripePaymentRow,
} from '@/lib/canonical/cash'

const agrupar = <T>(filas: readonly T[], clave: (fila: T) => string | null | undefined) => {
  const grupos = new Map<string, T[]>()
  for (const fila of filas) {
    const k = clave(fila)
    if (!k) continue
    const grupo = grupos.get(k)
    if (grupo) grupo.push(fila)
    else grupos.set(k, [fila])
  }
  return grupos
}

/**
 * Lo cobrado de cada venta, neto de devoluciones y sin contar dos veces el mismo pago. Es el numerador del ROAS
 * en toda la app (ficha M-05): una venta sin cobros no aparece, y cuenta como 0.
 */
export function cobradoPorVenta(
  cobros: readonly (InternalCollectionRow & { sale_id: string })[],
  devoluciones: readonly InternalRefundRow[],
  pagosStripe: readonly StripePaymentRow[]
): Map<string, number> {
  const porPago = agrupar(pagosStripe, (p) => p.payment_id)
  const porCargo = agrupar(pagosStripe, (p) => p.charge_id)
  const devueltoDe = agrupar(devoluciones, (d) => d.collection_id)
  const resultado = new Map<string, number>()
  for (const [venta, suyos] of agrupar(cobros, (c) => c.sale_id)) {
    const referencias = [...new Set(suyos.map((c) => c.payment_reference).filter((r): r is string => !!r))]
    const stripe = [...new Set(referencias.flatMap((r) => [...(porPago.get(r) ?? []), ...(porCargo.get(r) ?? [])]))]
    const devuelto = suyos.flatMap((c) => devueltoDe.get(c.id) ?? [])
    resultado.set(venta, canonicalCash(stripe, suyos, devuelto).net)
  }
  return resultado
}
