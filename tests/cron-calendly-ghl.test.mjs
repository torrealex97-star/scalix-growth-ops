// El cron de CITAS (Calendly + GHL): pull diario que repara lo que los webhooks no cubren.
// Nació de un fallo real: la sync solo existía como botón manual, la importación inicial del
// 12-sep jamás tuvo planificador y las agendas nuevas dejaron de entrar en silencio (ni un run
// de estos proveedores en integration_sync_runs). Estos invariantes impiden que vuelva a pasar:
//   · autenticación CRON_SECRET (el pull dispara ingesta con service-role: no es público)
//   · config EXPLÍCITA por subcuenta (el token de Calendly de una no lee la cuenta de otra)
//   · candado de ejecución (recordSyncRun) y registro de la corrida por proveedor
//   · ventana incremental declarada (el pull no puede volver a ser "todo o nada")
//   · el workflow delegado existe, apunta a la ruta real y usa el Bearer CRON_SECRET
//   · SYNC_DEFS y SYNCS_BY_GROUP declaran las dos syncs (nada de sincronizaciones huérfanas)
//   · UNA sola implementación: botón y cron comparten lib/integrations/citas-sync
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')

const sinComentarios = (src) =>
  src
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim()

const ROUTE = 'app/api/[tenant]/evergreen/cron/calendly-ghl/route.ts'
const WORKFLOW = '.github/workflows/cron-calendly-ghl.yml'
const LIB = 'lib/integrations/citas-sync.ts'

test('el cron calendly-ghl existe y se autentica con CRON_SECRET', () => {
  const code = sinComentarios(read(ROUTE))
  assert.match(code, /export async function GET/)
  assert.match(code, /process\.env\.CRON_SECRET/, 'el cron debe exigir CRON_SECRET en el runtime')
  assert.match(code, /auth !== `Bearer \$\{process\.env\.CRON_SECRET\}`/, 'sin Bearer CRON_SECRET exacto no hay puerta')
  assert.match(code, /401/, 'el rechazo debe ser 401')
})

test('el cron recorre subcuentas con su config explícita y registra la corrida de Calendly', () => {
  const code = sinComentarios(read(ROUTE))
  assert.match(code, /from\('tenants'\)\.select\('id, slug'\)\.eq\('status', 'active'\)/)
  assert.match(code, /getTenantConfigWithFallback\(tn\.id/, 'la config de la subcuenta se lee, no se hereda')
  assert.doesNotMatch(code, /ensureConfig\(/, 'prohibido volcar credenciales en process.env')
  assert.match(code, /syncCalendly\(sb, tn\.id, tn\.cfg/, 'la sync de Calendly recibe la config de SU subcuenta')
  // GHL va en modo 'soloEventos': su sync COMPLETA lista todos los contactos antes de tocar
  // eventos (dos pasadas en producción: 504 y run colgado). El modo soloEventos consulta
  // eventos por ventana temporal y crea perezosamente solo el contacto de cada evento nuevo.
  assert.match(code, /modo: 'soloEventos'/, 'GHL en el cron SOLO en modo soloEventos')
  assert.match(code, /job: 'ghl-citas'/, 'la corrida de GHL se registra como sync de primera clase')
  assert.match(code, /recordSyncRun\(/, 'sin registro de corrida, la tabla vacía no tiene causa')
  assert.match(code, /job: 'calendly-citas'/)
})

test('el cron omite sin error las subcuentas sin Calendly ni GHL y usa ventana incremental', () => {
  const code = sinComentarios(read(ROUTE))
  assert.match(code, /omitida: true/, 'sin credenciales no es un fallo: es una omisión declarada')
  assert.match(code, /desdeInicio/, 'la ventana incremental es la diferencia entre pull y re-importación')
})

test('la lib de citas es idempotente y acotada por presupuesto', () => {
  const code = sinComentarios(read(LIB))
  assert.match(code, /deadlineMs/, 'sin presupuesto de tiempo el cron repite el colgado de 60 s')
  assert.match(code, /cortado/, 'el corte debe declararse, no tragarse')
  assert.match(code, /modo\?: 'completo' \| 'soloEventos'/, 'el modo de GHL es parte del contrato de la lib')
  // En soloEventos NO se pagina el listado de contactos (timeout garantizado); se crea perezoso.
  assert.match(code, /lazyContacts/, 'el modo soloEventos salta la fase de contactos')
  assert.match(
    code,
    /enriquecerAtribucionDesdeContactoGhl\(\{\}, ghlContactId, token\)/,
    'el contacto perezoso usa el fetch individual compartido'
  )
  // Idempotencia: upsert lógico por external_id — re-leer nunca duplica.
  assert.match(code, /eq\('external_id', eventId\)/, 'GHL deduplica por external_id')
  assert.match(code, /eq\('external_id', uri\)/, 'Calendly deduplica por external_id')
  // tenant_id estampado en los inserts: la fila nunca existe fuera de la subcuenta.
  const inserts = code.match(/\.insert\(\{[^}]*\}/g) || []
  assert.ok(inserts.length >= 2, 'hay inserts de contactos y citas')
  for (const ins of inserts) assert.match(ins, /tenant_id/, 'todo insert lleva tenant_id explícito')
})

test('el cron comparte un presupuesto global justo entre todos los tenants y proveedores', () => {
  const code = sinComentarios(read(ROUTE))
  assert.match(code, /const stopAt = Date\.now\(\) \+ REQUEST_WORK_BUDGET_MS/)
  assert.match(code, /REQUEST_WORK_BUDGET_MS = 48_000/, 'deja 12 s frente al maxDuration de 60 s')
  assert.match(code, /providerDeadline\(stopAt, pendingJobs/)
  assert.match(
    code,
    /remainingForWork \/ Math\.max\(1, pendingJobs\)/,
    'cada job recibe una parte justa del tiempo restante'
  )
  assert.match(code, /Presupuesto global agotado/, 'un corte queda declarado en la respuesta')
  assert.doesNotMatch(
    code,
    /deadlineMs: Date\.now\(\) \+ (20_000|18_000)/,
    'prohibido reiniciar el presupuesto completo por cada subcuenta'
  )
})

test('Vercel ejecuta el cron a diario y el workflow queda solo como disparo manual', () => {
  const vercel = JSON.parse(read('vercel.json'))
  const diarios = vercel.crons.filter(
    (c) => c.path === '/api/_/evergreen/cron/calendly-ghl' && / \* \* \*$/.test(c.schedule)
  )
  assert.equal(diarios.length, 1, 'un único horario diario en vercel.json')
  const yml = read(WORKFLOW)
  assert.match(yml, /name: ["']cron: calendly-ghl["']/, 'el name entrecomillado (gotcha YAML con dos puntos)')
  assert.doesNotMatch(yml, /^\s+schedule:/m, 'con schedule activo correría dos veces al día')
  assert.match(yml, /workflow_dispatch:/, 'debe poder dispararse a mano (primera carga / reintentos)')
  assert.match(yml, /\/api\/_\/evergreen\/cron\/calendly-ghl/, 'la URL debe ser la ruta global del cron')
  assert.match(yml, /secrets\.CRON_SECRET/, 'sin el secret el endpoint responde 401')
  assert.match(yml, /concurrency:\s*\n\s*group: cron-calendly-ghl/, 'grupo de concurrencia propio')
})

test('ningún cron diario de vercel.json comparte hora con otro que use la misma API', () => {
  // Hobby ejecuta cada cron en una ventana de ~59 min: dos crons del mismo proveedor en la misma hora
  // pueden solaparse y comerse el rate limit. Meta (anuncios, campañas, gasto diario, Instagram) y las
  // syncs de citas van en horas distintas.
  const vercel = JSON.parse(read('vercel.json'))
  const hora = (ruta) =>
    vercel.crons
      .filter((c) => c.path.endsWith(`/cron/${ruta}`) && / \* \* \*$/.test(c.schedule))
      .map((c) => c.schedule.split(' ')[1])
  const meta = ['meta-ads', 'meta', 'meta-daily', 'instagram'].flatMap(hora)
  assert.equal(new Set(meta).size, meta.length, `crons de Meta en la misma hora: ${meta.join(', ')}`)
  assert.equal(hora('calendly-ghl').length, 1)
})

test('SYNC_DEFS declara las syncs de citas con su ruta real', () => {
  const m = read('lib/ops/sync-health.ts')
  const bloque = m.slice(m.indexOf("id: 'calendly-citas'"))
  assert.match(bloque, /route: 'cron\/calendly-ghl'/, 'calendly-citas debe declarar su ruta, no quedar huérfano')
  assert.match(bloque, /table: 'appointments'/)
  assert.match(bloque, /manualReason:/, 'manual-por-delegación también se justifica')
  const ghl = m.slice(m.indexOf("id: 'ghl-citas'"))
  assert.match(ghl, /route: 'cron\/calendly-ghl'/, 'GHL tiene cron en modo soloEventos')
  assert.match(ghl, /scheduler: 'manual'/, 'representada como manual-por-delegación, como calendly-citas')
  assert.match(ghl, /modo soloEventos/, 'el motivo declara el modo del cron')
  assert.match(ghl, /table: 'appointments'/)
})

test('los grupos calendly y ghl del panel incluyen sus syncs', () => {
  const m = read('lib/integrations/health.ts')
  assert.match(m, /calendly: \['calendly-citas'\]/)
  assert.match(m, /ghl: \['ghl-citas'\]/)
})

test('el botón manual y el cron comparten UNA implementación (sin copias que deriven)', () => {
  const ruta = sinComentarios(read('app/api/[tenant]/evergreen/settings/integraciones/history-sync/route.ts'))
  assert.match(ruta, /from '@\/lib\/integrations\/citas-sync'/, 'history-sync consume la lib compartida')
  assert.doesNotMatch(
    ruta,
    /async function syncGhl|async function syncCalendly/,
    'prohibido duplicar las syncs: la deriva entre copias dejó la ingesta muerta'
  )
  // La ruta del cron importa de la misma lib.
  const cron = sinComentarios(read(ROUTE))
  assert.match(cron, /from '@\/lib\/integrations\/citas-sync'/)
})
