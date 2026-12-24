import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pasoActual, pasosDePieza, segundosDeGuion } from '../lib/content/pasos.ts'
import { allowedPrefixesFor } from '../lib/auth/permissions.ts'

const base = {
  status: 'idea',
  content_type: 'reel',
  tiene_guion: false,
  tiene_transcripcion: false,
  assigned_to: null,
  our_reel_url: null,
  reference_reel_url: null,
}
const paso = (x, clave) => pasosDePieza({ ...base, ...x }).find((p) => p.clave === clave)

test('siempre hay cinco pasos y uno solo es el de ahora, en cualquier estado', () => {
  for (const status of ['idea', 'guionizado', 'grabado', 'editando', 'editado', 'publicado', 'otro'])
    for (const tiene_guion of [true, false])
      for (const our_reel_url of [null, 'https://x.test/1']) {
        const p = { ...base, status, tiene_guion, our_reel_url }
        const pasos = pasosDePieza(p)
        assert.equal(pasos.length, 5)
        assert.deepEqual(
          pasos.filter((x) => x.estado === 'ahora').map((x) => x.clave),
          [pasoActual(p)]
        )
      }
})

test('el paso de ahora sigue el estado y dice qué falta', () => {
  assert.equal(pasoActual({ ...base, status: 'grabado' }), 'guion')
  assert.equal(pasoActual({ ...base, status: 'grabado', tiene_guion: true }), 'video')
  assert.equal(paso({ status: 'grabado', tiene_guion: true }, 'video').etiqueta, 'Falta editor')
  assert.equal(paso({ status: 'editado', tiene_guion: true }, 'publicar').etiqueta, 'Falta publicar')
  assert.equal(paso({ status: 'publicado', tiene_guion: true }, 'publicar').etiqueta, 'Falta el enlace')
  assert.equal(pasoActual({ ...base, status: 'publicado', our_reel_url: 'https://x.test/1' }), 'resultado')
})

test('un dato que falta no se da por hecho', () => {
  assert.deepEqual([paso({}, 'referencia').estado, paso({}, 'referencia').etiqueta], ['pendiente', 'Sin referencia'])
  assert.equal(paso({ tiene_transcripcion: true }, 'referencia').estado, 'hecho')
  assert.deepEqual(
    [paso({ status: 'editado' }, 'guion').estado, paso({ status: 'editado' }, 'guion').etiqueta],
    ['pendiente', 'Sin guion']
  )
  assert.equal(paso({ content_type: 'carrusel' }, 'video').titulo, 'Producción')
})

test('segundos del guion: sin contar marcas ni el texto de la publicación', () => {
  assert.equal(segundosDeGuion(null), null)
  assert.equal(segundosDeGuion('HOOK: uno dos tres cuatro cinco\n\nCAPTION: ' + 'x '.repeat(100)), 2)
})

test('el editor entra en vídeos cortos y long form, y no borra competidores ni sincroniza', () => {
  const zonas = allowedPrefixesFor('editor')
  for (const z of ['/videos-cortos', '/long-form', '/instagram']) assert.ok(zonas.includes(z), z)
  for (const z of ['/marketing/formularios', '/ventas', '/finanzas']) assert.ok(!zonas.includes(z), z)
  const lee = (r) => readFileSync(`app/api/[tenant]/evergreen/${r}/route.ts`, 'utf8')
  for (const r of ['social/research', 'social/analyze', 'instagram/competitors'])
    assert.match(lee(r), /ALLOWED_ROLES = \[[^\]]*'editor'\]/)
  assert.match(lee('instagram/competitors'), /PUEDEN_BORRAR = \['admin', 'director', 'manager', 'marketing'\]/)
  assert.match(lee('instagram/competitors').split('function DELETE')[1], /PUEDEN_BORRAR\.includes/)
  assert.doesNotMatch(lee('instagram/sync'), /'editor'/)
})
