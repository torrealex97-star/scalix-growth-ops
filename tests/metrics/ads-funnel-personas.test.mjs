import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { computeAdFunnel } from '../../lib/ads/funnel.ts'
import { buildRevenueAttribution } from '../../lib/meta/revenue-attribution.ts'
import { filasCampanas } from '../../lib/marketing/retorno.ts'

const campana = (extra = {}) => ({
  id: 'camp1',
  name: 'Captación',
  provider: 'meta',
  adspend: 100,
  impressions: 1000,
  reach: 800,
  link_clicks: 100,
  landing_views: 50,
  meta_leads: 10,
  funnel_leads: 4,
  leads_generated: 10,
  appointments_count: 2,
  shows_count: 1,
  sales_count: 1,
  sales_revenue: 0,
  followers: 0,
  ...extra,
})

test('el embudo de Ads usa los leads del CRM (contactos únicos), no los que reporta Meta', () => {
  const f = computeAdFunnel([campana()])
  assert.equal(f.leads, 4, 'leads del CRM: funnel_leads')
  assert.equal(f.leadsMeta, 10, 'lo que reporta Meta se conserva aparte para declarar la diferencia')
  assert.equal(f.cpl, 25, 'el coste por lead se calcula sobre la misma unidad que la etapa')
  assert.equal(f.pctConversionVSL, 50, 'agendas / leads del CRM')

  const manual = computeAdFunnel([campana({ provider: null, funnel_leads: 0, meta_leads: 0, leads_generated: 3 })])
  assert.equal(manual.leads, 3, 'en las manuales valen los leads apuntados a mano')
})

test('las personas de la atribución se deduplican por contacto en agenda, asistencia y cierre', () => {
  const campaignId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const cita = (id, contactId, status, extra = {}) => ({
    id,
    contact_id: contactId,
    appointment_datetime: '2026-10-01T10:00:00Z',
    status,
    utm_source: '120252786405750750',
    attribution_booking: null,
    contacts: { campaign_id: campaignId },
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
  const result = buildRevenueAttribution({
    appointments: [
      cita('a1', 'c1', 'show'),
      cita('a2', 'c1', 'completed', { appointment_datetime: '2026-10-01T12:00:00Z' }),
      cita('a3', 'c2', 'no_show'),
      cita('a4', 'c3', 'scheduled'),
    ],
    sales: [venta('s1', 'c1', 'a1'), venta('s2', 'c1', 'a2')],
    collections: [],
    refunds: [],
    stripePayments: [],
    catalog: {
      campaigns: [{ id: campaignId, external_id: '120252786405750750', name: 'Captación' }],
      ads: [],
    },
    campaignSpend: { [campaignId]: 100 },
  })

  const row = result.campaigns.find((r) => r.resolved)
  assert.ok(row)
  assert.equal(row.booked, 4, 'los eventos de agenda no cambian')
  assert.equal(row.shows, 2)
  assert.equal(row.sales, 2)
  assert.equal(row.peopleBooked, 3, 'c1, c2 y c3: una persona con dos citas cuenta una vez')
  assert.equal(row.peopleShows, 1, 'solo c1 asistió, aunque asistiera dos veces')
  assert.equal(row.peopleSales, 1, 'c1 compró dos veces, pero es una persona')

  assert.equal(result.summary.peopleBooked, 3)
  assert.equal(result.summary.peopleShows, 1)
  assert.equal(result.summary.peopleSales, 1)
})

test('la fila de campaña lleva las personas deduplicadas al embudo', () => {
  const [fila] = filasCampanas(
    [campana()],
    [],
    [
      {
        campaignId: 'camp1',
        booked: 4,
        shows: 2,
        noShows: 1,
        sales: 2,
        cashCollected: 0,
        peopleBooked: 3,
        peopleShows: 1,
        peopleSales: 1,
      },
    ]
  )
  assert.deepEqual([fila.resultado?.peopleBooked, fila.resultado?.peopleShows, fila.resultado?.peopleSales], [3, 1, 1])
})

test('los porcentajes del embudo tienen nombres claros y la diferencia con Meta se declara', () => {
  const panel = readFileSync('components/os/AdsFunnelPanel.tsx', 'utf8')
  assert.doesNotMatch(panel, /Conversión VSL|% conversión|% Registro|show up/i)
  assert.match(panel, /% pasan de la anterior/)
  assert.match(panel, /% visita → lead/)
  assert.match(panel, /% lead → agenda/)
  assert.match(panel, /Los leads no cuadran/)
  assert.match(panel, /f\.leadsMeta/)
  assert.match(panel, /contactos únicos del CRM/)

  const daily = readFileSync('components/os/DailyMetricsPanel.tsx', 'utf8')
  assert.doesNotMatch(daily, /conversión VSL|% Carga|Tasa de registro/i)
  assert.match(daily, /% clic → visita/)
  assert.match(daily, /% visita → lead/)
  assert.match(daily, /% lead → agenda/)
})
