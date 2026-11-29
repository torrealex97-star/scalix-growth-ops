import assert from 'node:assert/strict'
import test from 'node:test'
import {
  esLongForm,
  formatoDuracion,
  multiplosCanal,
  parseDuracionISO,
  revisarCapitulos,
  revisarDescripcion,
  revisarVideo,
} from '../lib/youtube/long-form.ts'

const video = (over = {}) => ({
  id: 'v1',
  titulo: 'Cómo montamos un agente de IA que agenda 40 llamadas al mes',
  descripcion:
    'Te enseño paso a paso el agente de IA que responde leads en 2 minutos y agenda llamadas solo.\nPlantilla gratis: https://ejemplo.com/plantilla\n\n0:00 Intro\n1:10 El problema\n4:30 El agente\n9:00 Resultados',
  publicado: '2026-11-01T10:00:00Z',
  duracionSeg: 720,
  views: 1000,
  likes: 50,
  comentarios: 8,
  miniatura: null,
  ...over,
})

test('duración ISO de la API y formato legible', () => {
  assert.equal(parseDuracionISO('PT1H2M3S'), 3723)
  assert.equal(parseDuracionISO('PT59S'), 59)
  assert.equal(parseDuracionISO('P1DT1S'), 86401)
  assert.equal(parseDuracionISO('basura'), 0)
  assert.equal(formatoDuracion(3723), '1:02:03')
  assert.equal(formatoDuracion(75), '1:15')
  assert.equal(esLongForm({ duracionSeg: 180 }), false)
  assert.equal(esLongForm({ duracionSeg: 181 }), true)
})

test('capítulos: válidos solo con 0:00, ≥3 y ≥10 s cada uno (reglas de YouTube, chapters.py)', () => {
  assert.equal(revisarCapitulos(video().descripcion, 720).validos, true)
  const sinCero = revisarCapitulos('1:00 A\n2:00 B\n3:00 C', 600)
  assert.equal(sinCero.validos, false)
  assert.match(sinCero.problemas[0], /0:00/)
  assert.match(revisarCapitulos('0:00 A\n2:00 B', 600).problemas.join(' '), /al menos 3/)
  assert.match(revisarCapitulos('0:00 A\n0:05 B\n2:00 C', 600).problemas.join(' '), /menos de 10 s/)
  assert.match(revisarCapitulos('0:00 A\n2:00 B\n11:00 C', 600).problemas.join(' '), /fuera del vídeo/)
  assert.equal(revisarCapitulos('Sin marcas', 600).capitulos.length, 0)
  assert.equal(revisarCapitulos('00:00 A\n1:02:03 B\n1:30:00 C', 6000).capitulos[1].inicio, 3723)
})

test('descripción: las 2 primeras líneas mandan (yt-seo)', () => {
  const ok = revisarDescripcion(video().descripcion, video().titulo)
  assert.deepEqual(ok.problemas, [])
  const mala = revisarDescripcion(
    'Suscríbete al canal\nhttps://x.com\n\n\n\n\n\nMás cosas https://abajo.com',
    'Agentes de IA'
  )
  assert.ok(mala.problemas.some((p) => /saludo|suscripción/.test(p)))
  assert.ok(mala.problemas.some((p) => /palabra clave/.test(p)))
  assert.ok(revisarDescripcion('', 'x').problemas[0].includes('vacía'))
})

test('múltiplo sobre la mediana del canal solo con 4 vídeos o más (swipe.py)', () => {
  const tres = [video({ id: 'a', views: 100 }), video({ id: 'b', views: 200 }), video({ id: 'c', views: 900 })]
  assert.equal(multiplosCanal(tres).mediana, null)
  const cuatro = [...tres, video({ id: 'd', views: 300 })]
  const r = multiplosCanal(cuatro)
  assert.equal(r.mediana, 250)
  assert.equal(r.multiplo.get('c'), 3.6)
})

test('revisión completa: nota con el título pesando doble y capítulos no exigidos en vídeos cortos', () => {
  const bueno = revisarVideo(video())
  assert.ok(bueno.nota >= 80, String(bueno.nota))
  assert.equal(bueno.comprobaciones.find((c) => c.clave === 'capitulos').estado, 'bien')
  const malo = revisarVideo(
    video({ titulo: 'El MEJOR VÍDEO INCREÍBLE DE LA HISTORIA', descripcion: '', duracionSeg: 900 })
  )
  assert.ok(malo.nota < bueno.nota)
  const corto = revisarVideo(
    video({ descripcion: 'Un vídeo corto que explica bien de qué va el tema del día y para quién.', duracionSeg: 150 })
  )
  assert.equal(corto.comprobaciones.find((c) => c.clave === 'capitulos').estado, 'bien')
})

test('«Arregla esto primero» no enseña el corte en móvil si el título tiene fallos más graves', () => {
  const r = revisarVideo(video({ titulo: 'El MEJOR SISTEMA INCREÍBLE para tu agencia' }))
  const titulo = r.comprobaciones.find((c) => c.clave === 'titulo')
  assert.doesNotMatch(titulo.detalle[0], /feed móvil/)
  assert.match(titulo.detalle.at(-1), /feed móvil/)
})
