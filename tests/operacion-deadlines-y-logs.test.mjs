// W10-01 · deadline en toda llamada externa, y STD-02(a) · telemetría estructurada `evt:`.
// Son estáticas sobre el fuente, mismo patrón que el resto de suites de regresión: si alguien quita
// el timeout o vuelve al log sin estructura, el test falla sin necesitar red ni BD.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(join(raiz, p), 'utf8')

test('ai/call: las descargas de Drive comparten un presupuesto total y cada intento lleva timeout', () => {
  const src = leer('app/api/[tenant]/evergreen/ai/call/route.ts')
  assert.match(src, /const deadline = Date\.now\(\) \+ 20_000/, 'falta el presupuesto total de Drive')
  assert.match(src, /const restante = \(\) => Math\.max\(1_000, deadline - Date\.now\(\)\)/)
  const intentos = (src.match(/await fetch\(/g) || []).length
  const senales = (src.match(/AbortSignal\.timeout\(restante\(\)\)/g) || []).length
  assert.equal(intentos, 4, 'Drive hace cuatro intentos de descarga')
  assert.equal(senales, intentos, 'un intento sin timeout se come la función entera')
})

test('el count de VSL de funnels no queda sin deadline', () => {
  const src = leer('lib/funnels/queries.ts')
  assert.match(src, /signal: AbortSignal\.timeout\(15_000\)/, 'el count contra PostgREST no puede colgarse')
})

test('el webhook de GHL emite su telemetría como `evt:` estructurado', () => {
  const src = leer('app/api/[tenant]/evergreen/webhooks/ghl/route.ts')
  assert.match(src, /console\.log\(JSON\.stringify\(\{ evt: 'ghl\.webhook\.lead'/)
  assert.match(src, /JSON\.stringify\(\{ evt: 'ghl\.webhook\.appointment\.(created|updated)'/)
  assert.ok(!/console\.log\(`/.test(src), 'sin plantillas de log sin estructura')
})
