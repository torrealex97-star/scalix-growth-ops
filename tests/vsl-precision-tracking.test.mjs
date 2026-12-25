import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { sanitizeWatchIntervals, secondsFromIntervals, unirIntervalos } from '../lib/vsl/tracking.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (path) => readFileSync(join(root, path), 'utf8')

test('intervalos: conserva reproducción real y no rellena un salto', () => {
  const intervals = sanitizeWatchIntervals([
    { start: 10, end: 10.8, rate: 1 },
    { start: 600, end: 600.7, rate: 1 },
  ])
  assert.deepEqual(intervals, [
    { start: 10, end: 10.8, rate: 1 },
    { start: 600, end: 600.7, rate: 1 },
  ])
  assert.deepEqual(secondsFromIntervals(intervals), [10, 600])
})

test('intervalos: rechaza rangos imposibles o demasiado largos', () => {
  assert.deepEqual(
    sanitizeWatchIntervals([
      { start: -1, end: 1, rate: 1 },
      { start: 1, end: 9, rate: 1 },
      { start: 4, end: 3, rate: 1 },
      { start: 2, end: 3, rate: 9 },
    ]),
    []
  )
})

test('player manda playback, eventos idempotentes e intervalos por lotes', () => {
  const player = read('components/vsl/VslPlayer.tsx')
  assert.match(player, /playbackId: playbackRef\.current/)
  assert.match(player, /pendingIntervalsRef/)
  assert.match(player, /document\.visibilityState === 'visible'/)
  assert.match(player, /mediaDelta <= plausibleDelta/)
  assert.match(player, /sendBeat\('seek'\)/)
})

test('API valida playback contra la sesión legacy antes del dual-write', () => {
  const route = read('app/api/vsl/track/route.ts')
  assert.match(route, /playback_id = \$\{playbackId\} AND legacy_session_id = \$\{sessionId\}/)
  assert.match(route, /ON CONFLICT \(tenant_id, event_id\) DO NOTHING/)
  assert.match(route, /ON CONFLICT \(tenant_id, playback_id, batch_id, sequence_number\) DO NOTHING/)
})

test('métricas prefieren intervalos precisos y declaran el fallback histórico', () => {
  const route = read('app/api/[tenant]/evergreen/vsl/metrics/[slug]/route.ts')
  const dashboard = read('components/vsl/VslDashboard.tsx')
  assert.match(route, /precisionPlaybacks > 0 \? precisionRows : legacyRows/)
  assert.match(route, /Histórico aproximado anterior al tracking por intervalos/)
  assert.match(route, /generate_series/)
  assert.match(dashboard, /Qué trozos vio cada uno/)
  assert.match(dashboard, /los huecos son segundos no vistos/)
})

test('identify enlaza con CRM solo por email exacto dentro del tenant', () => {
  assert.match(
    read('app/api/vsl/identify/route.ts'),
    /enlazarVisorConContacto\(sess\.tenant_id, sess\.id, cleanEmail\)/
  )
  const route = read('lib/vsl/enlazar.ts')
  assert.match(route, /tenant_id = \$\{tenantId\} AND lower\(email\) = \$\{email\}/)
  assert.match(route, /verified_form_email/)
  assert.match(route, /video_viewer_identified/)
  assert.match(route, /ON CONFLICT \(tenant_id, viewer_id, contact_id\)/)
})

test('unir muestras seguidas ahorra filas sin cambiar los segundos vistos', () => {
  // Como llegan de verdad: cada ~0,25 s, con unos microsegundos entre una y otra.
  const muestras = Array.from({ length: 120 }, (_, i) => ({
    start: 104.6 + i * 0.25 + 0.000004,
    end: 104.85 + i * 0.25,
    rate: 1,
  }))
  const unidos = unirIntervalos(muestras)
  assert.equal(unidos.length, 1)
  assert.deepEqual(secondsFromIntervals(unidos), secondsFromIntervals(muestras))
  const suma = (x) => x.reduce((a, i) => a + i.end - i.start, 0)
  assert.ok(Math.abs(suma(unidos) - suma(muestras)) < 0.01)
  assert.equal(muestras[0].end, 104.85, 'no toca lo recibido')
})

test('un salto, un rebobinado o un cambio de velocidad no se unen', () => {
  const t = (start, end, rate = 1) => ({ start, end, rate })
  const x = [t(1, 2), t(60, 61), t(10, 11), t(11, 12, 1.5)]
  assert.deepEqual(unirIntervalos(x), x)
})
