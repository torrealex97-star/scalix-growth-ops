// M-05 / M-06: el ROAS sale de lo cobrado y el mismo dato da el mismo importe en Unit Economics y en Atribución.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cobradoPorVenta } from '../../lib/canonical/cobrado-por-venta.ts'
import { buildRevenueAttribution } from '../../lib/meta/revenue-attribution.ts'
import { buildChannelRows } from '../../lib/unit-economics.ts'

const cobro = (id, sale_id, gross_amount, payment_reference = null) => ({
  id,
  sale_id,
  gross_amount,
  payment_reference,
  status: 'collected',
  collected_at: '2026-10-05T10:00:00Z',
})
const cobros = [
  cobro('k1', 'plazos', 200, 'pi_1'),
  cobro('k2', 'plazos', 200),
  cobro('k3', 'devuelta', 300),
  cobro('k4', 'cancelada', 900),
  cobro('k5', 'reserva', 50),
]
const devoluciones = [{ collection_id: 'k3', refund_date: '2026-10-08', gross_refund_amount: 100, status: 'processed' }]
// El mismo pago k1, visto por Stripe: no puede sumar dos veces.
const stripe = [
  {
    payment_id: 'pi_1',
    charge_id: 'ch_1',
    amount: 200,
    refunded_amount: 0,
    status: 'succeeded',
    paid_at: '2026-10-05T10:00:00Z',
    customer_email: null,
    refunded_at: null,
    currency: 'eur',
    fx_rate_to_eur: null,
  },
]
const venta = (id, contacto, gross_amount, status, metodo = null) => ({
  id,
  contact_id: contacto,
  appointment_id: `cita-${contacto}`,
  sale_date: '2026-10-04',
  gross_amount,
  status,
  payment_plan_method: metodo,
  reservation_completed_at: null,
})
const ventas = [
  venta('plazos', 'a', 1200, 'active'),
  venta('devuelta', 'b', 300, 'partial_refund'),
  venta('cancelada', 'c', 900, 'cancelled'),
  venta('reserva', 'd', 1000, 'active', 'reserva'),
]
const cita = (contacto) => ({
  id: `cita-${contacto}`,
  contact_id: contacto,
  appointment_datetime: '2026-10-03T10:00:00Z',
  status: 'show',
  utm_source: 'facebook',
  utm_campaign: 'campana uno',
})

const atribucion = (extra = {}) =>
  buildRevenueAttribution({
    appointments: ['a', 'b', 'c', 'd'].map(cita),
    sales: ventas,
    collections: cobros,
    refunds: devoluciones,
    stripePayments: stripe,
    catalog: {
      campaigns: [
        { id: 'camp1', external_id: '1', name: 'campana uno' },
        { id: 'camp2', external_id: '2', name: 'campana dos' },
      ],
      ads: [],
    },
    campaignSpend: { camp1: 300, camp2: 300 },
    ...extra,
  })

test('lo cobrado de cada venta: sin duplicar Stripe y neto de devoluciones', () => {
  const cobrado = cobradoPorVenta(cobros, devoluciones, stripe)
  assert.equal(cobrado.get('plazos'), 400)
  assert.equal(cobrado.get('devuelta'), 200)
})

test('Unit Economics y Atribución dan el mismo cobro y el mismo ROAS', () => {
  const [canal] = buildChannelRows(
    [
      { id: 'camp1', channel: 'meta_ads', adspend: 300, leads_generated: 4 },
      { id: 'camp2', channel: 'meta_ads', adspend: 300, leads_generated: 0 },
    ],
    ventas,
    ['a', 'b', 'c', 'd'].map((id) => ({ id, campaign_id: 'camp1' })),
    cobradoPorVenta(cobros, devoluciones, stripe)
  )
  const { summary } = atribucion()
  assert.equal(canal.cobrado, 600) // ni la cancelada ni la reserva sin completar
  assert.equal(summary.cashCollected, 600)
  assert.equal(canal.roas, 1)
  assert.equal(summary.cashRoas, 1)
})

test('una campaña que gasta sin traer agendas también cuenta en el ROAS', () => {
  assert.equal(atribucion().summary.spend, 600)
  const soloUna = atribucion({ campanasElegidas: new Set(['camp1']) }).summary
  assert.equal(soloUna.spend, 300)
  assert.equal(soloUna.cashRoas, 2)
})
