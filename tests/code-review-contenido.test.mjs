// Regresiones del code review del PR de contenido en vídeo (28-nov): un test por hallazgo.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { rankRadarPosts } from '../lib/social/intelligence.ts'
import { validarMedicionVisual } from '../lib/social/reel-style.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

test('radar: un outlier real nunca queda por debajo de un post sin base por tener más views/hora', () => {
  const now = new Date('2026-10-12T12:00:00Z')
  const post = (id, username, views, publicado) => ({
    id,
    username,
    views_count: views,
    likes_count: 100,
    published_at: publicado,
  })
  const ranked = rankRadarPosts(
    [
      post('base1', 'grande', 500, '2026-10-12T00:00:00Z'),
      post('base2', 'grande', 500, '2026-10-12T00:00:00Z'),
      post('base3', 'grande', 500, '2026-10-12T00:00:00Z'),
      post('outlier', 'grande', 3000, '2026-10-12T02:00:00Z'), // 6× su mediana, 300 views/h
      post('suelto', 'nuevo', 2700, '2026-10-12T09:00:00Z'), // sin base, 900 views/h
    ],
    now
  )
  assert.equal(ranked[0].id, 'outlier')
  assert.ok(ranked.findIndex((p) => p.id === 'suelto') > ranked.findIndex((p) => p.id === 'base1'))
})

test('la medición visual se guarda con los cortes en orden aunque el navegador los mande desordenados', () => {
  const m = validarMedicionVisual({
    version: 1,
    fps: 8,
    duracion: 10,
    transiciones: [5, 1, 3].map((t) => ({ t, tipo: 'corte seco' })),
    grado: null,
  })
  assert.deepEqual(m.cortes, [1, 3, 5])
})

test('medir audio y píxeles a la vez no pierde ninguna de las dos mediciones', () => {
  const vista = sinComentarios(read('components/social/ReelAnalysisView.tsx'))
  assert.match(vista, /actualizar\(\(previo\) => \(\{ \.\.\.previo, estilo_visual: medicion \}\)\)/)
  assert.match(vista, /estilo_visual: json\.analysis\?\.estilo_visual \?\? previo\.estilo_visual/)
  const ruta = sinComentarios(read('app/api/[tenant]/evergreen/instagram/transcribe/route.ts'))
  // Se relee estilo_visual justo antes de escribir, no se reutiliza la copia del principio.
  assert.match(ruta, /const \{ data: fresco \}[\s\S]*?select\('ai_analysis'\)[\s\S]*?estilo_visual \?\? visual/)
})

test('cerrar el análisis cancela de verdad la medición en el navegador', () => {
  const medir = sinComentarios(read('lib/social/medir-video.ts'))
  assert.match(medir, /if \(signal\.aborted\) return ko\(/)
  assert.match(medir, /await presentado\s+if \(signal\.aborted\) throw/)
})

test('reintentar tras un fallo de la IA vuelve a medir el audio si el vídeo está en nuestro almacenamiento', () => {
  const ruta = sinComentarios(read('app/api/[tenant]/evergreen/instagram/transcribe/route.ts'))
  assert.match(ruta, /const remedirTrasFallo = !previo && !!existingTranscript && enAlmacen/)
  assert.match(ruta, /\(remedir \|\| remedirTrasFallo\) && !medicion \? '' : existingTranscript/)
})

test('egress: la cola de Shorts y el cron solo leen hook y tema del análisis, no las palabras medidas', () => {
  for (const p of ['components/video/ShortsYoutubeWorkspace.tsx', 'lib/youtube/backfill.ts']) {
    const src = sinComentarios(read(p))
    assert.match(src, /ai_analysis->>hook/, p)
    assert.doesNotMatch(src, /select\([^)]*[ ,']ai_analysis['),]/, `${p} vuelve a leer el JSONB entero`)
  }
})

test('las pantallas de vídeo cancelan sus lecturas al desmontar', () => {
  for (const p of ['components/video/ShortFormWorkspace.tsx', 'components/video/ShortsYoutubeWorkspace.tsx']) {
    const src = read(p)
    assert.match(src, /\.abortSignal\(signal\)/, p)
    assert.match(src, /return \(\) => ac\.abort\(\)/, p)
  }
})

test('Long form: un 401/403/500 no se confunde con «canal sin conectar», ni un token revocado tampoco', () => {
  const ui = read('components/video/LongFormWorkspace.tsx')
  assert.match(ui, /typeof json\.conectado !== 'boolean'/)
  const ruta = read('app/api/[tenant]/evergreen/youtube/videos/route.ts')
  assert.match(ruta, /from\('google_oauth_connections'\)[\s\S]*?\.eq\('provider', 'youtube'\)/)
  assert.match(ruta, /caducó o se retiró/)
})

test('«Enviar a estilo de guiones» se desactiva y lo explica para quien el servidor no deja escribir', () => {
  const barra = read('components/social/MiEstiloBar.tsx')
  assert.match(barra, /const PUEDEN_ENVIAR = \['admin', 'director'\]/)
  assert.match(barra, /disabled=\{enviando \|\| !puedeEnviar\}/)
  // Misma lista que exige la ruta: si una cambia, este test obliga a cambiar la otra.
  assert.match(
    read('app/api/[tenant]/evergreen/settings/ig-style/route.ts'),
    /\['admin', 'director'\]\.includes\(role\)/
  )
})
