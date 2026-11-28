import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { resumenEstilo } from '../lib/social/reel-style.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')

const PAGINAS = {
  '/videos-cortos': 'app/[tenant]/videos-cortos/page.tsx',
  '/videos-cortos/estilo': 'app/[tenant]/videos-cortos/estilo/page.tsx',
  '/videos-cortos/youtube': 'app/[tenant]/videos-cortos/youtube/page.tsx',
  '/videos-cortos/hooks': 'app/[tenant]/videos-cortos/hooks/page.tsx',
  '/long-form': 'app/[tenant]/long-form/page.tsx',
  '/long-form/titulos': 'app/[tenant]/long-form/titulos/page.tsx',
  '/long-form/hooks': 'app/[tenant]/long-form/hooks/page.tsx',
}

test('Vídeos cortos y Long form siguen el patrón de Instagram: layout con pestañas y página real por pestaña', () => {
  for (const [ruta, fichero] of Object.entries(PAGINAS)) {
    assert.ok(existsSync(join(root, fichero)), `falta ${fichero}`)
    const layout = read(`app/[tenant]/${ruta.split('/')[1]}/layout.tsx`)
    assert.match(layout, /LayoutSeccion/)
    assert.match(layout, new RegExp(`href: '${ruta}'`), `${ruta} no tiene pestaña`)
  }
})

test('el menú y los permisos de marketing conocen las dos secciones nuevas', () => {
  const nav = read('lib/nav.ts')
  assert.match(nav, /label: 'Vídeos cortos',\s*href: '\/videos-cortos'/)
  assert.match(nav, /label: 'Long form',\s*href: '\/long-form'/)
  const permisos = read('lib/auth/permissions.ts')
  for (const ruta of Object.keys(PAGINAS)) assert.match(permisos, new RegExp(`href: '${ruta}'`), `${ruta} fuera de ⌘K`)
  assert.equal((permisos.match(/^\s+'\/videos-cortos',$/gm) || []).length, 2, 'departamento + rol marketing')
  assert.equal((permisos.match(/^\s+'\/long-form',$/gm) || []).length, 2, 'departamento + rol marketing')
  // Editor NO se amplía sin una decisión explícita (ver docs/CONTENIDO_ESTILO_REELS_YOUTUBE.md §7).
  assert.match(
    permisos,
    /editor: \['\/instagram', '\/marketing\/contenido', '\/marketing\/adquisicion\/vsl', '\/recursos\/testimonios'\]/
  )
})

test('long form no publica nada: la ruta del canal solo lee y no pide el permiso de publicación', () => {
  const ruta = read('app/api/[tenant]/evergreen/youtube/videos/route.ts')
  assert.match(ruta, /loadYoutubeEnv\(sb, t\.tenantId, 'youtube'\)/)
  assert.doesNotMatch(ruta, /youtube_publish|videos\.insert/)
})

test('resumen de tarjeta: sin análisis no hay nota; con análisis, nota del hook y montaje', () => {
  assert.equal(resumenEstilo(null).analizado, false)
  const r = resumenEstilo({
    hook: 'Si tienes una agencia estás perdiendo 3.000 € al mes',
    estilo_visual: { version: 1, fps: 8, duracion: 10, cortes: [1, 2, 3, 4], transiciones: [], grado: null },
  })
  assert.equal(r.analizado, true)
  assert.equal(typeof r.notaHook, 'number')
  assert.equal(r.hookMedido, false)
  assert.equal(r.montaje, 'muy rápido')
})

test('las secciones de vídeo son tan visuales como Instagram: tarjetas de plataforma y gráficas', () => {
  const cortos = read('components/video/ShortFormWorkspace.tsx')
  assert.match(cortos, /<TarjetaPlataforma/)
  assert.match(cortos, /<GraficaViewsCortos/)
  assert.match(cortos, /<GraficaHookViews/)
  const largos = read('components/video/LongFormWorkspace.tsx')
  assert.match(largos, /<GraficaViewsLargos/)
  assert.match(largos, /<GraficaPackaging/)
  assert.match(read('components/video/ShortsYoutubeWorkspace.tsx'), /<GraficaViewsCortos/)
})

test('las gráficas usan tokens de diseño, nunca colores hex (regla de CLAUDE.md)', () => {
  const graficas = read('components/video/GraficasVideo.tsx')
  assert.doesNotMatch(graficas, /#[0-9a-f]{3,8}\b/i)
  assert.match(graficas, /hsl\(var\(--brand-500\)/)
  // Barras con eje en cero y referencia en vez de doble eje (skill data-visualization-pro).
  assert.doesNotMatch(graficas, /yAxisId/)
  assert.match(graficas, /<ReferenceLine/)
})
