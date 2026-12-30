// REGRESIÓN: el periodo elegido manda en el embudo de Ads y en el resumen diario, y los dos
// cuentan los leads con la MISMA unidad (contactos únicos del CRM cruzados por UTM), declarando
// aparte lo que reporta Meta.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { computeAdFunnel, deriveDailyRow, sumDailyRows } from '../../lib/ads/funnel.ts'
import { leadsCrmPorCampana } from '../../lib/ads/leads-crm.ts'

const CAMPANA = {
  id: 'camp1',
  externalId: '120252786405750750',
  name: 'Captación',
}

const filaDiaria = (extra = {}) => ({
  date: '2026-12-01',
  inversion: 100,
  impresiones: 1000,
  alcance: 800,
  clicsSalientes: 50,
  visitas: 40,
  registros: 2,
  registrosMeta: 30,
  agendas: 1,
  ...extra,
})

test('los leads CRM del periodo son contactos únicos cruzados por UTM, sin duplicar toques', () => {
  const contactos = [
    { id: 'c1', date: '2026-12-01' },
    { id: 'c2', date: '2026-12-02' },
    { id: 'c3', date: '2026-12-02' },
  ]
  const atribuciones = [
    { contact_id: 'c1', utm_source: 'facebook', utm_campaign: 'captación' },
    { contact_id: 'c1', utm_source: 'facebook', utm_campaign: 'Captación' }, // mismo contacto, dos toques
    { contact_id: 'c2', utm_source: '120252786405750750', utm_campaign: 'otro nombre' }, // identidad por id de campaña
    { contact_id: 'c3', utm_source: 'google', utm_campaign: 'Captación' }, // no es Meta: no cuenta
  ]

  const leads = leadsCrmPorCampana(contactos, atribuciones, [CAMPANA])
  assert.equal(leads.camp1.total, 2, 'c1 y c2; c3 es de Google y no entra')
  assert.deepEqual(leads.camp1.byDate, { '2026-12-01': 1, '2026-12-02': 1 })
})

test('el embudo de Ads responde al rango: los leads del periodo sustituyen al acumulado histórico', () => {
  const historica = {
    id: 'camp1',
    name: 'Captación',
    provider: 'meta',
    adspend: 10000,
    impressions: 100000,
    reach: 80000,
    link_clicks: 5000,
    landing_views: 3000,
    meta_leads: 1684, // lo que reporta Meta en el histórico
    funnel_leads: 218, // contactos únicos del CRM en el histórico
    leads_generated: 1684,
    appointments_count: 20,
    shows_count: 10,
    sales_count: 5,
    sales_revenue: 0,
    followers: 0,
  }
  // Lo que deja la página tras recortar al periodo: gasto/impresiones/leads Meta del rango y
  // funnel_leads = leadsCrmPorCampana del rango.
  const delPeriodo = { ...historica, meta_leads: 30, funnel_leads: 2 }

  const f = computeAdFunnel([delPeriodo])
  assert.equal(f.leads, 2, 'el embudo usa los leads CRM del periodo, no los 218 históricos')
  assert.equal(f.leadsMeta, 30, 'los leads de Meta del periodo se conservan aparte para declarar la brecha')
  assert.notEqual(f.leads, computeAdFunnel([historica]).leads, 'el periodo debe cambiar la etapa de leads')
})

test('el resumen diario usa registros CRM y conserva los de Meta aparte al sumar', () => {
  const rows = [
    deriveDailyRow(filaDiaria({ date: '2026-12-01', registros: 2, registrosMeta: 30 })),
    deriveDailyRow(filaDiaria({ date: '2026-12-02', registros: 1, registrosMeta: 12 })),
  ]
  const total = sumDailyRows(rows)
  assert.equal(total.registros, 3, 'total de contactos únicos del CRM')
  assert.equal(total.registrosMeta, 42, 'total de registros que declara Meta')
})

test('la página y las APIs conectan el periodo y la unidad CRM; la brecha se declara en pantalla', () => {
  const page = readFileSync('app/[tenant]/marketing/adquisicion/campanas/page.tsx', 'utf8')
  assert.match(page, /funnel_leads:\s*d\.leadsCrm/, 'el embudo recibe los leads CRM del rango')
  assert.match(page, /leadsCrm:\s*number/, 'el mapa de rango trae leadsCrm')
  assert.match(
    page,
    /from=\{rangeFrom \?\? \(launchDate \? businessToday\(new Date\(launchDate\)\) : null\)\}/,
    'con «Todo el periodo» el resumen diario arranca en el lanzamiento, no en los últimos 30 días'
  )

  const spend = readFileSync('app/api/[tenant]/evergreen/meta/spend-range/route.ts', 'utf8')
  assert.match(spend, /leadsCrmPorCampana/)
  assert.match(spend, /from\('contact_attributions'\)/)
  assert.match(spend, /byCampaign\[cid\]\.leadsCrm\s*=\s*leadsCrm\[cid\]\?\.total/)

  const daily = readFileSync('app/api/[tenant]/evergreen/meta/daily-funnel/route.ts', 'utf8')
  assert.match(daily, /leadsCrmPorCampana/)
  assert.match(daily, /registros:\s*leadsCrmByDate\.get\(date\)/)
  assert.match(daily, /registrosMeta:\s*a\?\.registrosMeta/)

  const panel = readFileSync('components/os/DailyMetricsPanel.tsx', 'utf8')
  assert.match(panel, /Los registros no cuadran/)
  assert.match(panel, /total\.registrosMeta/)
})
