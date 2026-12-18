import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (src) => src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

const CRON = 'app/api/[tenant]/evergreen/cron/fathom-closers/route.ts'
const LIB = 'lib/fathom/sync-subcuenta.ts'
const SYNC = 'app/api/[tenant]/evergreen/settings/integraciones/history-sync/route.ts'

// El fallo que esto impide: la clave de Fathom de la subcuenta (FATHOM_API_KEY) solo se usaba desde
// el botón de histórico y las llamadas de los closers sin conexión personal no se asignaban nunca.
test('el cron de Fathom sincroniza la clave de la subcuenta, no solo las conexiones personales', () => {
  const c = sinComentarios(read(CRON))
  assert.match(c, /from\('tenants'\)[\s\S]*eq\('status', 'active'\)/)
  assert.match(c, /cfg\.FATHOM_API_KEY/)
  assert.match(c, /sincronizarFathomSubcuenta\(sb, tn\.id, key,/)
  assert.match(
    c,
    /provider: 'fathom'[\s\S]*job: 'fathom-citas'[\s\S]*trigger: 'cron'/,
    'la pasada no queda en el historial'
  )
  assert.match(c, /secrets: \[key\]/, 'la clave debe redactarse de cualquier error guardado')
  // La clave personal sigue entrando por la conexión personal, sin cambios.
  assert.match(c, /sincronizarConexionPersonal\(sb, c,/)
})

// Multi-tenant: la config se lee de la subcuenta concreta, sin el fallback a process.env, para que
// una variable global de Vercel no haga que todas las subcuentas lean las reuniones de la misma cuenta.
test('la clave de Fathom se lee de cada subcuenta y no del entorno global', () => {
  const c = sinComentarios(read(CRON))
  assert.match(c, /import \{ getTenantConfig \} from '@\/lib\/config'/)
  assert.doesNotMatch(c, /getTenantConfigWithFallback/)
  assert.match(c, /getTenantConfig\(tn\.id, true\)/)
})

test('el cron respeta el presupuesto y una subcuenta que falla no tumba a las demas', () => {
  const c = sinComentarios(read(CRON))
  assert.match(c, /maxDuration = 60/)
  assert.match(c, /PRESUPUESTO_MS = 45_000/, 'el presupuesto debe dejar margen real bajo los 60 s')
  assert.match(c, /const deadlineMs = Math\.min\(Date\.now\(\) \+ POR_SUBCUENTA_MS, inicio \+ PRESUPUESTO_MS\)/)
  assert.match(c, /instanceof SyncBusyError/)
  assert.match(
    c,
    /catch \(e\)[\s\S]*subcuentas\.push/,
    'un error de una subcuenta debe quedar anotado sin cortar el bucle'
  )
  // El cron exige CRON_SECRET como el resto.
  assert.match(c, /Bearer \$\{process\.env\.CRON_SECRET\}/)
})

// La paginación y la ingesta por reunión viven en una sola función: el botón (recorrido completo) y
// el cron (recientes + atraso con cursor, con deadline) la llaman igual. Si se duplicara, podrían
// emparejar distinto.
test('boton y cron comparten la misma sincronizacion de subcuenta', () => {
  const lib = sinComentarios(read(LIB))
  assert.match(lib, /procesarMeetingFathom\(sb, tenantId, meeting, \{ dryRun \}\)/)
  assert.match(read(SYNC), /sincronizarFathomSubcuenta\(sb, tenantId, key, \{ dryRun \}\)/)
  const c = sinComentarios(read(CRON))
  assert.match(c, /paginas: PAGINAS_RECIENTES[\s\S]*porPagina: POR_PAGINA[\s\S]*deadlineMs/)
  assert.match(c, /cursor: cursorAtraso[\s\S]*paginas: MAX_PAGINAS_ATRASO[\s\S]*deadlineMs/)
  assert.doesNotMatch(sinComentarios(read(SYNC)), /api\.fathom\.ai/)
})

// El atraso (noviembre y diciembre) no puede depender del botón: el cron guarda el cursor de Fathom
// en el historial de la pasada y la siguiente sigue desde ahí dentro del presupuesto.
test('el cron guarda y reanuda el cursor del atraso, y lo borra al terminar', () => {
  const c = sinComentarios(read(CRON))
  assert.match(
    c,
    /from\('integration_sync_runs'\)[\s\S]*select\('detail'\)[\s\S]*eq\('job', 'fathom-citas'\)/,
    'no lee el cursor de la pasada anterior'
  )
  assert.match(c, /siguienteCursor[\s\S]*atrasoCompleto/, 'el detalle no guarda el estado para la próxima pasada')
  assert.match(c, /cursorAtraso = cursorGuardado \?\? recientes\.siguienteCursor/)
  assert.match(
    c,
    /if \(!alDiaPrevio && cursorAtraso && Date\.now\(\) < deadlineMs\)/,
    'el atraso debe respetar el plazo'
  )
  assert.match(c, /const atrasoCompleto = alDiaPrevio \|\| \(atraso !== null && atraso\.siguienteCursor === null\)/)
  assert.match(c, /POR_SUBCUENTA_MS = 30_000/)
  assert.match(c, /MAX_PAGINAS_ATRASO = 20/)
})

// Si el corte llega a mitad de una página hay que volver a pedir ESA página: guardar el cursor
// siguiente se saltaría las reuniones que no llegaron a procesarse.
test('el corte a mitad de pagina conserva el cursor de esa pagina y el final lo deja en null', () => {
  const lib = sinComentarios(read(LIB))
  assert.match(lib, /const cursorPagina = cursor/)
  assert.match(lib, /let paginaCompleta = true/)
  assert.match(lib, /paginaCompleta = false/)
  assert.match(lib, /siguienteCursor = paginaCompleta \? nextCursor \|\| null : cursorPagina \|\| null/)
  assert.match(lib, /siguienteCursor = cursor \|\| null/)
  assert.match(lib, /let cursor = opts\.cursor \?\? ''/)
  assert.match(lib, /opts: \{[^}]*cursor\?: string/)
})

test('el deadline se mira antes de cada pagina y antes de cada reunion, y el corte se declara', () => {
  const lib = sinComentarios(read(LIB))
  const deadlineChecks = [...lib.matchAll(/opts\.deadlineMs && Date\.now\(\) >= opts\.deadlineMs/g)]
  assert.ok(deadlineChecks.length >= 2, 'debe comprobar el reloj antes de la pagina y dentro del bucle de reuniones')
  assert.match(lib, /cortado = true[\s\S]*break/)
  assert.match(lib, /cortado/)
})

test('una reunion que falla se cuenta y la pasada sigue; nada de abortar todas', () => {
  const lib = sinComentarios(read(LIB))
  assert.match(lib, /try \{[\s\S]*procesarMeetingFathom[\s\S]*\} catch \(e\) \{[\s\S]*fallidas\+\+/)
  const c = sinComentarios(read(CRON))
  assert.match(c, /failures: r\.fallidas > 0 \? \[/, 'los fallos parciales deben quedar en el historial')
  assert.match(c, /rowsWritten: r\.emparejadas/)
})

test('el cron de Fathom queda declarado en el catalogo de salud como programado', () => {
  const defs = read('lib/ops/sync-health.ts')
  assert.match(
    defs,
    /id: 'fathom-citas'[\s\S]*route: 'cron\/fathom-closers'[\s\S]*requiredKeys: \['FATHOM_API_KEY'\][\s\S]*scheduler: 'vercel'/
  )
  const health = read('lib/integrations/health.ts')
  assert.match(health, /fathom: \['fathom-citas'\]/)
  const vercel = JSON.parse(read('vercel.json'))
  assert.ok(vercel.crons.some((c) => c.path === '/api/_/evergreen/cron/fathom-closers'))
})
