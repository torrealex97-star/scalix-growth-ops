import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')

// El cron de Meta tiene UNA cadencia prevista: diaria por Vercel Cron (vercel.json). Hasta el
// 28-nov-2026 la disparaba GitHub Actions (cron-meta.yml, que hoy queda solo para disparo manual). Hubo un activador a demanda (botón «Auto 30 min» en Campañas) que programaba en
// Supabase pg_cron `meta-sync-30min-<tenant>` con `*/30 * * * *` vía pg_net; duplicaba las
// ejecuciones previstas y era invisible en el catálogo de crons. Esta prueba impide volver a
// introducir una cadencia sub-diaria de Meta en código o workflows.

test('el workflow de Actions de Meta queda solo como disparo manual (sin horario propio)', () => {
  const yml = read('.github/workflows/cron-meta.yml')
  assert.doesNotMatch(yml, /^\s+schedule:/m, 'con schedule activo Meta correría dos veces al día')
  assert.match(yml, /workflow_dispatch:/)
  assert.doesNotMatch(yml, /\*\/\d+ \*/)
})

test('vercel.json programa /cron/meta UNA vez al día y sin cadencia sub-diaria', () => {
  const vercel = JSON.parse(read('vercel.json'))
  const diarios = vercel.crons.filter((c) => c.path === '/api/_/evergreen/cron/meta' && / \* \* \*$/.test(c.schedule))
  assert.equal(diarios.length, 1, 'una sola cadencia diaria prevista')
  for (const c of vercel.crons.filter((x) => /cron\/(meta|instagram)/.test(x.path)))
    assert.match(c.schedule, /^\d+ \d+ \* \* \*$/, c.path)
})

test('setup-meta-cron ya no programa nada: solo desprograma el job residual', () => {
  const ruta = read('app/api/[tenant]/evergreen/admin/setup-meta-cron/route.ts')
  assert.doesNotMatch(ruta, /cron\.schedule/)
  assert.doesNotMatch(ruta, /\*\/30/)
  assert.match(ruta, /cron\.unschedule/)
  // El POST quedó retirado: responder 405 con la explicación de dónde vive el schedule previsto.
  assert.match(ruta, /export async function POST\(\)/)
  assert.match(ruta, /status: 405/)
})

test('la UI de Campañas ya no activa el cron de 30 minutos', () => {
  const pagina = read('app/[tenant]/marketing/adquisicion/campanas/page.tsx')
  assert.doesNotMatch(pagina, /setup-meta-cron/)
  assert.doesNotMatch(pagina, /Auto 30 min/)
})

test('ninguna ruta de la app programa jobs en pg_cron: el planificador es Vercel', () => {
  // El 11-dic se desprogramó el pg_cron de Meta que duplicaba el cron diario (2.160 pasadas en 45
  // días). La ruta `admin/setup-instagram-cron` seguía creando uno cada 6 h: un solo clic de admin
  // volvía a encender el gasto invisible. Solo se permite `cron.unschedule` (limpieza).
  const ficheros = readdirSync(join(root, 'app'), { recursive: true }).filter(
    (f) => typeof f === 'string' && (f.endsWith('.ts') || f.endsWith('.tsx'))
  )
  for (const f of ficheros) {
    assert.doesNotMatch(read(join('app', f)), /cron\.schedule\s*\(/, `${f} programa un job en pg_cron`)
  }
})
