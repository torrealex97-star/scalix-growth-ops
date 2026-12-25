// Cada cron tiene UN planificador. Desde el 28-nov-2026 es Vercel Cron (vercel.json): GitHub Actions
// dejó de ejecutar nada durante cinco días (bloqueo de cuenta) y con él se pararon todos los crons de
// producción. Los workflows `cron-*.yml` quedan como disparo manual; si uno recuperara su `schedule`
// estando también en vercel.json, el cron correría dos veces al día.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
const vercel = JSON.parse(read('vercel.json'))
const rutaDe = (yml) => yml.match(/\/api\/_\/evergreen\/cron\/([a-z-]+)/)?.[1]

const workflows = readdirSync(join(root, '.github/workflows')).filter((f) => /^cron-.*\.yml$/.test(f))

test('ningún cron se programa a la vez en GitHub Actions y en Vercel', () => {
  for (const wf of workflows) {
    const yml = read(`.github/workflows/${wf}`)
    if (!/^\s+schedule:/m.test(yml)) continue
    const ruta = rutaDe(yml)
    assert.ok(
      !vercel.crons.some((c) => c.path === `/api/_/evergreen/cron/${ruta}`),
      `${wf} tiene horario y ${ruta} también está en vercel.json: correría dos veces`
    )
  }
})

test('los crons de producción tienen planificador fuera de GitHub', () => {
  for (const ruta of [
    'instagram',
    'social-radar',
    'meta',
    'meta-ads',
    'meta-daily',
    'analyze-calls',
    'calendly-ghl',
    'stripe-payments',
    'ai-insights',
    'reminders',
    'monthly',
    'sequra-morosos',
    'fathom-closers',
    'publicaciones',
  ]) {
    assert.ok(
      vercel.crons.some((c) => c.path === `/api/_/evergreen/cron/${ruta}` && !/^\d+ \d+ \d+ \d+ /.test(c.schedule)),
      `${ruta} sin cron recurrente en vercel.json`
    )
  }
})

test('ningún workflow de cron conserva horario: GitHub solo queda para disparo manual', () => {
  for (const wf of workflows) assert.doesNotMatch(read(`.github/workflows/${wf}`), /^\s+schedule:/m, wf)
})

test('Fathom corre dos veces al día con dos entradas diarias (Hobby: una ejecución por entrada)', () => {
  const fathom = vercel.crons.filter(
    (c) => c.path === '/api/_/evergreen/cron/fathom-closers' && / \* \* \*$/.test(c.schedule)
  )
  assert.equal(fathom.length, 2)
  assert.notEqual(fathom[0].schedule.split(' ')[1], fathom[1].schedule.split(' ')[1], 'en horas distintas')
})

test('cada workflow de cron sigue pudiendo dispararse a mano', () => {
  for (const wf of workflows) assert.match(read(`.github/workflows/${wf}`), /workflow_dispatch:/, wf)
})
