// Regresión del vigilante de producción (11-dic-2026). El 402 `DEPLOYMENT_DISABLED` de Vercel dejó
// producción caída ~12 h sin aviso: la sonda tiene que tratar ese caso como caída, reintentar un
// fallo puntual y correr fuera de Vercel Cron para no gastar la CPU de Fluid.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { comprobar, evaluarRespuesta } from '../scripts/watchdog-produccion.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
const workflow = read('.github/workflows/watchdog-produccion.yml')

const respuesta = (status, cabeceras = {}) => ({
  status,
  headers: { get: (k) => cabeceras[k.toLowerCase()] ?? null },
})

test('200 es producción viva', () => {
  assert.equal(evaluarRespuesta({ status: 200 }).ok, true)
})

test('402 de Vercel es caída y nombra el bloqueo', () => {
  const v = evaluarRespuesta({ status: 402, vercelError: 'DEPLOYMENT_DISABLED' })
  assert.equal(v.ok, false)
  assert.match(v.motivo, /402/)
  assert.match(v.motivo, /DEPLOYMENT_DISABLED/)
})

test('503 pausado, 500 y redirección también son caída', () => {
  for (const status of [503, 500, 502]) assert.equal(evaluarRespuesta({ status }).ok, false, String(status))
  assert.equal(evaluarRespuesta({ status: 302 }).ok, false)
  assert.equal(evaluarRespuesta({ status: 401 }).ok, false)
})

test('un fallo puntual se reintenta y no abre incidencia', async () => {
  const guiones = [respuesta(500), respuesta(502), respuesta(200)]
  let llamadas = 0
  const r = await comprobar({
    intentos: 3,
    esperaMs: 0,
    fetchImpl: async () => guiones[llamadas++],
  })
  assert.equal(r.ok, true)
  assert.equal(r.intentos, 3)
  assert.equal(llamadas, 3)
})

test('si sigue caída, agota los intentos y devuelve el último motivo', async () => {
  let llamadas = 0
  const r = await comprobar({
    intentos: 3,
    esperaMs: 0,
    fetchImpl: async () => {
      llamadas++
      return respuesta(402, { 'x-vercel-error': 'DEPLOYMENT_DISABLED' })
    },
  })
  assert.equal(r.ok, false)
  assert.equal(r.intentos, 3)
  assert.equal(llamadas, 3)
  assert.equal(r.estado, 402)
  assert.match(r.motivo, /DEPLOYMENT_DISABLED/)
})

test('un fallo de red no lanza: es caída declarada', async () => {
  const r = await comprobar({
    intentos: 1,
    esperaMs: 0,
    fetchImpl: async () => {
      throw new TypeError('fetch failed')
    },
  })
  assert.equal(r.ok, false)
  assert.match(r.motivo, /fallo de red/)
})

test('la sonda hace una sola petición sin cuerpo y sin caché', async () => {
  const vistas = []
  await comprobar({
    url: 'https://app.example.com/',
    intentos: 1,
    esperaMs: 0,
    fetchImpl: async (url, opciones) => {
      vistas.push({ url, opciones })
      return respuesta(200)
    },
  })
  assert.equal(vistas.length, 1)
  assert.equal(vistas[0].opciones.method, 'GET')
  assert.equal(vistas[0].opciones.redirect, 'manual')
  assert.equal(vistas[0].opciones.body, undefined)
  assert.ok(vistas[0].opciones.signal, 'timeout por AbortSignal')
})

test('el workflow corre cada 15 min en GitHub y no en Vercel Cron', () => {
  assert.match(workflow, /cron: '\*\/15 \* \* \* \*'/)
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /issues: write/, 'necesita abrir y cerrar la incidencia')
  assert.doesNotMatch(workflow, /run: (npm|npx)/, 'no instala ni construye nada')
  assert.doesNotMatch(workflow, /evergreen\/cron/, 'no toca un cron de Vercel')
  assert.doesNotMatch(workflow, /cat response\.json/)
})

test('el watchdog no se confunde con los cron del proyecto', () => {
  // `tests/crons-planificador-unico.test.mjs` exige que todo `.github/workflows/cron-*.yml` no tenga
  // schedule. Este vigilante necesita schedule, así que no puede llamarse `cron-*`.
  assert.doesNotMatch('watchdog-produccion.yml', /^cron-/)
})
