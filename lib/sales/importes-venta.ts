// Lo cobrado, lo devuelto y lo que queda de UNA venta. La misma cuenta que hace el servidor al devolver
// (`refunds/create`): solo cuenta el dinero que está (`collected`) y se descuentan todas las devoluciones previas.

type VentaConMovimientos = {
  gross_amount: number | string | null
  collections?: { gross_amount: number | string | null; status: string | null }[] | null
  refunds?: { gross_refund_amount: number | string | null }[] | null
}

const dosDecimales = (n: number) => Math.round(n * 100) / 100

export function importesVenta(v: VentaConMovimientos) {
  const cobrado = (v.collections ?? [])
    .filter((c) => c.status === 'collected')
    .reduce((t, c) => t + Number(c.gross_amount || 0), 0)
  const devuelto = (v.refunds ?? []).reduce((t, r) => t + Number(r.gross_refund_amount || 0), 0)
  return {
    cobrado: dosDecimales(cobrado),
    porCobrar: dosDecimales(Math.max(Number(v.gross_amount || 0) - cobrado, 0)),
    devolvible: dosDecimales(Math.max(cobrado - devuelto, 0)),
  }
}

const METODOS: Record<string, string> = {
  stripe: 'Stripe',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  bizum: 'Bizum',
  paypal: 'PayPal',
  sequra: 'seQura',
  hotmart: 'Hotmart',
  otro: 'Otro',
}

/** Nombre del método de pago. «tarjeta» y «Tarjeta» son el mismo. */
export function nombreMetodo(metodo: string | null | undefined): string {
  const m = metodo?.trim()
  if (!m) return 'Sin indicar'
  return METODOS[m.toLowerCase()] ?? m
}
