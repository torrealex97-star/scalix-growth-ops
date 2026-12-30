// REGRESIÓN: en el embudo de Ads la cifra inversión / cierres se llama «Coste por cierre» y tiene
// su tarjeta junto a ROAS. NO se llama CAC: el CAC canónico es gasto / clientes únicos del canal y
// vive en Unit Economics (docs/METRICS.md §6). Sin cierres el coste es null («—»), nunca 0.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { computeAdFunnel } from '../../lib/ads/funnel.ts'

const campana = (extra = {}) => ({
  id: 'c1',
  name: 'Captación',
  provider: 'meta',
  adspend: 300,
  impressions: 1000,
  link_clicks: 100,
  landing_views: 50,
  funnel_leads: 10,
  meta_leads: 10,
  appointments_count: 5,
  shows_count: 4,
  sales_count: 3,
  sales_revenue: 900,
  followers: 0,
  reach: 0,
  ...extra,
})

test('el coste por cierre es inversión / cierres y es null sin cierres', () => {
  const f = computeAdFunnel([campana()])
  assert.equal(f.cpa, 100)
  assert.equal(f.costeCierre, 100)

  const sinCierres = computeAdFunnel([campana({ sales_count: 0 })])
  assert.equal(sinCierres.cpa, null, 'sin cierres el coste por cierre es «—», no 0')
})

test('el embudo de Ads pinta «Coste por cierre» junto a ROAS y no lo llama CAC', () => {
  const panel = readFileSync('components/os/AdsFunnelPanel.tsx', 'utf8')

  // Tarjeta propia con el valor de cierre y su objetivo.
  assert.match(panel, /label: 'Coste por cierre'/)
  assert.match(panel, /value: fmtEur\(f\.cpa\)/)
  assert.match(panel, /targetAlert\(f\.cpa, targets\?\.target_cac \?\? null, 'max'\)/)
  assert.match(panel, /No es el CAC: el CAC por cliente único está en Unit Economics/)

  // La tarjeta va en la fila de KPIs, justo después de ROAS.
  const roasIdx = panel.indexOf("label: 'ROAS'")
  const cierreIdx = panel.indexOf("label: 'Coste por cierre'")
  assert.ok(roasIdx > -1 && cierreIdx > roasIdx, 'la tarjeta de coste por cierre va junto a ROAS')

  // Ninguna etiqueta visible dice «CAC»; solo se nombra en el texto que lo distingue.
  const etiquetas = [...panel.matchAll(/label: '([^']+)'/g)].map((m) => m[1])
  assert.ok(!etiquetas.some((e) => /CAC/i.test(e)), 'ninguna tarjeta se llama CAC')
  assert.equal((panel.match(/'CAC'|>CAC</g) ?? []).length, 0)
})

test('el objetivo de Campañas se nombra «Coste por cierre objetivo», no CAC', () => {
  const page = readFileSync('app/[tenant]/marketing/adquisicion/campanas/page.tsx', 'utf8')
  assert.match(page, /Coste por cierre objetivo/)
  assert.doesNotMatch(page, /CAC de medios objetivo/)
})

test('METRICS.md declara la distinción entre coste por cierre y CAC', () => {
  const metrics = readFileSync('docs/METRICS.md', 'utf8')
  assert.match(metrics, /Coste por cierre\*\* \(inversión \/ cierres\)/)
  assert.match(metrics, /No se llama CAC/)
})
