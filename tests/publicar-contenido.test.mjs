// Aprobar y publicar: nunca dos veces, nunca un vídeo distinto del aprobado y nunca en la cuenta de otra subcuenta.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { afterEach } from 'node:test'
import { leerAprobacion, redesDe, redLibre, textoDeGuion, ultimaPorRed } from '../lib/content/publicar.ts'
import { avanzarPublicacion, cuentaDeInstagram, publicarLoPendiente } from '../lib/content/publicaciones.ts'
import { TRAMO } from '../lib/youtube/subir.ts'
import { idDeVideoBunny } from '../lib/vsl/bunny.ts'
import { cliente } from './fixtures/supabase-memoria.mjs'

const lee = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const red = globalThis.fetch
afterEach(() => {
  globalThis.fetch = red
})

const VID = '11111111-2222-3333-4444-555555555555'
const VIDEO = `https://cdn.test/${VID}/playlist.m3u8`
const SESION = 'https://www.googleapis.com/upload/sesion'
const env = {
  META_ACCESS_TOKEN: 't',
  IG_USER_ID: '99',
  BUNNY_STREAM_LIBRARY_ID: '1',
  BUNNY_STREAM_API_KEY: 'k',
  BUNNY_STREAM_CDN_HOSTNAME: 'cdn.test',
}
const con = { env: async () => env, youtube: async () => ({ YOUTUBE_ACCESS_TOKEN: 'yt' }) }
const json = (j, status = 200, headers = {}) => new Response(JSON.stringify(j), { status, headers })

function montar(cambios = {}, pieza = {}) {
  const fila = {
    id: 'p1',
    tenant_id: 't1',
    content_item_id: 'c1',
    red: 'instagram',
    estado: 'programada',
    video_url: VIDEO,
    titulo: 'Título',
    texto: 'Texto',
    programada_at: new Date(Date.now() - 1000).toISOString(),
    envio_ref: null,
    intento_at: null,
    reservada_hasta: null,
    fallos: 0,
    ...cambios,
  }
  const db = {
    publicaciones_contenido: [fila],
    content_items: [
      {
        id: 'c1',
        tenant_id: 't1',
        video_url: VIDEO,
        content_type: 'reel',
        status: 'editado',
        our_reel_url: null,
        ...pieza,
      },
    ],
  }
  return { db, fila, sb: cliente(db) }
}

/** Red simulada. `resp` responde a cada acción; lo no previsto hace fallar la prueba. */
function simular(resp, { bytes = 1000 } = {}) {
  const hechas = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const metodo = init.method || 'GET'
    const accion = u.startsWith('https://video.bunnycdn.com')
      ? 'bunny'
      : u.startsWith('https://cdn.test')
        ? metodo === 'HEAD'
          ? 'cabecera'
          : 'tramo'
        : u.includes('/media_publish')
          ? 'publicar'
          : u.includes('/99/media')
            ? metodo === 'POST'
              ? 'contenedor'
              : 'ultimos'
            : u.includes('status_code')
              ? 'estado'
              : u.includes('permalink')
                ? 'enlace'
                : u.includes('uploadType')
                  ? 'sesion'
                  : u.startsWith(SESION)
                    ? 'subir'
                    : u
    hechas.push(accion)
    if (resp[accion]) return resp[accion](init, u)
    if (accion === 'bunny')
      return json({ status: 4, length: 30, hasMP4Fallback: true, availableResolutions: '360p,720p' })
    if (accion === 'cabecera') return new Response(null, { headers: { 'content-length': String(bytes) } })
    if (accion === 'contenedor') return json({ id: 'cont' })
    if (accion === 'estado') return json({ status_code: 'FINISHED' })
    if (accion === 'enlace') return json({ permalink: 'https://www.instagram.com/reel/X/' })
    if (accion === 'sesion') return json({}, 200, { location: SESION })
    if (accion === 'tramo') {
      const [, a, b] = new Headers(init.headers).get('range').match(/(\d+)-(\d+)/)
      return new Response(new Uint8Array(b - a + 1), { status: 206 })
    }
    throw new Error(`llamada no prevista: ${accion}`)
  }
  return hechas
}
const veces = (h, a) => h.filter((x) => x === a).length
const plazo = () => Date.now() + 1000

test('Instagram: publica el MP4 aprobado, guarda el enlace y mueve la pieza', async () => {
  const { db, fila, sb } = montar()
  let mandado
  const h = simular({
    contenedor: (i) => ((mandado = i.body), json({ id: 'cont' })),
    publicar: () => json({ id: 'm1' }),
  })
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(mandado.get('video_url'), `https://cdn.test/${VID}/play_720p.mp4`)
  assert.equal(mandado.get('caption'), 'Texto')
  assert.deepEqual([fila.estado, fila.externo_id, fila.reservada_hasta], ['publicada', 'm1', null])
  assert.equal(fila.enlace, 'https://www.instagram.com/reel/X/')
  assert.deepEqual([db.content_items[0].status, db.content_items[0].our_reel_url], ['publicado', fila.enlace])
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(veces(h, 'publicar'), 1)
})

test('dos pasadas a la vez publican una sola vez', async () => {
  const { sb } = montar()
  const h = simular({ publicar: () => json({ id: 'm1' }) })
  await Promise.all([1, 2, 3].map(() => avanzarPublicacion(sb, 'p1', plazo(), con)))
  assert.equal(veces(h, 'publicar'), 1)
})

test('si Instagram se corta al publicar, se pregunta y nunca se repite', async () => {
  for (const [estado, final] of [
    ['PUBLISHED', 'publicada'],
    ['FINISHED', 'dudosa'],
  ]) {
    const { fila, sb } = montar()
    let contesta = 'FINISHED'
    const h = simular({
      publicar: () => {
        throw new Error('corte')
      },
      estado: () => json({ status_code: contesta }),
      ultimos: () =>
        json({ data: [{ id: 'm9', permalink: 'https://i/9', timestamp: new Date().toISOString(), caption: 'Texto' }] }),
    })
    await avanzarPublicacion(sb, 'p1', plazo(), con)
    assert.equal(fila.estado, 'enviando')
    fila.reservada_hasta = new Date(0).toISOString()
    contesta = estado
    await avanzarPublicacion(sb, 'p1', plazo(), con)
    assert.equal(fila.estado, final)
    if (final === 'publicada') assert.equal(fila.externo_id, 'm9')
    assert.equal(veces(h, 'publicar'), 1)
  }
})

test('pedida la publicación, un error al preguntar no la da por fallida', async () => {
  const { fila, sb } = montar({ estado: 'enviando', envio_ref: 'cont', intento_at: new Date().toISOString() })
  simular({ estado: () => json({ error: { code: 190 } }, 400) })
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(fila.estado, 'dudosa')
})

test('un no claro de Instagram la deja fallida, con el motivo y sin mover la pieza', async () => {
  const { db, fila, sb } = montar()
  simular({ contenedor: () => json({ error: { code: 10, message: 'x' } }, 400) })
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(fila.estado, 'fallida')
  assert.match(fila.aviso, /permiso/)
  assert.equal(db.content_items[0].status, 'editado')
})

test('si el vídeo cambia después de aprobarlo, no sale nada', async () => {
  const { fila, sb } = montar({}, { video_url: 'https://cdn.test/otro/playlist.m3u8' })
  const h = simular({})
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(fila.estado, 'cancelada')
  assert.deepEqual(h, [])
})

test('ni antes de su hora, ni cancelada, ni de más de un día', async () => {
  const h = simular({})
  for (const c of [{ programada_at: new Date(Date.now() + 60_000).toISOString() }, { estado: 'cancelada' }]) {
    const { fila, sb } = montar(c)
    const antes = fila.estado
    await avanzarPublicacion(sb, 'p1', plazo(), con)
    assert.equal(fila.estado, antes)
  }
  const { fila, sb } = montar({ programada_at: new Date(Date.now() - 25 * 3_600_000).toISOString() })
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.equal(fila.estado, 'fallida')
  assert.deepEqual(h, [])
})

test('mientras Bunny procesa se espera; sin MP4 se dice cómo arreglarlo', async () => {
  let m = montar()
  simular({ bunny: () => json({ status: 3 }) })
  await avanzarPublicacion(m.sb, 'p1', plazo(), con)
  assert.equal(m.fila.estado, 'enviando')
  assert.match(m.fila.aviso, /procesando/)
  m = montar()
  simular({ bunny: () => json({ status: 4, hasMP4Fallback: false, hasOriginal: false, availableResolutions: '720p' }) })
  await avanzarPublicacion(m.sb, 'p1', plazo(), con)
  assert.equal(m.fila.estado, 'fallida')
  assert.match(m.fila.aviso, /MP4 Fallback/)
})

test('YouTube: sube por tramos, sigue donde iba y no repite un vídeo ya completado', async () => {
  const bytes = TRAMO + 500
  const { db, fila, sb } = montar({ red: 'youtube' })
  const rangos = []
  simular(
    {
      subir: (i) => {
        const r = new Headers(i.headers).get('content-range')
        rangos.push(r)
        return r.startsWith('bytes 0-')
          ? new Response(null, { status: 308, headers: { range: `bytes=0-${TRAMO - 1}` } })
          : json({ id: 'yt1' })
      },
    },
    { bytes }
  )
  await avanzarPublicacion(sb, 'p1', plazo(), con)
  assert.deepEqual(rangos, [`bytes 0-${TRAMO - 1}/${bytes}`, `bytes ${TRAMO}-${bytes - 1}/${bytes}`])
  assert.deepEqual([fila.estado, fila.externo_id, fila.enlace], ['publicada', 'yt1', 'https://youtube.com/shorts/yt1'])
  assert.equal(db.content_items[0].our_reel_url, fila.enlace)

  const b = montar({ red: 'youtube', estado: 'enviando', envio_ref: SESION, intento_at: new Date().toISOString() })
  const h = simular({ subir: (i) => (assert.match(i.headers['Content-Range'], /^bytes \*\//), json({ id: 'yt2' })) })
  await avanzarPublicacion(b.sb, 'p1', plazo(), con)
  assert.equal(b.fila.externo_id, 'yt2')
  assert.equal(veces(h, 'sesion') + veces(h, 'tramo'), 0)

  const c = montar({ red: 'youtube', estado: 'enviando', envio_ref: SESION, intento_at: new Date().toISOString() })
  simular({ subir: () => new Response(null, { status: 404 }) })
  await avanzarPublicacion(c.sb, 'p1', plazo(), con)
  assert.equal(c.fila.estado, 'dudosa')
})

test('un fallo pasajero se reintenta un número limitado de veces', async () => {
  const { fila, sb } = montar()
  const h = simular({ contenedor: () => json({ error: { code: 2 } }, 500) })
  for (let i = 0; i < 8; i++) {
    fila.reservada_hasta = fila.reservada_hasta && new Date(0).toISOString()
    await avanzarPublicacion(sb, 'p1', plazo(), con)
  }
  assert.equal(fila.estado, 'fallida')
  assert.equal(veces(h, 'contenedor'), 5)
})

test('el cron solo mira lo que ya toca', async () => {
  const { sb } = montar({ programada_at: new Date(Date.now() + 60_000).toISOString() })
  assert.deepEqual(await publicarLoPendiente(sb, plazo()), { vistas: 0 })
})

test('sin cuenta de Instagram escrita no se publica: nunca se elige una', () => {
  assert.equal(cuentaDeInstagram({ META_ACCESS_TOKEN: 't' }), null)
  assert.equal(cuentaDeInstagram({ META_ACCESS_TOKEN: 't', IG_USER_ID: '9' }).igUserId, '9')
  assert.match(lee('lib/content/publicaciones.ts'), /IG_USER_ID, IG_PAGE_ID \} = propia/)
})

test('lo que se aprueba se comprueba antes: redes, textos, título y fecha', () => {
  const ya = new Date('2026-12-25T10:00:00Z')
  const a = (c, tipo = 'reel') => leerAprobacion({ redes: ['instagram'], texto: 'x', ...c }, tipo, ya)
  assert.deepEqual(a({}), { redes: ['instagram'], texto: 'x', titulo: null, cuando: ya })
  assert.match(a({ redes: [] }).error, /redes/)
  assert.match(a({ redes: ['instagram', 'tiktok'] }).error, /redes/)
  assert.match(a({}, 'video_largo').error, /redes/)
  assert.match(a({ texto: 'x'.repeat(2201) }).error, /2200/)
  assert.match(a({ texto: '#a '.repeat(31) }).error, /30/)
  assert.match(a({ redes: ['youtube'] }).error, /título/)
  assert.match(a({ redes: ['youtube'], titulo: 'a <b>' }).error, /signos/)
  assert.match(a({ cuando: '2026-12-25T09:00:00Z' }).error, /pasado/)
  assert.match(a({ cuando: '2027-06-01T09:00:00Z' }).error, /60/)
  assert.deepEqual(redesDe('carrusel'), [])
})

test('texto del guion, última de cada red y cuándo se puede repetir', () => {
  assert.equal(textoDeGuion('HOOK: a\n\nb\n\nCAPTION: hola\nmundo'), 'hola\nmundo')
  assert.equal(textoDeGuion('sin texto'), '')
  assert.deepEqual(
    ultimaPorRed([
      { red: 'a', n: 1 },
      { red: 'b', n: 2 },
      { red: 'a', n: 3 },
    ]).map((x) => x.n),
    [1, 2]
  )
  for (const e of ['programada', 'enviando', 'publicada', 'dudosa']) assert.equal(redLibre({ estado: e }), false, e)
  for (const e of ['fallida', 'cancelada']) assert.equal(redLibre({ estado: e }), true, e)
})

test('solo vale un vídeo de la CDN propia', () => {
  assert.equal(idDeVideoBunny(VIDEO, 'cdn.test'), VID)
  for (const u of [null, `http://cdn.test/${VID}/x`, `https://otra.test/${VID}/x`, 'https://cdn.test/../x'])
    assert.equal(idDeVideoBunny(u, 'cdn.test'), null)
})

test('la ruta impide aprobar al editor y no deja salir la sesión de subida', () => {
  const ruta = lee('app/api/[tenant]/evergreen/contenido/publicaciones/route.ts')
  assert.match(ruta, /accion !== 'seguir' && !ROLES_APRUEBAN\.includes\(auth\.role\)/)
  assert.doesNotMatch(ruta, /envio_ref/)
  assert.doesNotMatch(lee('lib/content/publicar.ts').match(/ROLES_APRUEBAN = (.*)/)[1], /editor/)
})

test('la base impide dos envíos de la misma pieza en la misma red y no abre la tabla al navegador', () => {
  const sql = lee('supabase/migrations/20261225200000_publicaciones_contenido.sql')
  assert.match(sql, /UNIQUE INDEX[^;]+\(content_item_id, red\) WHERE estado NOT IN \('fallida', 'cancelada'\)/)
  assert.match(sql, /REVOKE ALL ON public\.publicaciones_contenido FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
})
