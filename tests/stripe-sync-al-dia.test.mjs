// El sync de pagos de Stripe se pone al día EN VARIAS EJECUCIONES. Antes releía siempre las mismas páginas más
// recientes: `truncated` quedaba verdadero para siempre, cada pasada se registraba como `escritura_parcial` y
// el histórico antiguo no se alcanzaba nunca.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  aSegundosUnix,
  DIAS_RECIENTES,
  huboProgreso,
  inicioVentanaReciente,
} from '../lib/finance/stripePaymentsSync.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')

test('la ventana reciente son los últimos 14 días en segundos Unix', () => {
  const ahora = Date.parse('2026-12-17T12:00:00Z')
  assert.equal(DIAS_RECIENTES, 14)
  assert.equal(inicioVentanaReciente(ahora), Math.floor(Date.parse('2026-12-03T12:00:00Z') / 1000))
})

test('aSegundosUnix convierte fechas ISO y rechaza lo que no lo es', () => {
  assert.equal(aSegundosUnix('2026-10-01T00:00:00Z'), Math.floor(Date.parse('2026-10-01T00:00:00Z') / 1000))
  assert.equal(aSegundosUnix(null), null)
  assert.equal(aSegundosUnix(''), null)
  assert.equal(aSegundosUnix('no es una fecha'), null)
})

test('hay progreso si la frontera retrocede o si el espejo vacío ya tiene pagos', () => {
  assert.equal(huboProgreso(null, '2026-12-01T00:00:00Z'), true, 'primera carga')
  assert.equal(huboProgreso('2026-12-01T00:00:00Z', '2026-09-01T00:00:00Z'), true, 'el histórico avanzó')
  assert.equal(huboProgreso('2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'), false, 'sigue donde estaba')
  assert.equal(huboProgreso(null, null), false, 'no se escribió nada')
  assert.equal(huboProgreso('2026-09-01T00:00:00Z', null), false)
})

test('el sync pide a Stripe solo la ventana indicada (created[gte] / created[lte])', () => {
  const src = read('lib/finance/stripePaymentsSync.ts')
  assert.match(src, /query\.set\('created\[gte\]'/)
  assert.match(src, /query\.set\('created\[lte\]'/)
})

test('el orquestador refresca lo reciente y continúa el histórico desde la frontera del espejo', () => {
  const src = read('lib/finance/stripePaymentsSync.ts')
  const fn = src.slice(src.indexOf('export async function syncStripePaymentsAlDia'))
  assert.match(fn, /pagoMasAntiguo\(sb, tenantId\)/, 'la frontera sale del propio espejo')
  assert.match(fn, /creado: \{ gte: inicioVentanaReciente/, 'refresco de los últimos días')
  assert.match(fn, /creado: \{ lte: frontera \}/, 'histórico desde la frontera hacia atrás')
  assert.match(fn, /progreso: huboProgreso\(fronteraAntes, fronteraDespues\)/)
})

test('el cron solo declara fallo si la pasada quedó cortada SIN avanzar el histórico', () => {
  const cron = read('app/api/[tenant]/evergreen/cron/stripe-payments/route.ts')
  assert.match(cron, /r\.truncated && !r\.progreso/, 'truncado con progreso es continuar, no avería')
  assert.match(cron, /historico_pendiente: r\.truncated && r\.progreso/)
  assert.doesNotMatch(cron, /Stripe tenía más pagos por leer de los que caben en una ejecución/)
})
