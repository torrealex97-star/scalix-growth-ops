import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { getPeriodRange } from '@/lib/filters/period'
import { businessToday, businessYm } from '@/lib/dates/business'

// El periodo se construye en hora del negocio. Leerlo con getFullYear/getMonth/getDate da el día anterior a quien
// trabaja al oeste de España: «este mes» pedía el gasto desde el último día del mes pasado.
test('«este mes» empieza el día 1 y pertenece a su mes, sea cual sea la zona del navegador', () => {
  const previa = process.env.TZ
  try {
    for (const tz of ['Europe/Madrid', 'UTC', 'America/Bogota', 'Asia/Tokyo']) {
      process.env.TZ = tz
      const r = getPeriodRange('month', '', '', {}, new Date('2026-12-24T12:00:00Z'))
      assert.equal(businessToday(r.from), '2026-12-01', tz)
      assert.equal(businessToday(r.to), '2026-12-31', tz)
      assert.equal(businessYm(r.from), '2026-12', tz)
    }
  } finally {
    if (previa === undefined) delete process.env.TZ
    else process.env.TZ = previa
  }
})

test('las pantallas que mandan el periodo a la API no lo leen en la zona del navegador', () => {
  for (const f of [
    'app/[tenant]/dashboard/page.tsx',
    'app/[tenant]/unit-economics/page.tsx',
    'components/os/DailyMetricsPanel.tsx',
  ])
    assert.doesNotMatch(readFileSync(f, 'utf8'), /getFullYear\(\)\}-/, f)
  const campanas = readFileSync('app/[tenant]/marketing/adquisicion/campanas/page.tsx', 'utf8')
  assert.match(campanas, /range\.from \? businessToday\(range\.from\)/)
  assert.match(campanas, /range\.to \? businessToday\(range\.to\)/)
})
