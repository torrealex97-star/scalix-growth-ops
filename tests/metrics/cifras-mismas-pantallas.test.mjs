// FASE 7 (CB-7): la misma cifra en todas las pantallas. Con los mismos datos y el mismo filtro,
// ventas, cobrado, asistencia y cierre tienen que salir iguales en Dashboard, Ventas (Embudo),
// Ranking y Unit Economics. Cada pantalla debe leer las piezas canónicas, no su propia suma.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { periodKpis } from '../../lib/analytics.ts'
import { canonicalCash } from '../../lib/canonical/cash.ts'
import { entradasCashDelPeriodo } from '../../lib/dashboard/finanzas-periodo.ts'
import { buildPeriodFunnel } from '../../lib/metrics/period-funnel.ts'
import { medirAsistencia, medirCierre } from '../../lib/metrics/tasas-ventas.ts'
import { buildSalesOverview } from '../../lib/unit-economics.ts'

const leer = (ruta) => readFileSync(ruta, 'utf8')
const casi = (a, b, que) => assert.ok(a !== null && Math.abs(a - b) < 0.01, `${que}: ${a} ≠ ${b}`)
const ahora = new Date('2026-09-28T12:00:00Z')
const rango = { from: new Date('2026-09-01T00:00:00Z'), to: new Date('2026-09-30T23:59:59Z') }

const citas = [
  {
    id: 'a1',
    contact_id: 'c1',
    status: 'show',
    date: '2026-09-05T10:00:00Z',
    offered: true,
    appointment_datetime: '2026-09-05T10:00:00Z',
  },
  { id: 'a2', contact_id: 'c2', status: 'no_show', appointment_datetime: '2026-09-06T10:00:00Z', offered: null },
  { id: 'a3', contact_id: 'c3', status: 'completed', appointment_datetime: '2026-09-07T10:00:00Z', offered: true },
  { id: 'a4', contact_id: 'c4', status: 'rescheduled', appointment_datetime: '2026-09-08T10:00:00Z', offered: null },
]
const ventas = [
  {
    id: 's1',
    contact_id: 'c1',
    closer_id: 'cl',
    appointment_id: 'a1',
    sale_date: '2026-09-10',
    gross_amount: 1000,
    status: 'active',
  },
  {
    id: 's2',
    contact_id: 'c3',
    closer_id: 'cl',
    appointment_id: 'a3',
    sale_date: '2026-09-12',
    gross_amount: 2000,
    status: 'active',
  },
  {
    id: 's3',
    contact_id: 'c2',
    closer_id: 'cl',
    appointment_id: 'a2',
    sale_date: '2026-09-13',
    gross_amount: 500,
    status: 'cancelled',
  },
]
const cobros = [
  {
    id: 'k1',
    sale_id: 's1',
    gross_amount: 1000,
    status: 'collected',
    collected_at: '2026-09-15T10:00:00Z',
    payment_reference: 'pay_1',
  },
  // Mismo dinero en Stripe y en cobros internos: canonicalCash lo cuenta UNA vez.
  {
    id: 'k2',
    sale_id: 's2',
    gross_amount: 2000,
    status: 'collected',
    collected_at: '2026-09-20T10:00:00Z',
    payment_reference: 'pay_2',
  },
]
const stripe = [
  {
    payment_id: 'pay_2',
    charge_id: 'ch_2',
    amount: 2000,
    refunded_amount: 0,
    refunded_at: null,
    currency: 'eur',
    fx_rate_to_eur: null,
    status: 'succeeded',
    paid_at: '2026-09-20T10:00:00Z',
    customer_email: null,
  },
  // Pago que solo está en el espejo de Stripe: la suma bruta de cobros internos no lo ve.
  {
    payment_id: 'pay_3',
    charge_id: 'ch_3',
    amount: 500,
    refunded_amount: 0,
    refunded_at: null,
    currency: 'eur',
    fx_rate_to_eur: null,
    status: 'succeeded',
    paid_at: '2026-09-21T10:00:00Z',
    customer_email: null,
  },
]

test('ventas, cobrado, asistencia y cierre dan lo mismo por todos los caminos', () => {
  const embudo = buildPeriodFunnel([], citas, ventas, true, rango, ahora)
  const kpis = periodKpis(
    ventas.filter((s) => s.status === 'active'),
    cobros
  )

  // Ventas / cierres: cuentaComoVenta, en su fecha de venta.
  assert.equal(embudo.cierres, 2)
  assert.equal(kpis.count, embudo.cierres, 'Dashboard Nº Ventas = Ventas Cierres')
  assert.equal(embudo.facturacion, kpis.gross, 'Facturación igual en Ventas y Dashboard')
  casi(embudo.asistencia.valor, medirAsistencia(citas, ahora).valor, 'asistencia de ventas')

  // El cobro no se suma dos veces cuando Stripe y la tabla interna traen el mismo pago.
  const entradas = entradasCashDelPeriodo({
    collections: cobros,
    stripePayments: stripe,
    scopedSaleIds: new Set(ventas.map((s) => s.id)),
    range: rango,
    sinFiltroPersona: true,
  })
  const neto = canonicalCash(entradas.stripe, entradas.internal, [], entradas.devoluciones).net
  assert.equal(neto, 3500, '1000 internos + 2000 de Stripe (pay_2 sin duplicar) + 500 solo en Stripe')
  assert.notEqual(
    cobros.reduce((a, c) => a + c.gross_amount, 0),
    neto,
    'la suma bruta de cobros internos no es el Cash Collected canónico'
  )

  // Unit Economics usa el mismo buildPeriodFunnel y el mismo cobro canónico.
  const ue = buildSalesOverview(citas, ventas, [], 'todos', ahora)
  casi(ue.tasaAsistencia, embudo.asistencia.valor, 'asistencia en Unit Economics')
  assert.equal(ue.ventas, ventas.filter((v) => v.status === 'active').length)
})

test('las cuatro pantallas leen las piezas canónicas de ventas, cobrado, asistencia y cierre', () => {
  const dashboard = leer('app/[tenant]/dashboard/page.tsx')
  assert.match(dashboard, /import \{ canonicalCash, serieCanonicaCash/)
  assert.match(dashboard, /entradasCashDelPeriodo\(/)
  assert.match(dashboard, /periodKpis\(filteredSales, filteredCollections\)/)

  const ventas = leer('app/[tenant]/analitica/embudo/page.tsx')
  assert.match(ventas, /import \{ canonicalCash, type StripePaymentRow \} from '@\/lib\/canonical\/cash'/)
  assert.match(ventas, /entradasCashDelPeriodo\(\{/)
  assert.match(ventas, /const cobrado = cashDelPeriodo\.net/)
  assert.match(ventas, /buildPeriodFunnel\(\[\], salesCalls, monthSales, false, range\)/)
  assert.match(ventas, /previoDe\(metrics\.cobrado, cashPrevio\?\.net, sinDecimales\)/)

  const ranking = leer('app/[tenant]/analitica/ranking/page.tsx')
  assert.match(ranking, /canonicalizeAppointments\(/)
  assert.match(ranking, /cuentaComoVenta\(s\)/)
  assert.match(ranking, /!isRescheduled\(a\.status\)/)
  assert.match(ranking, /teamRanking\(filteredSales, filteredCollections, usersWithRole, 'closer'\)/)

  const unit = leer('app/[tenant]/unit-economics/page.tsx')
  assert.match(unit, /import \{ canonicalCash, serieCanonicaCash/)
  assert.match(unit, /buildPeriodFunnel\(contacts, appointments, sales, hayPeriodo, rango\)/)
  assert.match(unit, /const totalCashCollected = cash\.net/)
})

test('asistencia y cierre usan las reglas únicas en las cuatro pantallas', () => {
  const regla = (f) => {
    const t = leer(f)
    assert.match(t, /buildPeriodFunnel|medirAsistencia|medirCierre|buildSalesOverview/)
  }
  for (const f of ['app/[tenant]/analitica/embudo/page.tsx', 'app/[tenant]/unit-economics/page.tsx']) regla(f)
  // Ranking no pinta tasa de asistencia global: su % show por setter sale de setterAgendaStats,
  // vigilado por tests/metrics/cuadre-tasas.test.mjs con la misma regla única.
  const ranking = leer('app/[tenant]/analitica/ranking/page.tsx')
  assert.match(ranking, /setterAgendaStats\(filteredAppointments/)
  // El cierre sobre asistidas de Ventas y de Unit Economics sale de medirCierre (vía buildPeriodFunnel).
  const cierre = medirCierre(
    citas,
    ventas.filter((v) => v.status === 'active'),
    ahora
  )
  casi(cierre.sobreAsistidas, 100, 'cierre sobre 2 asistidas con 2 ventas')
})
