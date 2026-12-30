// REGRESIÓN: junto a ROAS y CAC se declara el % de gasto sin campaña y el % de ventas sin
// UTM o campaña. Un hueco no es un cero: sin muestra el porcentaje es null («—»), no 0 %.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { buildRevenueAttribution } from '../../lib/meta/revenue-attribution.ts'
import { pctSinAtribuir } from '../../lib/ads/funnel.ts'

const campaignId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const catalog = {
  campaigns: [{ id: campaignId, external_id: '120252786405750750', name: 'Captación' }],
  ads: [],
}

const cita = (id, contactId, extra = {}) => ({
  id,
  contact_id: contactId,
  appointment_datetime: '2026-10-01T10:00:00Z',
  status: 'show',
  utm_source: 'facebook',
  utm_campaign: 'Captación',
  attribution_booking: null,
  contacts: null, // sin campaña heredada del contacto: decide el UTM de la cita
  ...extra,
})

const venta = (id, contactId, appointmentId, extra = {}) => ({
  id,
  appointment_id: appointmentId,
  contact_id: contactId,
  sale_date: '2026-10-02',
  gross_amount: 100,
  status: 'active',
  reservation_completed_at: null,
  payment_plan_method: null,
  ...extra,
})

test('las ventas sin campaña resuelta se cuentan aparte (sin colapsar con las atribuidas)', () => {
  const result = buildRevenueAttribution({
    appointments: [
      cita('a1', 'c1'), // campaña resuelta por nombre
      cita('a2', 'c2', { utm_source: null, utm_campaign: null }), // sin UTM ni campaña
      cita('a3', 'c3', { utm_source: 'google', utm_campaign: 'otra' }), // señal que no es Meta/catálogo
    ],
    sales: [venta('s1', 'c1', 'a1'), venta('s2', 'c2', 'a2'), venta('s3', 'c3', 'a3')],
    collections: [],
    refunds: [],
    stripePayments: [],
    catalog,
  })

  assert.equal(result.coverage.sales, 3)
  assert.equal(result.coverage.salesSinCampana, 2, 's2 y s3 no tienen campaña atribuida')
  assert.equal(result.coverage.salesAttributed, 3, 'las ventas siguen entrando en la cohorte')
  // Sin periodSales, el denominador del periodo cae a las ventas de la cohorte (compatibilidad).
  assert.equal(result.coverage.salesPeriodo, 3)
  assert.equal(result.coverage.salesPeriodoSinCampana, 2)
})

test('el % de ventas sin UTM o campaña usa TODAS las ventas del periodo, también las sin cita', () => {
  const appointments = [
    cita('a1', 'c1'), // campaña resuelta por nombre
    cita('a2', 'c2', { utm_source: null, utm_campaign: null }), // sin UTM ni campaña
  ]
  const cohorte = [venta('s1', 'c1', 'a1'), venta('s2', 'c2', 'a2')]
  // Ventas del periodo SIN cita enlazable: una viene de un contacto con campaña en el catálogo y
  // otra de un contacto sin ninguna señal. La de contacto con campaña no tiene cita en el periodo.
  const sinCitaConCampana = venta('s3', 'c3', null, { contacts: { campaign_id: campaignId } })
  const sinCitaNiCampana = venta('s4', 'c4', null, { contacts: { campaign_id: null } })

  const result = buildRevenueAttribution({
    appointments,
    sales: cohorte,
    periodSales: [...cohorte, sinCitaConCampana, sinCitaNiCampana],
    collections: [],
    refunds: [],
    stripePayments: [],
    catalog,
  })

  assert.equal(result.coverage.sales, 2, 'la cohorte de agendas no cambia')
  assert.equal(result.coverage.salesSinCampana, 1, 's2 es la única venta de la cohorte sin campaña')
  assert.equal(result.coverage.salesPeriodo, 4, 'el denominador son todas las ventas del periodo, con cita o sin ella')
  assert.equal(
    result.coverage.salesPeriodoSinCampana,
    2,
    's2 (sin UTM) y s4 (sin cita ni campaña en el contacto) cuentan como sin campaña'
  )
  assert.equal(pctSinAtribuir(result.coverage.salesPeriodoSinCampana, result.coverage.salesPeriodo), 50)
})

test('una venta del periodo fuera de la cohorte se atribuye por el toque vigente del contacto', () => {
  const result = buildRevenueAttribution({
    appointments: [cita('a1', 'c1')],
    sales: [venta('s1', 'c1', 'a1')],
    periodSales: [
      venta('s1', 'c1', 'a1'),
      // Sin cita y sin contacts.campaign_id: la resuelve el UTM del toque vigente del contacto.
      venta('s2', 'c2', null, {
        contactAttribution: { utm_source: 'facebook', utm_campaign: 'Captación' },
      }),
      // Sin cita y con una señal que no casa con el catálogo: cuenta como sin campaña.
      venta('s3', 'c3', null, {
        contactAttribution: { utm_source: 'facebook', utm_campaign: 'Campaña borrada' },
      }),
    ],
    collections: [],
    refunds: [],
    stripePayments: [],
    catalog,
  })

  assert.equal(result.coverage.salesPeriodo, 3)
  assert.equal(result.coverage.salesPeriodoSinCampana, 1)
})

test('el loader lee las ventas del periodo por sale_date y se las pasa al builder', () => {
  const loader = readFileSync('lib/meta/revenue-attribution-load.ts', 'utf8')
  assert.match(loader, /\.gte\('sale_date', from\)/)
  assert.match(loader, /\.lte\('sale_date', to\)/)
  assert.match(loader, /periodSales/)
  // La venta sin cita se decide por el contacto: su campaña y su toque vigente.
  assert.match(loader, /filasContacto = await rowsByIds\(sb, 'contacts', 'id,campaign_id'/)
  assert.match(loader, /contactAttribution: contactId \? \(attrByContact\.get\(contactId\) \?\? null\) : null/)
})

test('el porcentaje sin atribuir es null sin muestra, nunca 0', () => {
  assert.equal(pctSinAtribuir(0, 0), null)
  assert.equal(pctSinAtribuir(0, 4), 0)
  assert.equal(pctSinAtribuir(1, 4), 25)
})

test('el embudo de Ads pinta la cobertura junto a ROAS y CAC y conecta sus fuentes', () => {
  const panel = readFileSync('components/os/AdsFunnelPanel.tsx', 'utf8')
  assert.match(panel, /'% gasto sin campaña'|% gasto sin campaña/)
  assert.match(panel, /% ventas sin UTM o campaña/)
  assert.match(panel, /pctSinAtribuir\(/)
  assert.match(panel, /cobrado\.coverage/)

  const page = readFileSync('app/[tenant]/marketing/adquisicion/campanas/page.tsx', 'utf8')
  assert.match(page, /gastoSinCampana=\{spendScope\}/)
  assert.match(page, /spendSinCampana: Number\(json\.spendSinCampana\)/)

  const spend = readFileSync('app/api/[tenant]/evergreen/meta/spend-range/route.ts', 'utf8')
  assert.match(spend, /spendSinCampana/)
  assert.match(spend, /spendTotal/)

  assert.match(panel, /salesPeriodoSinCampana/)
  assert.match(panel, /pctSinAtribuir\(cobrado\.coverage\.salesPeriodoSinCampana, cobrado\.coverage\.salesPeriodo\)/)

  const hook = readFileSync('lib/hooks/useCobradoAtribuido.ts', 'utf8')
  assert.match(hook, /salesSinCampana/)
  assert.match(hook, /salesPeriodoSinCampana/)

  const attribution = readFileSync('lib/meta/revenue-attribution.ts', 'utf8')
  assert.match(attribution, /salesSinCampana/)
  assert.match(attribution, /salesPeriodoSinCampana/)
})
