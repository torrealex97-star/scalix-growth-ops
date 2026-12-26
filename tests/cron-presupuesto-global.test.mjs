import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── W10: EL PRESUPUESTO DE UN CRON ES GLOBAL, NO POR SUBCUENTA ───────────────────────────────
//
// `maxDuration = 60` es el techo de la invocación completa. Un bucle `for (const tn of tenants)`
// con un deadline por subcuenta suma `n × presupuesto`: con dos subcuentas el peor caso ya son 80 s
// y Vercel mata la función sin respuesta ni corte declarado. `lib/perf/presupuesto-cron.ts` reparte
// un único stopAt (fair-share anclado) y el corte se declara como «omitida» para que la pasada
// siguiente continúe (upsert idempotente).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const cron = (nombre) => `app/api/[tenant]/evergreen/cron/${nombre}/route.ts`

const RUTAS_CON_BUCLE = [
  'ai-insights',
  'ghl-mensajes',
  'meta',
  'meta-ads',
  'meta-daily',
  'sequra-morosos',
  'stripe-customers',
  'stripe-payments',
  'youtube-backfill',
]

test('toda ruta cron que recorre subcuentas reparte un presupuesto global anclado', () => {
  for (const nombre of RUTAS_CON_BUCLE) {
    const src = leer(cron(nombre))
    assert.match(src, /import \{ crearPresupuestoCron, cuotaAgotada \}/, `${nombre}: falta el helper canónico`)
    assert.match(
      src,
      /crearPresupuestoCron\(45_000, Date\.now\(\), \(tenants \|\| \[\]\)\.length\)/,
      `${nombre}: presupuesto no anclado a la lista de subcuentas`
    )
    assert.match(src, /cuotaAgotada\(cuota\.deadlineMs, Date\.now\(\)\)/, `${nombre}: el corte no se declara`)
    assert.match(src, /omitida: true/, `${nombre}: una subcuenta sin cuota debe declararse omitida, no fallar`)
  }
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
