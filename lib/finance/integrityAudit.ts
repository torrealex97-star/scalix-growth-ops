// AUDITORÍA DE INTEGRIDAD app↔Stripe (solo lectura, pura).
//
// Detecta las clases de descuadre encontradas en la conciliación de nov-2026 para que se vean antes de que
// lleguen a una comisión pagada. No corrige nada: devuelve hallazgos con qué pasa y dónde.
import { cobroPosiblementeDuplicado, type CobroLite } from './integrityGuards'

export type AuditCobro = CobroLite & { processing_fee: number | string | null }
export type AuditPago = {
  payment_id: string
  charge_id: string | null
  customer_email: string | null
  amount: number | string
  refunded_amount: number | string | null
  stripe_fee: number | string | null
  status: string
  paid_at: string | null
}
export type AuditCuota = {
  id: string
  sale_id: string
  due_date: string
  expected_gross_amount: number | string
  status: string
}
export type AuditVenta = {
  id: string
  contact_id: string
  status: string
  gross_amount: number | string
  method: string | null
  /** Fecha de alta de la venta. Sin ella no se evalúa «venta sin pago» (no se sabe si es reciente). */
  created_at?: string | null
}

/** Suscripción de Stripe que paga las cuotas de un contacto. `cancelAt`: cuándo deja de cobrar (null = sin fin fijado). */
export type AuditSuscripcion = {
  id: string
  contactId: string | null
  status: string
  cancelAt: string | null
}

export type HallazgoTipo =
  | 'cobro_manual_duplicado'
  | 'fee_stripe_sin_volcar'
  | 'devolucion_sin_registrar'
  | 'cuota_vencida_con_cobro'
  | 'pago_stripe_sin_cobro'
  | 'ventas_abiertas_del_mismo_contacto'
  | 'venta_sin_pago'
  | 'cuota_vencida_sin_cobrar'
  | 'suscripcion_termina_antes'

export type Hallazgo = { tipo: HallazgoTipo; ref: string; detalle: string; contactId?: string | null }

const dia = (s: string | null) => (s ?? '').slice(0, 10)
const DIAS_5 = 5 * 24 * 60 * 60 * 1000
const DIA_MS = 24 * 60 * 60 * 1000
/** Días de gracia antes de avisar de una venta sin cobro o de una cuota sin cobrar. */
export const DIAS_GRACIA_COBRO = 3
const ESTADOS_SUSCRIPCION_VIVA = new Set(['active', 'past_due', 'trialing', 'unpaid'])

export function auditarIntegridad(input: {
  hoy: string
  cobros: readonly AuditCobro[]
  pagos: readonly AuditPago[]
  cuotas: readonly AuditCuota[]
  ventas: readonly AuditVenta[]
  refundCobroIds: ReadonlySet<string>
  /** Suscripciones de Stripe de las cuotas. Opcional: sin ellas no se evalúa el fin de suscripción antes de tiempo. */
  suscripciones?: readonly AuditSuscripcion[]
  /** Inicio de la ventana con la que se leyeron los cobros: una venta anterior no se juzga (sus cobros no se leyeron). */
  desdeVentana?: string
  /** Ventas marcadas «No cobrar» o «Es baja» (MONEY D15): sus cuotas ya no son dinero que haya que perseguir. */
  ventasCerradas?: ReadonlySet<string>
}): Hallazgo[] {
  const out: Hallazgo[] = []
  const pagoPorRef = new Map<string, AuditPago>()
  for (const p of input.pagos) {
    pagoPorRef.set(p.payment_id, p)
    if (p.charge_id) pagoPorRef.set(p.charge_id, p)
  }
  const refsCobradas = new Set(input.cobros.map((c) => c.payment_reference).filter((r): r is string => !!r))
  const cobrosPorVenta = new Map<string, AuditCobro[]>()
  for (const c of input.cobros) cobrosPorVenta.set(c.sale_id, [...(cobrosPorVenta.get(c.sale_id) ?? []), c])

  for (const c of input.cobros) {
    if (c.status !== 'collected') continue
    const pago = c.payment_reference ? pagoPorRef.get(c.payment_reference) : undefined
    // 1) Cobro manual (sin referencia) que repite otro cobro de la misma venta.
    if (!c.payment_reference) {
      const otros = (cobrosPorVenta.get(c.sale_id) ?? []).filter((o) => o.id !== c.id && !!o.payment_reference)
      const dup = cobroPosiblementeDuplicado({ amount: Number(c.gross_amount), collectedAt: c.collected_at }, otros)
      if (dup)
        out.push({
          tipo: 'cobro_manual_duplicado',
          ref: c.id,
          detalle: `repite el cobro ${dup.id} (${dup.payment_reference})`,
        })
    }
    // 2) Fee real de Stripe que no está en el cobro (lo lee el P&L).
    if (
      pago?.stripe_fee != null &&
      Number(pago.stripe_fee) > 0 &&
      Math.abs(Number(c.processing_fee ?? 0) - Number(pago.stripe_fee)) > 0.01 &&
      Number(c.processing_fee ?? 0) <= 0
    )
      out.push({
        tipo: 'fee_stripe_sin_volcar',
        ref: c.id,
        detalle: `fee interno ${c.processing_fee ?? 0} vs Stripe ${pago.stripe_fee}`,
      })
    // 3) Devuelto en Stripe y sin fila en refunds: sigue contando como cash.
    if (pago && Number(pago.refunded_amount ?? 0) > 0 && !input.refundCobroIds.has(c.id))
      out.push({ tipo: 'devolucion_sin_registrar', ref: c.id, detalle: `Stripe devolvió ${pago.refunded_amount}` })
  }

  // 4) Cuota vencida/overdue cuando la venta tiene un cobro del mismo importe cerca de su fecha.
  for (const q of input.cuotas) {
    if (q.status !== 'overdue' && !(q.status === 'pending' && q.due_date < input.hoy)) continue
    const due = new Date(q.due_date).getTime()
    const pagado = (cobrosPorVenta.get(q.sale_id) ?? []).find(
      (c) =>
        c.status === 'collected' &&
        Math.abs(Number(c.gross_amount) - Number(q.expected_gross_amount)) <= 1 &&
        Math.abs(new Date(c.collected_at).getTime() - due) <= DIAS_5
    )
    if (pagado)
      out.push({ tipo: 'cuota_vencida_con_cobro', ref: q.id, detalle: `cobro ${pagado.id} sin enlazar a la cuota` })
  }

  // 5) Pago de Stripe correcto sin cobro interno pasados 2 días (la bandeja debería haberlo resuelto).
  const limite = new Date(input.hoy).getTime() - 2 * 24 * 60 * 60 * 1000
  for (const p of input.pagos) {
    if (p.status !== 'succeeded' || refsCobradas.has(p.payment_id) || (p.charge_id && refsCobradas.has(p.charge_id)))
      continue
    if (p.paid_at && new Date(p.paid_at).getTime() < limite)
      out.push({
        tipo: 'pago_stripe_sin_cobro',
        ref: p.payment_id,
        detalle: `${p.amount} € el ${dia(p.paid_at)} (${p.customer_email ?? 'sin email'})`,
      })
  }

  // 6) Dos ventas abiertas (no reserva) del mismo contacto: típico de una venta por cuota.
  const abiertasPorContacto = new Map<string, AuditVenta[]>()
  for (const v of input.ventas) {
    if (v.status !== 'active' || v.method === 'reserva') continue
    const cobrado = (cobrosPorVenta.get(v.id) ?? [])
      .filter((c) => c.status === 'collected')
      .reduce((a, c) => a + Number(c.gross_amount), 0)
    if (Number(v.gross_amount) - cobrado <= 0.01) continue
    abiertasPorContacto.set(v.contact_id, [...(abiertasPorContacto.get(v.contact_id) ?? []), v])
  }
  for (const [contacto, vs] of abiertasPorContacto)
    if (vs.length > 1)
      out.push({ tipo: 'ventas_abiertas_del_mismo_contacto', ref: contacto, detalle: vs.map((v) => v.id).join(', ') })

  // 7) VENTA SIN PAGO: venta activa (no reserva) de hace más de 3 días sin NINGÚN cobro cobrado. Solo se juzgan las
  //    ventas dentro de la ventana de cobros leída: una más antigua puede tener cobros que aquí no se ven.
  const limiteVenta = new Date(input.hoy).getTime() - DIAS_GRACIA_COBRO * DIA_MS
  const desdeV = input.desdeVentana ? new Date(input.desdeVentana).getTime() : null
  for (const v of input.ventas) {
    if (v.status !== 'active' || v.method === 'reserva' || !v.created_at) continue
    const alta = new Date(v.created_at).getTime()
    if (!Number.isFinite(alta) || alta > limiteVenta || (desdeV != null && alta < desdeV)) continue
    const hayCobro = (cobrosPorVenta.get(v.id) ?? []).some((c) => c.status === 'collected')
    if (!hayCobro)
      out.push({
        tipo: 'venta_sin_pago',
        ref: v.id,
        contactId: v.contact_id,
        detalle: `${v.gross_amount} € dada de alta el ${dia(v.created_at)} y sin ningún cobro: registra la transferencia o anúlala`,
      })
  }

  // 8) CUOTA VENCIDA SIN COBRAR: lleva más de 3 días vencida y no hay ningún cobro cerca de su fecha (el caso con
  //    cobro sin enlazar ya lo da la regla 4).
  const limiteCuota = new Date(input.hoy).getTime() - DIAS_GRACIA_COBRO * DIA_MS
  const contactoDeVentaCuota = new Map(input.ventas.map((v) => [v.id, v.contact_id]))
  for (const q of input.cuotas) {
    if (q.status !== 'overdue' && q.status !== 'pending') continue
    if (input.ventasCerradas?.has(q.sale_id)) continue
    const due = new Date(q.due_date).getTime()
    if (!Number.isFinite(due) || due > limiteCuota) continue
    const hayCobroCerca = (cobrosPorVenta.get(q.sale_id) ?? []).some(
      (c) =>
        c.status === 'collected' &&
        Math.abs(Number(c.gross_amount) - Number(q.expected_gross_amount)) <= 1 &&
        Math.abs(new Date(c.collected_at).getTime() - due) <= DIAS_5
    )
    if (!hayCobroCerca)
      out.push({
        tipo: 'cuota_vencida_sin_cobrar',
        ref: q.id,
        contactId: contactoDeVentaCuota.get(q.sale_id) ?? null,
        detalle: `${q.expected_gross_amount} € vencida el ${dia(q.due_date)} y sin cobro`,
      })
  }

  // 9) SUSCRIPCIÓN QUE TERMINA ANTES DE LA ÚLTIMA CUOTA: la suscripción de Stripe deja de cobrar en `cancelAt`, pero
  //    la venta del contacto tiene cuotas pendientes con vencimiento en esa fecha o después: esas cuotas no se
  //    cobrarían nunca y nadie se enteraría. Una cuota que vence antes del fin sí se cobra.
  if (input.suscripciones?.length) {
    const cuotasPorContacto = new Map<string, AuditCuota[]>()
    const contactoDeVenta = new Map(input.ventas.filter((v) => v.status === 'active').map((v) => [v.id, v.contact_id]))
    for (const q of input.cuotas) {
      if (q.status !== 'pending' && q.status !== 'overdue') continue
      if (input.ventasCerradas?.has(q.sale_id)) continue
      const contacto = contactoDeVenta.get(q.sale_id)
      if (contacto) cuotasPorContacto.set(contacto, [...(cuotasPorContacto.get(contacto) ?? []), q])
    }
    for (const sub of input.suscripciones) {
      if (!sub.contactId || !sub.cancelAt || !ESTADOS_SUSCRIPCION_VIVA.has(sub.status)) continue
      const fin = dia(sub.cancelAt)
      const perdidas = (cuotasPorContacto.get(sub.contactId) ?? []).filter((q) => dia(q.due_date) >= fin)
      if (perdidas.length === 0) continue
      const importe = perdidas.reduce((a, q) => a + Number(q.expected_gross_amount), 0)
      out.push({
        tipo: 'suscripcion_termina_antes',
        ref: sub.id,
        contactId: sub.contactId,
        detalle: `deja de cobrar el ${fin}; se perderían ${perdidas.length} cuota${perdidas.length === 1 ? '' : 's'} (${Math.round(importe * 100) / 100} €), la última vence el ${perdidas
          .map((q) => dia(q.due_date))
          .sort()
          .at(-1)}`,
      })
    }
  }

  return out
}
