import test from 'node:test'
import assert from 'node:assert/strict'
import { medirKpisVenta, OBJETIVOS_SOP, variacionPorcentual } from '../../lib/metrics/kpis-venta.ts'
import { pagosDePlan } from '../../lib/metrics/tasas-ventas.ts'

const venta = (o = {}) => ({ status: 'active', gross_amount: 1000, sale_date: '2026-09-10', ...o })
const cita = (o = {}) => ({ status: 'show', offered: true, ...o })
const cobro = (o = {}) => ({ status: 'collected', gross_amount: 400, ...o })
const contacto = (o = {}) => ({
  created_at: '2026-09-10T10:00:00.000Z',
  first_seen_at: '2026-09-10T10:00:00.000Z',
  first_contact_at: null,
  lead_status: 'registrado',
  ...o,
})

test('pagosDePlan lee el embed crudo o la columna normalizada y null no es cero', () => {
  assert.equal(pagosDePlan({ payment_plan_payments: 1 }), 1)
  assert.equal(pagosDePlan({ payment_plans: { number_of_payments: 6 } }), 6)
  assert.equal(pagosDePlan({ payment_plans: [{ number_of_payments: 3 }] }), 3)
  assert.equal(pagosDePlan({}), null)
  assert.equal(pagosDePlan({ payment_plan_payments: 0 }), null)
})

test('PIF mide planes de un solo pago sobre ventas con plan conocido y avisa si faltan', () => {
  const k = medirKpisVenta({
    ventas: [
      venta({ id: '1', payment_plan_payments: 1 }),
      venta({ id: '2', payment_plan_payments: 1 }),
      venta({ id: '3', payment_plan_payments: 6 }),
      venta({ id: '4', status: 'cancelled', payment_plan_payments: 1 }),
      venta({ id: '5' }),
    ],
    citas: [],
    cobros: [],
  })
  assert.equal(k.pif_rate.valor, 66.67)
  assert.equal(k.pif_rate.muestra, 3)
  assert.match(k.pif_rate.motivo, /3 de 4 ventas/)
})

test('sin plan conocido el PIF es null con motivo, no 0 %', () => {
  const k = medirKpisVenta({ ventas: [venta()], citas: [], cobros: [] })
  assert.equal(k.pif_rate.valor, null)
  assert.match(k.pif_rate.motivo, /plan/)
})

test('Offers Made %, cash ratio y ticket medio salen de la misma regla', () => {
  const k = medirKpisVenta({
    ventas: [venta({ payment_plan_payments: 1 }), venta({ gross_amount: 3000, payment_plan_payments: 3 })],
    citas: [cita(), cita({ offered: false }), cita({ offered: null }), cita({ status: 'no_show', offered: true })],
    cobros: [
      cobro({ gross_amount: 1000 }),
      cobro({ gross_amount: 500, status: 'pending' }),
      cobro({ gross_amount: 0 }),
      cobro({ gross_amount: 500, is_confirmed: false }),
    ],
  })
  assert.equal(k.cash_collection_ratio.valor, 25)
  assert.equal(k.aov.valor, 2000)
  assert.equal(k.offers_made_pct.valor, 50)
  assert.match(k.offers_made_pct.motivo, /2 de 3/)
})

test('tasa de contacto, speed to lead y tasa de agenda usan los leads del periodo', () => {
  const k = medirKpisVenta({
    ventas: [],
    citas: [
      { id: 'a1', status: 'show', offered: true },
      { id: 'a1', status: 'show', offered: true },
      { id: 'a2', status: 'scheduled' },
    ],
    cobros: [],
    contactos: [
      // estado contactado, sin fechas
      contacto({ lead_status: 'llamado' }),
      // estado registrado pero con primer contacto válido (5 min)
      contacto({
        lead_status: 'registrado',
        first_contact_at: '2026-09-10T10:05:00.000Z',
      }),
      // primer contacto válido (15 min)
      contacto({
        lead_status: 'registrado',
        first_seen_at: '2026-09-10T10:00:00.000Z',
        first_contact_at: '2026-09-10T10:15:00.000Z',
      }),
      // primer contacto anterior a la llegada: corrupto, no entra en la mediana
      contacto({
        lead_status: 'registrado',
        first_seen_at: '2026-09-10T10:00:00.000Z',
        first_contact_at: '2026-09-10T09:00:00.000Z',
      }),
      // sin fecha ni estado de contacto: no está contactado
      contacto({ lead_status: 'registrado' }),
    ],
  })
  assert.equal(k.contact_rate.valor, 80)
  assert.equal(k.contact_rate.muestra, 5)
  assert.equal(k.speed_to_lead.valor, 10)
  assert.equal(k.speed_to_lead.muestra, 2)
  assert.match(k.speed_to_lead.motivo, /2 de 5 leads/)
  assert.equal(k.booking_rate.valor, 40)
})

test('sin leads ni citas los KPIs son null con motivo, nunca 0', () => {
  const k = medirKpisVenta({ ventas: [], citas: [], cobros: [] })
  for (const key of [
    'offers_made_pct',
    'pif_rate',
    'cash_collection_ratio',
    'aov',
    'contact_rate',
    'speed_to_lead',
    'booking_rate',
  ]) {
    assert.equal(k[key].valor, null, key)
    assert.ok(k[key].motivo, key)
  }
})

test('los objetivos del SOP solo existen para las métricas declaradas', () => {
  assert.deepEqual(OBJETIVOS_SOP, {
    offers_made_pct: 80,
    pif_rate: 60,
    cash_collection_ratio: 70,
    speed_to_lead: 5,
  })
})

test('variacionPorcentual no inventa variación sin dato o con base cero', () => {
  assert.equal(variacionPorcentual(120, 100), 20)
  assert.equal(variacionPorcentual(50, 100), -50)
  assert.equal(variacionPorcentual(null, 100), null)
  assert.equal(variacionPorcentual(50, null), null)
  assert.equal(variacionPorcentual(50, 0), null)
})
