import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { financialTrend, periodKpis } from '../../lib/analytics.ts'
import { canonicalCash } from '../../lib/canonical/cash.ts'
import {
  coleccionesVinculadasDelPeriodo,
  entradasCashDelPeriodo,
  hayPeriodoAnterior,
  ventasDelPeriodo,
} from '../../lib/dashboard/finanzas-periodo.ts'
import { getPreviousPeriodRange } from '../../lib/filters/period.ts'

const sales = [
  {
    id: 'old',
    gross_amount: 900,
    status: 'active',
    sale_date: '2026-07-20',
    closer_id: null,
    setter_id: null,
    contact_id: null,
  },
  {
    id: 'current',
    gross_amount: 1200,
    status: 'active',
    sale_date: '2026-08-05',
    closer_id: null,
    setter_id: null,
    contact_id: null,
  },
]
const collections = [
  { sale_id: 'old', gross_amount: 300, collected_at: '2026-08-06', status: 'collected' },
  { sale_id: 'current', gross_amount: 400, collected_at: '2026-08-07', status: 'collected' },
]
// Agosto en hora de Madrid, como lo entrega el selector de periodo.
const range = { from: new Date('2026-08-01T00:00:00+02:00'), to: new Date('2026-08-31T23:59:59.999+02:00') }

test('los KPIs del periodo separan booked y collected por la fecha de cada hecho', () => {
  const kpis = periodKpis([sales[1]], collections)
  assert.equal(kpis.gross, 1200)
  assert.equal(kpis.cash, 700, 'el cobro de una venta anterior también entra cuando se cobra en el periodo')
  assert.equal(kpis.avgCash, 350)
})

test('el ticket medio agrupa varias ventas del mismo cliente', () => {
  const kpis = periodKpis(
    [
      { ...sales[1], id: 'sale-a', contact_id: 'contact-1', gross_amount: 1200 },
      { ...sales[1], id: 'sale-b', contact_id: 'contact-1', gross_amount: 800 },
      { ...sales[1], id: 'sale-c', contact_id: 'contact-2', gross_amount: 1000 },
    ],
    []
  )
  assert.equal(kpis.avgTicket, 1500)
})

test('la tendencia usa exactamente el rango activo y conserva días sin movimientos', () => {
  const result = financialTrend(sales, collections, range)
  assert.equal(result.granularity, 'día')
  assert.equal(result.points.length, 31)
  assert.equal(
    result.points.reduce((sum, point) => sum + point.amount, 0),
    1200
  )
  assert.equal(
    result.points.reduce((sum, point) => sum + point.cash, 0),
    700
  )
})

test('Analítica reutiliza las series financieras del brief, sin una consulta o fórmula paralela', () => {
  const route = readFileSync(
    new URL('../../app/api/[tenant]/evergreen/metricas/brief/route.ts', import.meta.url),
    'utf8'
  )
  const panel = readFileSync(new URL('../../components/metrics/PanelGrowth.tsx', import.meta.url), 'utf8')
  assert.match(route, /serieFacturacion: serieFacturacionObservada/)
  assert.match(route, /serieCash: serieCashObservada/)
  assert.match(route, /serieFacturacionObservada = consulta\.serieFacturacion\.filter/)
  assert.match(route, /serieCashObservada = consulta\.serieCash\.filter/)
  assert.match(panel, /<SalesChart/)
  assert.match(panel, /acumulado del periodo/)
})

test('serie con fuente consolidada no vuelve a sumar los cobros internos', () => {
  const range = { from: new Date('2026-08-01T00:00:00Z'), to: new Date('2026-08-31T23:59:59Z') }
  const result = financialTrend(
    [],
    [{ sale_id: 's', gross_amount: 100, collected_at: '2026-08-05', status: 'collected' }],
    range,
    new Map([
      ['2026-08-05', 150],
      ['2026-08-06', 25],
    ])
  )
  assert.equal(
    result.points.reduce((sum, p) => sum + p.cash, 0),
    175
  )
})

test('los cobros de ventas anteriores cuentan en el periodo y los huérfanos no se cuelan', () => {
  const scoped = new Set(['old', 'current'])
  const cols = [
    {
      id: 'c-old',
      sale_id: 'old',
      gross_amount: 300,
      collected_at: '2026-08-06',
      status: 'collected',
      payment_reference: null,
    },
    {
      id: 'c-current',
      sale_id: 'current',
      gross_amount: 400,
      collected_at: '2026-08-07',
      status: 'collected',
      payment_reference: null,
    },
    {
      id: 'c-july',
      sale_id: 'old',
      gross_amount: 100,
      collected_at: '2026-07-15',
      status: 'collected',
      payment_reference: null,
    },
    {
      id: 'c-orphan',
      sale_id: 'deleted-sale',
      gross_amount: 999,
      collected_at: '2026-08-10',
      status: 'collected',
      payment_reference: null,
    },
  ]
  const ventas = ventasDelPeriodo(sales, range, () => true)
  assert.deepEqual(
    ventas.map((s) => s.id),
    ['current'],
    'la facturación es solo de ventas del periodo'
  )
  const colecciones = coleccionesVinculadasDelPeriodo(cols, scoped, range)
  assert.deepEqual(
    colecciones.map((c) => c.id),
    ['c-old', 'c-current'],
    'entra el cobro del periodo de una venta anterior; fuera el huérfano y el de otro mes'
  )
  const entradas = entradasCashDelPeriodo({
    collections: cols,
    stripePayments: [],
    scopedSaleIds: scoped,
    range,
    sinFiltroPersona: true,
  })
  assert.deepEqual(
    entradas.internal.map((c) => c.id),
    ['c-old', 'c-current'],
    'la caja canónica tampoco admite colecciones huérfanas'
  )
  assert.equal(canonicalCash(entradas.stripe, entradas.internal, [], entradas.devoluciones).net, 700)
  const kpis = periodKpis(ventas, colecciones)
  assert.equal(kpis.gross, 1200)
  assert.equal(kpis.cash, 700)
})

test('la comparación usa el rango anterior completo, no filas del periodo actual', () => {
  const previousRange = getPreviousPeriodRange(range)
  assert.equal(hayPeriodoAnterior(previousRange), true)
  assert.deepEqual(
    ventasDelPeriodo(sales, previousRange, () => true).map((s) => s.id),
    ['old']
  )
  assert.deepEqual(
    ventasDelPeriodo(sales, range, () => true).map((s) => s.id),
    ['current']
  )

  const scoped = new Set(['old', 'current'])
  const cols = [
    { id: 'c-old-aug', sale_id: 'old', gross_amount: 300, collected_at: '2026-08-06', status: 'collected' },
    { id: 'c-old-jul', sale_id: 'old', gross_amount: 200, collected_at: '2026-07-15', status: 'collected' },
    { id: 'c-current-aug', sale_id: 'current', gross_amount: 400, collected_at: '2026-08-07', status: 'collected' },
  ]
  const actual = coleccionesVinculadasDelPeriodo(cols, scoped, range)
  const previo = coleccionesVinculadasDelPeriodo(cols, scoped, previousRange)
  assert.deepEqual(
    actual.map((c) => c.id),
    ['c-old-aug', 'c-current-aug']
  )
  assert.deepEqual(
    previo.map((c) => c.id),
    ['c-old-jul']
  )
  assert.equal(
    periodKpis(
      ventasDelPeriodo(sales, range, () => true),
      actual
    ).cash,
    700
  )
  assert.equal(
    periodKpis(
      ventasDelPeriodo(sales, previousRange, () => true),
      previo
    ).cash,
    200
  )
})

test('«Todo» no tiene periodo anterior: la comparación no repite todo el histórico actual', () => {
  const todo = { from: null, to: null }
  assert.equal(hayPeriodoAnterior(todo), false)
  assert.equal(hayPeriodoAnterior(getPreviousPeriodRange(todo)), false)
  assert.deepEqual(
    ventasDelPeriodo(sales, null, () => true),
    []
  )
  assert.deepEqual(coleccionesVinculadasDelPeriodo(collections, new Set(['old', 'current']), null), [])
  assert.deepEqual(
    entradasCashDelPeriodo({
      collections,
      stripePayments: [],
      scopedSaleIds: new Set(['old', 'current']),
      range: null,
      sinFiltroPersona: true,
    }),
    { internal: [], stripe: [], devoluciones: [] }
  )
})

test('un pago de Stripe del periodo de una venta anterior se atribuye a la persona por su referencia', () => {
  const cols = [
    {
      id: 'c-old-jul',
      sale_id: 'old',
      gross_amount: 300,
      collected_at: '2026-07-15',
      status: 'collected',
      payment_reference: 'pi_old',
    },
  ]
  const stripe = [
    {
      payment_id: 'pi_old',
      charge_id: 'ch_old',
      amount: 300,
      refunded_amount: 0,
      status: 'succeeded',
      paid_at: '2026-08-06T10:00:00Z',
      refunded_at: null,
      customer_email: null,
      currency: 'eur',
    },
  ]
  const entradas = entradasCashDelPeriodo({
    collections: cols,
    stripePayments: stripe,
    scopedSaleIds: new Set(['old']),
    range,
    sinFiltroPersona: false,
  })
  assert.deepEqual(entradas.internal, [], 'la colección es de julio, no del periodo')
  assert.deepEqual(
    entradas.stripe.map((p) => p.payment_id),
    ['pi_old']
  )
  assert.equal(canonicalCash(entradas.stripe, entradas.internal, [], entradas.devoluciones).net, 300)
})

test('el dashboard usa los helpers de periodo y caja y compara contra el periodo anterior real', () => {
  const page = readFileSync(new URL('../../app/[tenant]/dashboard/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /ventasDelPeriodo\(sales, previousRangeComparable, saleMatches\)/)
  assert.match(page, /coleccionesVinculadasDelPeriodo\(collections, scopedSaleIds, previousRangeComparable\)/)
  assert.match(page, /hayPeriodoAnterior\(previousRange\) \? previousRange : null/)
  assert.match(page, /range: previousRangeComparable/)
  assert.match(page, /compareLabel: 'vs periodo anterior'/)
  assert.doesNotMatch(page, /vs mes anterior/)
  assert.doesNotMatch(page, /const cashInputs =/)
})

test('el mes empieza el día 1 aunque el navegador esté en otro huso', () => {
  // Diciembre en Madrid empieza el 30 de noviembre a las 23:00 UTC: en UTC, Canarias o Latinoamérica salía «30 nov».
  const zona = process.env.TZ
  try {
    for (const tz of ['UTC', 'Atlantic/Canary', 'America/Bogota', 'Europe/Madrid']) {
      process.env.TZ = tz
      const mes = { from: new Date('2025-11-30T23:00:00Z'), to: new Date('2025-12-31T22:59:59.999Z') }
      const { points } = financialTrend([], [], mes)
      assert.equal(points.length, 31, tz)
      assert.match(points[0].date, /^0?1 dic/, tz)
    }
  } finally {
    if (zona === undefined) delete process.env.TZ
    else process.env.TZ = zona
  }
})
