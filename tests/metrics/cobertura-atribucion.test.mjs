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

const venta = (id, contactId, appointmentId) => ({
  id,
  appointment_id: appointmentId,
  contact_id: contactId,
  sale_date: '2026-10-02',
  gross_amount: 100,
  status: 'active',
  reservation_completed_at: null,
  payment_plan_method: null,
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

  const hook = readFileSync('lib/hooks/useCobradoAtribuido.ts', 'utf8')
  assert.match(hook, /salesSinCampana/)

  const attribution = readFileSync('lib/meta/revenue-attribution.ts', 'utf8')
  assert.match(attribution, /salesSinCampana/)
})
