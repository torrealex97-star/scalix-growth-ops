// ROAS con lo cobrado y con lo facturado en los tres ámbitos (docs/METRICS.md §8):
// Ads (atribuido a Meta), Negocio (MER, todo) y Marketing (cierres con campaña).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildRevenueAttribution } from '../lib/meta/revenue-attribution.ts'

const venta = (id, contacto) => ({
  id,
  contact_id: contacto,
  appointment_id: `cita-${contacto}`,
  sale_date: '2026-10-04',
  gross_amount: 1000,
  status: 'active',
  payment_plan_method: null,
  reservation_completed_at: null,
})

test('la atribución devuelve lo cobrado y lo facturado de las mismas ventas', () => {
  const r = buildRevenueAttribution({
    appointments: [
      {
        id: 'cita-a',
        contact_id: 'a',
        appointment_datetime: '2026-10-03T10:00:00Z',
        status: 'show',
        utm_source: 'facebook',
        utm_campaign: 'campana uno',
      },
    ],
    sales: [venta('s1', 'a')],
    collections: [
      {
        id: 'k1',
        sale_id: 's1',
        gross_amount: 250,
        payment_reference: null,
        status: 'collected',
        collected_at: '2026-10-05T10:00:00Z',
      },
    ],
    refunds: [],
    stripePayments: [],
    catalog: { campaigns: [{ id: 'camp1', external_id: '1', name: 'campana uno' }], ads: [] },
    campaignSpend: { camp1: 500 },
  })
  assert.equal(r.summary.bookedRevenue, 1000)
  assert.equal(r.summary.cashCollected, 250)
  assert.equal(r.summary.cashRoas, 0.5) // 250 / 500
})

test('las tres pantallas leen lo facturado de la misma lectura', () => {
  const hook = readFileSync('lib/hooks/useCobradoAtribuido.ts', 'utf8')
  assert.match(hook, /bookedRevenue/)
  const ads = readFileSync('components/os/AdsFunnelPanel.tsx', 'utf8')
  assert.match(ads, /roasFacturado/)
  assert.match(ads, /Facturado: \$\{fmtEur\(cobrado\.facturado\)\}/)
  assert.doesNotMatch(ads, /Ya no usa lo facturado/)
  const ue = readFileSync('app/[tenant]/unit-economics/page.tsx', 'utf8')
  assert.match(ue, /merFacturado/)
  assert.match(ue, /facturadoDeCierres/)
  assert.match(ue, /roasFacturado/)
  assert.doesNotMatch(ue, /Ya no usa lo facturado/)
})
