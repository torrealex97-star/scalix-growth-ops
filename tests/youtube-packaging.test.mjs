import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  ajustarTitulo,
  ctaInstagram,
  hashtagsDe,
  limpiarCaption,
  lintTitulo,
  paqueteShort,
} from '../lib/youtube/packaging.ts'

const CAPTION = `🔥 Cómo conseguí 47 clientes para mi agencia en 30 días sin anuncios 🚀
Te enseño el sistema exacto que usamos con IA.
Comenta "CLASE" y te mando la clase gratis 👇
Sígueme para más
#agenciadeia #automatizacion #ia #negocios @alguien`

test('lint de título: cortes 40/60/100, cifra, vaguedad y gritos (port de title.py)', () => {
  const bueno = lintTitulo('Cómo conseguí 47 clientes con IA en 30 días')
  assert.ok(bueno.nota >= 90, String(bueno.nota))
  assert.ok(bueno.fallos.some((f) => f.tipo === 'móvil'))
  const malo = lintTitulo('El MEJOR SISTEMA INCREÍBLE de la historia para tu agencia de marketing digital moderna')
  assert.ok(malo.fallos.some((f) => f.tipo === 'gritos'))
  assert.ok(malo.fallos.some((f) => f.tipo === 'vago'))
  assert.ok(malo.fallos.some((f) => f.tipo === 'sin-número'))
  assert.ok(malo.fallos.some((f) => f.tipo === 'longitud'))
  assert.ok(malo.nota < bueno.nota)
  const mini = lintTitulo('47 clientes en 30 días', 'CLIENTES SIN ADS')
  assert.ok(mini.fallos.some((f) => f.tipo === 'repetido'))
})

test('el caption se limpia de lo que solo funciona en Instagram', () => {
  const l = limpiarCaption(CAPTION)
  assert.deepEqual(l, [
    'Cómo conseguí 47 clientes para mi agencia en 30 días sin anuncios',
    'Te enseño el sistema exacto que usamos con IA.',
  ])
  assert.equal(ctaInstagram(CAPTION), 'CLASE')
  assert.deepEqual(hashtagsDe(CAPTION), ['#agenciadeia', '#automatizacion', '#ia'])
})

test('el título se ajusta a 60 caracteres por palabra, sin dejar colgajos', () => {
  const t = ajustarTitulo('Cómo conseguí 47 clientes para mi agencia en 30 días sin anuncios ni llamadas en frío')
  assert.ok([...t].length <= 60, t)
  assert.ok(!/\s$|,$/.test(t))
  assert.equal(ajustarTitulo('Corto y claro.'), 'Corto y claro')
})

test('paquete del Short: gana la candidata con mejor nota y el CTA de ManyChat se traduce', () => {
  const p = paqueteShort({
    caption: CAPTION,
    permalink: 'https://www.instagram.com/reel/abc/',
    analysis: { hook: 'Esto lo cambia todo para tu negocio', tema: 'Captación de clientes con IA' },
  })
  assert.match(p.titulo, /47 clientes/)
  assert.ok([...p.titulo].length <= 60)
  assert.ok(!/🔥|#|comenta/i.test(p.titulo))
  assert.equal(p.candidatos.length >= 3, true)
  const [l1] = p.descripcion.split('\n')
  assert.match(l1, /^Cómo conseguí 47 clientes/)
  assert.match(p.descripcion, /comenta "CLASE" en el reel original → https:\/\/www\.instagram\.com\/reel\/abc\//)
  assert.equal((p.descripcion.match(/#\S+/g) || []).length, 3)
  assert.ok(/#shorts$/.test(p.descripcion))
  assert.ok(!/Sígueme/.test(p.descripcion))
})

test('sin caption ni análisis no se inventa nada', () => {
  const p = paqueteShort({ caption: null, permalink: null })
  assert.equal(p.titulo, 'Nuevo Short')
  assert.equal(p.descripcion, 'Nuevo Short\n\n#shorts')
})

test('el espejo del cron usa el paquete y el cliente no duplica #Shorts', () => {
  const backfill = readFileSync(new URL('../lib/youtube/backfill.ts', import.meta.url), 'utf8')
  assert.match(backfill, /paqueteShort\(/)
  assert.doesNotMatch(backfill, /caption\.split\('\\n'\)\[0\]/)
  const client = readFileSync(new URL('../lib/youtube/client.ts', import.meta.url), 'utf8')
  assert.match(client, /\/#shorts\/i\.test\(description\)/)
})

test('el tema de la IA solo es título si no hay hook ni caption utilizables', () => {
  const p = paqueteShort({
    caption: 'El error que hace que tus leads no contesten nunca',
    permalink: null,
    analysis: { tema: 'Responder leads con IA' },
  })
  assert.equal(p.titulo, 'El error que hace que tus leads no contesten nunca')
  assert.ok(
    p.candidatos.some((c) => c.origen === 'tema'),
    'el tema sigue listado como candidato'
  )
  assert.equal(
    paqueteShort({ caption: '#solohashtags', permalink: null, analysis: { tema: 'Responder leads con IA' } }).titulo,
    'Responder leads con IA'
  )
})

test('a igualdad de nota de título, gana la candidata que mejor engancha (hookscore)', () => {
  const p = paqueteShort({
    caption: 'El error que hace que tus leads no contesten nunca',
    permalink: null,
    analysis: { hook: 'Hola chicos, hoy un vídeo increíble' },
  })
  const notas = p.candidatos.map((c) => c.lint.nota)
  assert.equal(notas[0], notas[1], 'el caso de prueba es un empate real en el linter')
  assert.equal(p.titulo, 'El error que hace que tus leads no contesten nunca')
})
