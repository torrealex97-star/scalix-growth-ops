// QUÉ CUOTAS ESTÁN PAGADAS DE VERDAD (docs/MONEY.md D14).
//
// Los cobros de Stripe casi nunca se enlazan a su cuota, así que `sale_expected_installments.status`
// puede decir `overdue` en una cuota que ya se pagó. Manda la CAJA, con la misma base que la retención
// de comisiones (D12): el dinero cobrado cubre primero la entrada (precio − calendario) y luego las cuotas
// por orden de vencimiento. Un cobro enlazado a su cuota se queda en ella.
// Toda pantalla o proceso que hable de impagos pasa por aquí; ninguna lee `status` a secas.

/** Por debajo de esto es redondeo de pasarela/IVA, no un impago. */
export const TOLERANCIA_CUOTA_EUR = 1

export type CuotaDeCalendario = {
  id: string
  installment_number?: number | null
  due_date: string | null
  expected_gross_amount: number | string | null
  status: string
  is_monitoring?: boolean | null
}

export type CobroDeVenta = {
  gross_amount: number | string | null
  status?: string | null
  expected_installment_id?: string | null
}

/**
 * - `cobrada`: la cuota consta cobrada o su cobro está enlazado.
 * - `sin_enlazar`: el dinero ya entró pero nadie lo enlazó a la cuota. NO se reclama.
 * - `vencida`: venció y falta dinero.
 * - `pendiente`: todavía no ha vencido.
 */
export type EstadoReal = 'cobrada' | 'sin_enlazar' | 'vencida' | 'pendiente'

export type CuotaReal = { estado: EstadoReal; falta: number }

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const euros = (n: number) => Math.round(n * 100) / 100

/** Orden de pago: por vencimiento; sin fecha, al final; a igualdad, por número de cuota. */
const porVencimiento = (a: CuotaDeCalendario, b: CuotaDeCalendario) =>
  (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || num(a.installment_number) - num(b.installment_number)

/**
 * Estado real de cada cuota de UNA venta, por id. Las canceladas y las de monitorización (cuotas del alumno
 * con la financiera, que no son caja nuestra) no salen en el mapa. `hoy` = fecha del negocio YYYY-MM-DD.
 */
export function estadoRealDeCuotas(v: {
  precio: number | string | null
  cobros: readonly CobroDeVenta[]
  cuotas: readonly CuotaDeCalendario[]
  hoy: string
}): Map<string, CuotaReal> {
  const vivas = v.cuotas.filter((q) => q.status !== 'cancelled' && !q.is_monitoring).sort(porVencimiento)
  const ids = new Set(vivas.map((q) => q.id))
  const enlazado = new Map<string, number>()
  let suelto = 0
  for (const c of v.cobros) {
    // Solo 'collected' es caja (D5): un cobro en disputa o revertido no paga ninguna cuota.
    if (c.status != null && c.status !== 'collected') continue
    const id = c.expected_installment_id
    if (id && ids.has(id)) enlazado.set(id, (enlazado.get(id) ?? 0) + num(c.gross_amount))
    else suelto += num(c.gross_amount)
  }

  const calendario = vivas.reduce((t, q) => t + num(q.expected_gross_amount), 0)
  // La entrada se paga antes que cualquier cuota; y una cuota ya marcada cobrada sin cobro enlazado
  // también salió de ese dinero suelto: si no se descuenta, el mismo euro pagaría dos cuotas.
  suelto -= Math.max(0, num(v.precio) - calendario)
  for (const q of vivas) {
    if (q.status === 'collected') suelto -= Math.max(0, num(q.expected_gross_amount) - (enlazado.get(q.id) ?? 0))
  }

  const out = new Map<string, CuotaReal>()
  for (const q of vivas) {
    if (q.status === 'collected') {
      out.set(q.id, { estado: 'cobrada', falta: 0 })
      continue
    }
    const trasEnlace = num(q.expected_gross_amount) - (enlazado.get(q.id) ?? 0)
    if (trasEnlace <= TOLERANCIA_CUOTA_EUR && enlazado.has(q.id)) {
      out.set(q.id, { estado: 'cobrada', falta: 0 })
      continue
    }
    const aplicado = Math.min(Math.max(suelto, 0), trasEnlace)
    suelto -= aplicado
    const falta = trasEnlace - aplicado
    if (aplicado > 0 && falta <= TOLERANCIA_CUOTA_EUR) out.set(q.id, { estado: 'sin_enlazar', falta: 0 })
    else {
      const vencida = q.status === 'overdue' || (!!q.due_date && q.due_date < v.hoy)
      out.set(q.id, { estado: vencida ? 'vencida' : 'pendiente', falta: euros(falta) })
    }
  }
  return out
}
