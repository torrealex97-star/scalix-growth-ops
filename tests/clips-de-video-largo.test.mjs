import assert from 'node:assert/strict'
import test from 'node:test'
import { clipsValidos, leerTranscripcion, segmentosDePalabras } from '@/lib/content/clips'
import { claveReferencia } from '@/lib/content/piezas'

test('lee la transcripción pegada de YouTube, en una o dos líneas, y un SRT', () => {
  const esperado = [
    { t: 0, texto: 'Hola a todos' },
    { t: 134, texto: 'El 30 % no aparece' },
  ]
  assert.deepEqual(leerTranscripcion('0:00\nHola a todos\n2:14\nEl 30 % no aparece'), esperado)
  assert.deepEqual(leerTranscripcion('0:00 Hola a todos\n2:14 El 30 % no aparece'), esperado)
  assert.deepEqual(
    leerTranscripcion(
      '1\n00:00:00,000 --> 00:00:02,000\nHola a todos\n\n2\n00:02:14,000 --> 00:02:18,000\nEl 30 % no aparece'
    ),
    esperado
  )
  assert.equal(leerTranscripcion('1:02:03 tarde')[0].t, 3723)
  assert.deepEqual(leerTranscripcion('texto sin minutos'), [])
})

test('las palabras medidas se agrupan por frase o por pausa', () => {
  const w = (w, t0) => ({ w, t0, t1: t0 + 0.3 })
  assert.deepEqual(segmentosDePalabras([w('Uno', 0), w('dos.', 0.4), w('Tres', 0.8), w('cuatro', 3)]), [
    { t: 0, texto: 'Uno dos.' },
    { t: 0.8, texto: 'Tres' },
    { t: 3, texto: 'cuatro' },
  ])
})

test('el texto y los minutos del clip salen de la transcripción, nunca de la IA', () => {
  const segs = Array.from({ length: 12 }, (_, i) => ({ t: i * 10, texto: `Frase ${i}.` }))
  const ia = {
    clips: [
      { inicio: 1, fin: 3, tipo: 'historia', texto: 'INVENTADO', desde: 999 },
      { inicio: 2, fin: 4, tipo: 'dato' }, // pisa al primero
      { inicio: 5, fin: 5, tipo: 'dato' }, // 10 s
      { inicio: 5, fin: 11, tipo: 'raro' }, // 70 s, justo en el límite
      { inicio: 8, fin: 40, tipo: 'dato' }, // fuera
    ],
  }
  const c = clipsValidos(ia, segs, 120)
  assert.deepEqual(
    c.map((x) => [x.desde, x.hasta, x.frase, x.tipo]),
    [
      [10, 40, 'Frase 1.', 'historia'],
      [50, 120, 'Frase 5.', 'consejo'],
    ]
  )
  assert.doesNotMatch(JSON.stringify(c), /INVENTADO|999/)
  for (const mal of [null, {}, { clips: 'x' }, { clips: [null] }]) assert.deepEqual(clipsValidos(mal, segs, 120), [])
})

test('cada vídeo largo de YouTube es una referencia distinta, y un clip no ocupa la del vídeo entero', () => {
  const u = 'https://www.youtube.com/watch?v='
  assert.equal(claveReferencia(`${u}AbC`), 'youtube:AbC')
  assert.notEqual(claveReferencia(`${u}AbC`), claveReferencia(`${u}xYz`))
  assert.equal(claveReferencia(`${u}AbC&si=1`), claveReferencia('https://youtu.be/AbC'))
  assert.equal(claveReferencia(`${u}AbC&t=134s`), 'youtube:AbC@134')
})
