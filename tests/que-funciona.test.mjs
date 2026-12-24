import assert from 'node:assert/strict'
import test from 'node:test'
import {
  agendasPorReel,
  aperturaDe,
  enComun,
  primeraFrase,
  vecesLoNormal,
  veAgendasPorReel,
} from '@/lib/social/que-funciona'

const reel = (id, views, hook = null, tema = null) => ({
  id,
  views,
  permalink: `https://www.instagram.com/reel/cod${id}/`,
  external_id: `ext${id}`,
  transcript: null,
  ai_analysis: hook ? { hook, tema } : null,
})

test('la apertura sale de la frase; si no encaja en ninguna, no se etiqueta', () => {
  assert.equal(aperturaDe('¿Sabes por qué no aparecen?'), 'pregunta')
  assert.equal(aperturaDe('Pierdes 3 de cada 10 llamadas'), 'dato')
  assert.equal(aperturaDe('Deja de mandar propuestas en PDF'), 'error')
  assert.equal(aperturaDe('Ayer un cliente me colgó'), 'historia')
  assert.equal(aperturaDe('Vamos a hablar de ventas'), null)
  assert.equal(primeraFrase({ transcript: 'Hola a todos. Luego otra cosa', ai_analysis: null }), 'Hola a todos.')
})

test('sin leer ningún reel no hay patrón, solo cuáles faltan', () => {
  const r = enComun([reel(1, 10), reel(2, 30), reel(3, 0)])
  assert.deepEqual(r.faltan, [2, 1])
  assert.equal(r.leidos, 0)
  assert.equal(r.apertura, null)
  assert.equal(r.tema, null)
})

test('un patrón pide 3 reels, la mitad de los leídos y ningún empate', () => {
  const dato = (i) => reel(i, 100 - i, `Pierdes ${i} llamadas`, i % 2 ? 'No-shows' : 'no-shows')
  assert.equal(enComun([dato(1), dato(2)]).apertura, null)
  const tres = enComun([dato(1), dato(2), dato(3)])
  assert.deepEqual(tres.apertura, { tipo: 'dato', n: 3 })
  assert.deepEqual(tres.tema, { texto: 'No-shows', n: 3 })
  const pregunta = (i) => reel(i, 50 - i, '¿Te suena?')
  assert.equal(enComun([dato(1), dato(2), dato(3), pregunta(4), pregunta(5), pregunta(6)]).apertura, null)
})

test('«lo normal» necesita suficientes reels', () => {
  assert.equal(vecesLoNormal([reel(1, 10), reel(2, 20)]).size, 0)
  assert.equal(vecesLoNormal([reel(1, 10), reel(2, 10), reel(3, 10), reel(4, 40)]).get(4), 4)
})

test('sin identificador de reel las agendas son desconocidas, no cero', () => {
  const rs = [reel(1, 10), reel(2, 10)]
  assert.equal(agendasPorReel(rs, [{ contact_id: 'a', utm_content: 'bio' }], new Set(['a'])), null)
  const m = agendasPorReel(
    rs,
    [
      { contact_id: 'a', utm_content: 'cod1' },
      { contact_id: 'a', utm_content: 'ext1' },
      { contact_id: 'b', utm_content: 'ext1' },
    ],
    new Set(['a'])
  )
  assert.equal(m.get(1), 1)
  assert.equal(m.has(2), false)
})

test('las agendas por reel solo las cuenta quien puede leerlas todas', () => {
  assert.deepEqual(['admin', 'director', 'manager', 'marketing', 'editor', null].filter(veAgendasPorReel), [
    'admin',
    'director',
  ])
})
