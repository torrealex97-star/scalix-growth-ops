import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── W10 + CB-5: EL PRESUPUESTO DE UN CRON ES GLOBAL Y SE REPARTE POR TURNOS ───────────────────
//
// `maxDuration = 60` es el techo de la invocación completa. Un bucle `for (const tn of tenants)`
// con un deadline por subcuenta suma `n × presupuesto`: con dos subcuentas el peor caso ya son 80 s
// y Vercel mata la función sin respuesta ni corte declarado. `lib/perf/presupuesto-cron.ts` reparte
// un único stopAt (fair-share anclado) y el corte se declara como «omitida» para que la pasada
// siguiente continúe (upsert idempotente).
//
// Y repartido a partes iguales entre TODAS las subcuentas activas, al crecer el número a cada una
// le tocaban segundos de menos para hacer nada: Instagram estuvo del 19 al 26-dic-2026 sin
// actualizar publicaciones por eso. Ahora el turno se reparte solo entre quienes usan la
// integración, con un mínimo útil y por turnos (`repartirTurno`, `cuantasCaben`, `porAntiguedad`).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const cron = (nombre) => `app/api/[tenant]/evergreen/cron/${nombre}/route.ts`

const RUTAS_CON_TURNO = [
  'ai-insights',
  'conversaciones-analisis',
  'conversaciones-automatizaciones',
  'ghl-mensajes',
  'meta',
  'meta-ads',
  'meta-daily',
  'monthly',
  'recobros-api',
  'recobros-email',
  'reminders',
  'sequra-morosos',
  'stripe-customers',
  'stripe-payments',
  'youtube-backfill',
]

test('toda ruta cron que recorre subcuentas reparte el turno con mínimo útil', () => {
  for (const nombre of RUTAS_CON_TURNO) {
    const src = leer(cron(nombre))
    assert.match(
      src,
      /import \{[^}]*repartirTurno[^}]*\} from '@\/lib\/perf\/presupuesto-cron'/,
      `${nombre}: falta el helper canónico`
    )
    assert.match(src, /repartirTurno\(/, `${nombre}: no reparte el turno`)
    assert.match(src, /const MINIMO_MS = [\d_]+/, `${nombre}: falta el mínimo útil por subcuenta`)
    assert.match(src, /omitida: true/, `${nombre}: una subcuenta sin turno debe declararse omitida, no fallar`)
  }
})

test('ningún cron reparte el tiempo entre TODAS las subcuentas (`tenants.length`)', () => {
  for (const nombre of RUTAS_CON_TURNO) {
    const src = leer(cron(nombre))
    assert.doesNotMatch(
      src,
      /crearPresupuestoCron\([^)]*\(tenants \|\| \[\]\)\.length/,
      `${nombre}: repartir entre todas deja sin tiempo útil a cada una`
    )
    assert.doesNotMatch(
      src,
      /crearPresupuestoCron\([^)]*targets\.length|crearPresupuestoCron\([^)]*lista\.length/,
      `${nombre}: repartir entre todas deja sin tiempo útil a cada una`
    )
  }
})

test('los crons de integraciones eligen solo las subcuentas que usan la integración', () => {
  // Con onfiguración ausente no se gasta turno: la subcuenta se declara omitida sin ejecutarse.
  for (const nombre of ['meta', 'meta-daily', 'meta-ads', 'stripe-customers', 'stripe-payments', 'sequra-morosos']) {
    const src = leer(cron(nombre))
    assert.match(src, /clavesQueFaltan\(CLAVES,/, `${nombre}: debe filtrar por credenciales`)
    assert.match(src, /no está configurado en esta subcuenta/, `${nombre}: la omisión se declara`)
  }
  assert.match(leer(cron('sequra-morosos')), /omitida: e instanceof SyncBusyError \|\| e instanceof SyncOmitidaError/)
  assert.match(leer(cron('ghl-mensajes')), /Faltan las cuentas de Instagram\/TikTok en Integraciones/)
  assert.match(leer(cron('recobros-api')), /apiActiva\(tn\.cfg\)/)
  assert.match(leer(cron('youtube-backfill')), /getInstagramConfig\(/)
  assert.match(leer(cron('conversaciones-automatizaciones')), /GHL no está configurado en esta subcuenta/)
})

test('instagram reparte solo entre quienes lo usan y nunca por debajo del mínimo útil', () => {
  const src = leer(cron('instagram'))
  assert.match(src, /cuantasCaben\(PRESUPUESTO_MS, MINIMO_MS, conInstagram\.length\)/)
  assert.match(src, /crearPresupuestoCron\(PRESUPUESTO_MS, Date\.now\(\), caben\)/)
  assert.doesNotMatch(src, /\(tenants \|\| \[\]\)\.length/, 'el número de subcuentas no recorta el tiempo')
  assert.match(
    src,
    /r\.mediaPendientes > 0 && r\.mediaSynced === 0/,
    'cero publicaciones por falta de tiempo no es «ok»'
  )
})

test('las dos excepciones declaran su propio techo y no un deadline por subcuenta', () => {
  // Calendly/GHL: presupuesto propio por proveedor con stopAt global (no usa el helper).
  const calendly = leer(cron('calendly-ghl'))
  assert.match(calendly, /REQUEST_WORK_BUDGET_MS = 48_000/)
  assert.ok(calendly.includes('providerDeadline(stopAt'), 'el deadline se calcula contra el stopAt global')

  // Radar: no recorre el trabajo de todas; limita los jobs que lanza por pasada.
  const radar = leer(cron('social-radar'))
  assert.match(radar, /RADAR_AUTO_MAX_JOBS_PER_RUN/)
  assert.ok(radar.includes('prepared.length >= RADAR_AUTO_MAX_JOBS_PER_RUN'), 'el tope corta antes de lanzar')
})
