import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { codigoDeEnlace, filasDeVideo, leerRadarOficial, perfilesDelRadar } from '../lib/social/radar-oficial.ts'
import { elegirVentana } from '../lib/social/radar-estado.ts'
import { generateScript } from '../lib/ai/claude.ts'

const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('una publicación se identifica por el código de su enlace, venga por la vía que venga', () => {
  assert.equal(codigoDeEnlace('https://www.instagram.com/reel/AbC_1-x/?igsh=1'), 'AbC_1-x')
  assert.equal(codigoDeEnlace('https://www.instagram.com/p/Zz9/'), 'Zz9')
  assert.equal(codigoDeEnlace(undefined), null)
})

test('solo entran vídeos, y unas vistas que faltan no se guardan como cero ni tocan la transcripción', () => {
  const base = { external_id: '1', like_count: 3, comments_count: 1 }
  const filas = filasDeVideo(
    't',
    'p',
    [
      { ...base, permalink: 'https://www.instagram.com/reel/A/', media_product_type: 'REELS', view_count: 900 },
      { ...base, permalink: 'https://www.instagram.com/reel/B/', media_type: 'VIDEO', view_count: null },
      { ...base, permalink: 'https://www.instagram.com/p/C/', media_type: 'IMAGE', view_count: null },
    ],
    '2026-01-01T00:00:00Z'
  )
  assert.deepEqual(
    filas.map((f) => [f.external_id, f.views_count]),
    [
      ['A', 900],
      ['B', null],
    ]
  )
  for (const clave of ['transcript', 'media_url', 'analysis_json']) assert.ok(!(clave in filas[0]), clave)
})

/** Cliente mínimo: anota lo que se guarda. */
function base({ previos = [], competidores = [] } = {}) {
  const guardado = []
  const sb = {
    from: (tabla) => {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => Promise.resolve({ data: previos, error: null }),
        limit: () => Promise.resolve({ data: competidores, error: null }),
        single: () => Promise.resolve({ data: { id: 'perfil' }, error: null }),
        upsert: (filas) => {
          guardado.push([tabla, filas])
          return Object.assign(Promise.resolve({ error: null }), q)
        },
      }
      return q
    },
  }
  return { sb, guardado }
}

test('junta los perfiles de las dos pantallas, sin repetir y sin la cuenta propia', async () => {
  const { sb } = base({ competidores: [{ username: 'Uno' }, { username: 'propia' }] })
  const env = { APIFY_RADAR_USERNAMES: 'uno, dos', IG_HANDLE: '@propia' }
  assert.deepEqual(await perfilesDelRadar(sb, 't', env), ['uno', 'dos'])
})

test('un perfil que falla no para a los demás, y primero va el leído hace más tiempo', async () => {
  const { sb, guardado } = base({ previos: [{ username: 'nuevo', collected_at: '2026-01-02' }] })
  const original = globalThis.fetch
  const pedidos = []
  globalThis.fetch = async (url) => {
    const u = decodeURIComponent(String(url))
    const usuario = u.match(/username\(([^)]+)\)/)?.[1]
    if (!usuario) return Response.json({ id: '1', username: 'propia' })
    pedidos.push(usuario)
    assert.match(u, /view_count/)
    if (usuario === 'privado') return Response.json({ error: { code: 110, message: 'no' } }, { status: 400 })
    return Response.json({
      business_discovery: {
        username: usuario,
        media: {
          data: [{ id: '9', media_product_type: 'REELS', view_count: 5000, permalink: `https://x/reel/${usuario}/` }],
        },
      },
    })
  }
  try {
    const cfg = { token: 't', version: 'v25.0', igUserId: '1' }
    const r = await leerRadarOficial(sb, 't', cfg, ['nuevo', 'privado', 'viejo'], Date.now() + 60_000)
    assert.deepEqual([...r.leidos].sort(), ['nuevo', 'viejo'])
    assert.deepEqual(
      r.fallidos.map((f) => f.usuario),
      ['privado']
    )
    assert.equal(r.publicaciones, 2)
    assert.equal(r.pendientes, 0)
    assert.equal(pedidos.at(-1), 'nuevo')
    assert.equal(guardado.filter(([t]) => t === 'social_posts').length, 2)
    const sinTiempo = await leerRadarOficial(sb, 't', cfg, ['nuevo'], Date.now())
    assert.equal(sinTiempo.pendientes, 1)
  } finally {
    globalThis.fetch = original
  }
})

test('sin elegir periodo se usa el más corto con señal; elegido, se respeta', () => {
  const ahora = new Date('2026-02-01T00:00:00Z')
  const hace = (dias, outlier_score) => ({
    published_at: new Date(ahora.getTime() - dias * 86_400_000).toISOString(),
    outlier_score,
  })
  const posts = [hace(1, 3), ...Array.from({ length: 5 }, () => hace(5, 4)), hace(1, 1), hace(60, 9)]
  assert.equal(elegirVentana(posts, ahora).horas, 7 * 24)
  assert.equal(elegirVentana(posts, ahora).posts.length, 6)
  assert.equal(elegirVentana(posts, ahora, 48).posts.length, 1)
  assert.equal(elegirVentana([hace(1, 1)], ahora).posts.length, 1, 'si nada destaca, se enseña lo que hay')
  assert.equal(elegirVentana(posts, ahora, 999).horas, 7 * 24, 'un periodo que no existe no vale')
})

test('el cron lee gratis primero y solo paga Apify quien lo tiene activado', () => {
  const cron = leer('app/api/[tenant]/evergreen/cron/social-radar/route.ts')
  assert.ok(cron.indexOf('await leerOficial(') < cron.indexOf('enabledTenants.push(tenant)'))
  assert.match(cron, /else if \(permiteGasto\(tenant\.id\)\)/)
})

test('el guion usa el cierre de la subcuenta y palabras nuevas, no una copia', async () => {
  const original = globalThis.fetch
  let enviado = ''
  globalThis.fetch = async (url, init) => {
    enviado = String(init?.body ?? (await new Request(url, init).text()))
    return Response.json({
      id: 'm',
      type: 'message',
      role: 'assistant',
      model: 'x',
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
      content: [
        { type: 'text', text: '{"title":"t","hook":"h","script":"s","caption":"c","notes":"n","cta_used":"x"}' },
      ],
    })
  }
  try {
    await generateScript(
      { transcript: 'hola' },
      undefined,
      { businessContext: 'Vende clases de piano', forcedCta: 'Comenta PIANO', ctasBlock: '- CTA "INFO"' },
      { ANTHROPIC_API_KEY: 'clave-de-prueba' }
    )
  } finally {
    globalThis.fetch = original
  }
  assert.match(enviado, /Comenta PIANO/)
  assert.match(enviado, /No copies frases del original/)
  assert.doesNotMatch(enviado, /CTA \\"INFO/)
  assert.doesNotMatch(leer('lib/reels/generate.ts'), /'CLASE'/)
})

test('lo escrito en Datos de empresa llega a los guiones', () => {
  const s = leer('lib/app-settings.ts')
  assert.match(s, /'IG_BUSINESS_CONTEXT'/)
  assert.match(s, /b\.fecha\.localeCompare\(a\.fecha\)/)
})
