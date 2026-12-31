// ROAS con lo cobrado y con lo facturado en los tres ámbitos (docs/METRICS.md §8):
// Ads (atribuido a Meta), Negocio (MER, todo) y Marketing (cierres con campaña).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildRevenueAttribution } from '../lib/meta/revenue-attribution.ts'

test('cada campaña trae su cobrado y su facturado de las mismas ventas', () => {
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
    sales: [
      {
        id: 's1',
        contact_id: 'a',
        appointment_id: 'cita-a',
        sale_date: '2026-10-04',
        gross_amount: 1000,
        status: 'active',
        payment_plan_method: null,
        reservation_completed_at: null,
      },
    ],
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
  assert.equal(r.campaigns[0].bookedRevenue, 1000) // importe contratado
  assert.equal(r.campaigns[0].cashCollected, 250) // cobrado hasta hoy
})

test('las pantallas de Ads, Negocio, Marketing y Campañas usan lo facturado además de lo cobrado', () => {
  const leer = (ruta) => readFileSync(ruta, 'utf8')
  assert.match(leer('lib/hooks/useCobradoAtribuido.ts'), /bookedRevenue/)
  assert.match(leer('components/os/AdsFunnelPanel.tsx'), /roasFacturado/)
  const unitEconomics = leer('app/[tenant]/unit-economics/page.tsx')
  assert.match(unitEconomics, /merFacturado/)
  assert.match(unitEconomics, /roasFacturado/)
  assert.match(unitEconomics, /facturadoDeCierres/)
  assert.match(leer('lib/marketing/retorno.ts'), /retornoFacturado/)
  assert.match(leer('components/marketing/graficas.tsx'), /retornoFacturado/)
  assert.match(leer('components/marketing/TablaCampanas.tsx'), /retornoFacturado/)
  assert.match(leer('components/marketing/ResumenCampanas.tsx'), /t\.facturado/)
})
