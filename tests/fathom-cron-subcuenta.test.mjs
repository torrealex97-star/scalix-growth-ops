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

// El presupuesto global se reparte entre conexiones y subcuentas a partes iguales en el momento de
// empezar cada trabajo: una conexión lenta no se come el turno de la subcuenta y una que termina
// pronto deja más margen a la siguiente.
test('el presupuesto se reparte entre conexiones y subcuentas y se respeta el tope de cada tipo', () => {
  const c = sinComentarios(read(CRON))
  assert.match(c, /maxDuration = 60/)
  assert.match(c, /PRESUPUESTO_MS = 45_000/, 'el presupuesto debe dejar margen real bajo los 60 s')
  assert.match(c, /MIN_TRABAJO_MS = 3_000/)
  assert.match(c, /TOPE_CONEXION_MS = 12_000/)
  assert.match(c, /TOPE_SUBCUENTA_MS = 40_000/)
  assert.match(c, /function cuotaMs\(stopAt: number, pendientes: number, topeMs: number\)/)
  assert.match(c, /Math\.min\(topeMs, Math\.floor\(restante \/ Math\.max\(1, pendientes\)\)\)/)
  assert.match(c, /let pendientes = conexiones\.length \+ subcuentasConClave\.length/)
  assert.match(c, /cuotaMs\(stopAt, pendientes, TOPE_CONEXION_MS\)/)
  assert.match(c, /cuotaMs\(stopAt, pendientes, TOPE_SUBCUENTA_MS\)/)
  // Cada trabajo descuenta el suyo antes de ejecutarse y el que no tiene cuota mínima se declara.
  assert.ok((c.match(/pendientes--/g) || []).length >= 2)
  assert.ok((c.match(/cuota < MIN_TRABAJO_MS/g) || []).length >= 2)
  assert.match(c, /omitida: true, motivo: 'presupuesto agotado'/)
  assert.match(c, /instanceof SyncBusyError/)
  assert.match(
    c,
    /catch \(e\)[\s\S]*subcuentas\.push/,
    'un error de una subcuenta debe quedar anotado sin cortar el bucle'
  )
  // Si la tabla de conexiones personales no existe, la subcuenta se sigue sincronizando.
  assert.match(c, /if \(conexionesErr && !esTablaInexistente\(conexionesErr\.message\)\)/)
  assert.match(c, /const conexiones = \(conexionesErr \? \[\] : \(conexionesData \?\? \[\]\)\) as ConexionFathom\[\]/)
  // El cron exige CRON_SECRET como el resto.
  assert.match(c, /Bearer \$\{process\.env\.CRON_SECRET\}/)
})

// La paginación y la ingesta por reunión viven en una sola función: el botón (recorrido completo) y
// el cron (recientes + atraso con cursor, con deadline) la llaman igual. Si se duplicara, podrían
// emparejar distinto.
test('boton y cron comparten la misma sincronizacion de subcuenta', () => {
  const lib = sinComentarios(read(LIB))
  assert.match(
    lib,
    /procesarMeetingFathom\(sb, tenantId, meeting, \{[\s\S]*omitirSinCandidatos,[\s\S]*closerId: opts\.closerId,[\s\S]*\}\)/
  )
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
    /!alDiaPrevio[\s\S]*cursorAtraso[\s\S]*Date\.now\(\) < deadlineMs/,
    'el atraso debe respetar el plazo'
  )
  assert.match(c, /const atrasoCompleto =[\s\S]*alDiaPrevio[\s\S]*atraso\.siguienteCursor === null/)
  assert.match(c, /TOPE_SUBCUENTA_MS = 40_000/)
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
  assert.match(c, /failures:[\s\S]*r\.fallidas > 0[\s\S]*\? \[/, 'los fallos parciales deben quedar en el historial')
  assert.match(c, /rowsWritten: r\.emparejadas/)
  assert.match(c, /omitidas: r\.omitidas/, 'las omitidas (internas o personales) deben quedar en el historial')
})

// La conexión personal ya no tiene su propio bucle de Fathom: usa la misma sincronización con
// `omitirSinCandidatos`. Y una reunión omitida (sin cita candidata) no es "en revisión" ni suma al
// contador `meetings_seen`: antes se contaba como si hubiera entrado.
test('la conexion personal delega en la misma sincronizacion y separa omitidas de en revision', () => {
  const p = sinComentarios(read('lib/fathom/conexion-personal.ts'))
  assert.match(p, /sincronizarFathomSubcuenta\(sb, conexion\.tenant_id, clave, \{/)
  assert.match(p, /omitirSinCandidatos: true/)
  assert.doesNotMatch(p, /fetchMeetingsPage\(/, 'la conexión personal no debe paginar por su cuenta')
  assert.doesNotMatch(p, /procesarMeetingFathom\(/, 'la conexión personal no debe ingerir por su cuenta')
  assert.match(p, /enRevision: r\.a_revision_ambiguas \+ r\.a_revision_sin_candidatos/)
  assert.match(p, /omitidas: r\.omitidas \+ r\.ya_importadas \+ r\.ya_en_revision \+ r\.sin_identificador/)
  const lib = sinComentarios(read(LIB))
  assert.match(lib, /if \(resultado\.omitida\) \{[\s\S]*resumen\.omitidas\+\+/)
  const ingesta = sinComentarios(read('lib/fathom/ingesta.ts'))
  assert.match(ingesta, /candidateIds: \[\],[\s\S]*omitida: true/)
})

test('un 429 o un fallo de página no pierde el cursor y el error se registra sin duplicar páginas', () => {
  const lib = sinComentarios(read(LIB))
  assert.match(lib, /pausadoPorLimite: false/)
  assert.match(lib, /resumen\.pausadoPorLimite = code === 'limite_de_uso'/)
  assert.match(lib, /resumen\.error = \{ message, code \}/)
  assert.match(lib, /siguienteCursor = cursorPagina \|\| null/)
  assert.match(lib, /esperaPacer = pacer\.nextAllowedAt - Date\.now\(\)/)
  const meetings = read('lib/fathom/meetings.ts')
  assert.match(meetings, /retryAfterMs/)
  assert.match(meetings, /ratelimit-limit/i)
  assert.match(meetings, /opts\.pacer\.nextAllowedAt = Date\.now\(\) \+ opts\.pacer\.intervaloMs/)
  assert.match(meetings, /status === 429 \? 'limite_de_uso' : 'red'/)
  const cron = sinComentarios(read(CRON))
  assert.match(cron, /const pacer: FathomPacer = \{ nextAllowedAt: 0, intervaloMs: 0 \}/)
  assert.match(cron, /paso: POR_PAGINA_ATRASO|porPagina: POR_PAGINA_ATRASO/)
  assert.match(cron, /errorCode: r\.error\?\.code \?\? undefined/)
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
