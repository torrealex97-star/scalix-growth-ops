import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { Q } from './fixtures/supabase-memoria.mjs'
import { copiaDesde, runYoutubeSync } from '../lib/youtube/backfill.ts'
import { fetchConReintento } from '../lib/supabase/servicio.ts'

const T = 't-1'
const env = { YOUTUBE_CLIENT_ID: 'a', YOUTUBE_CLIENT_SECRET: 'b', YOUTUBE_REFRESH_TOKEN: 'c' }
const reel = (id, published_at) => ({
  tenant_id: T,
  external_id: id,
  permalink: `https://www.instagram.com/reel/${id}/`,
  media_product_type: 'REELS',
  media_url: 'https://x.test/v.mp4',
  published_at,
})
const base = (copia) => ({
  integration_settings: copia ? [{ tenant_id: T, key: 'YOUTUBE_COPIAR_REELS', ...copia }] : [],
  // La marca antigua sigue en la base: ya no puede autorizar nada.
  app_settings: [{ tenant_id: T, key: 'youtube_sync_started_at', value: '2026-09-10T00:00:00Z' }],
  ig_media: [reel('viejo', '2026-10-01T10:00:00Z'), reel('nuevo', '2026-12-26T10:00:00Z')],
  youtube_uploads: [],
  publicaciones_contenido: [],
})
const correr = async (db) => {
  // Plazo ya vencido: se comprueba qué se encola, sin subir nada.
  await runYoutubeSync({ from: (t) => new Q(db, t) }, {}, T, env, { deadlineMs: 0 })
  return db.youtube_uploads.map((u) => u.ig_media_external_id)
}

test('conectar YouTube no publica nada: sin activar la copia no se encola ningún reel', async () => {
  assert.deepEqual(await correr(base(null)), [])
  assert.deepEqual(await correr(base({ value: '0', updated_at: '2026-01-01T00:00:00Z' })), [])
})

test('con la copia activada solo salen los reels publicados desde ese momento', async () => {
  assert.deepEqual(await correr(base({ value: '1', updated_at: '2026-12-26T08:00:00Z' })), ['nuevo'])
})

test('si no se puede leer el interruptor, la copia se considera apagada', async () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { message: 'x' } }) }
  assert.equal(await copiaDesde({ from: () => q }, T), null)
})

test('el interruptor está en Integraciones y dice que salta la aprobación', () => {
  const c = readFileSync('lib/integrations-catalog.ts', 'utf8')
  const campo = c.slice(c.indexOf("key: 'YOUTUBE_COPIAR_REELS'"), c.indexOf("id: 'sequra'"))
  assert.match(campo, /type: 'boolean'/)
  assert.match(campo, /Apagado de fábrica/)
  assert.match(campo, /sin pasar por la aprobación/)
})

test('un 401 suelto se repite una vez; cualquier otra respuesta, no', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const con = async (...estados) => {
    const f = mock.method(globalThis, 'fetch', async () => new Response('{}', { status: estados.shift() }))
    const p = fetchConReintento('https://x.test')
    for (let i = 0; i < 10; i++) await Promise.resolve()
    await new Promise((ok) => setImmediate(ok))
    t.mock.timers.tick(2_000)
    const r = await p
    const veces = f.mock.callCount()
    f.mock.restore()
    return [r.status, veces]
  }
  assert.deepEqual(await con(401, 200), [200, 2])
  assert.deepEqual(await con(401, 401), [401, 2])
  assert.deepEqual(await con(500), [500, 1])
  assert.deepEqual(await con(200), [200, 1])
})

test('todas las tareas programadas usan el cliente con reintento', () => {
  const dir = 'app/api/[tenant]/evergreen/cron'
  for (const d of readdirSync(dir)) {
    const src = readFileSync(`${dir}/${d}/route.ts`, 'utf8')
    assert.doesNotMatch(src, /createClient\(\s*process\.env/, `${d} crea su propio cliente`)
  }
})
