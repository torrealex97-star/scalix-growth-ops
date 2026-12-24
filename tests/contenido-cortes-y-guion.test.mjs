import assert from 'node:assert/strict'
import test from 'node:test'
import { frasesParaLeer } from '@/lib/content/pasos'
import {
  duracionFinal,
  leerCortes,
  listaDeMontaje,
  minutoSegundo,
  unirTrozos,
  proponerCortes,
  subtitulosSrt,
  tramosQueQuedan,
} from '@/lib/content/cortes'

// Una palabra cada 0,4 s que dura 0,3 s; los números son segundos de silencio extra.
const decir = (xs) => {
  let t = 0
  const ps = []
  for (const x of xs) {
    if (typeof x === 'number') t += x
    else for (const w of x.split(' ')) (ps.push({ w, t0: t, t1: t + 0.3 }), (t += 0.4))
  }
  return { ps, fin: t }
}

test('el lector parte el guion en frases, sin marcas ni el texto de la publicación', () => {
  const f = frasesParaLeer(
    'HOOK: Pierdes 3 de cada 10 llamadas.\n\nNo es tu guion. Es el aviso.\n\nCAPTION: Escribe AGENDA'
  )
  assert.deepEqual(
    f.map((x) => x.texto),
    ['Pierdes 3 de cada 10 llamadas.', 'No es tu guion.', 'Es el aviso.']
  )
  assert.equal(frasesParaLeer(null).length, 0)
  assert.equal(frasesParaLeer('Sube un 3.5 por ciento').length, 1)
})

test('un silencio largo se propone dejando aire; una pausa normal no', () => {
  const { ps, fin } = decir(['hola a todos hoy', 2, 'vamos a ver tres cosas'])
  const c = proponerCortes(ps, fin)
  assert.equal(c.length, 1)
  assert.equal(c[0].motivo, 'silencio')
  assert.ok(c[0].desde > ps[3].t1 && c[0].hasta < ps[4].t0)
})

test('las dudas se proponen siempre; «bueno» solo aislado, porque también es una palabra normal', () => {
  const a = decir(['esto es bueno para ti eh y para mí'])
  assert.deepEqual(
    proponerCortes(a.ps, a.fin).map((x) => x.texto),
    ['eh']
  )
  const b = decir(['empezamos', 0.3, 'bueno', 0.3, 'lo primero'])
  assert.deepEqual(
    proponerCortes(b.ps, b.fin).map((x) => x.motivo),
    ['muletilla']
  )
})

test('una frase repetida pierde la primera toma y conserva la última', () => {
  const { ps, fin } = decir(['mira lo que te decía lo que te decía es esto'])
  const [c] = proponerCortes(ps, fin)
  assert.equal(c.motivo, 'repetida')
  assert.equal(c.texto, 'lo que te decía')
  assert.equal(c.desde, ps[1].t0)
  assert.equal(c.hasta, ps[5].t0)
  assert.doesNotMatch(subtitulosSrt(ps, [c], fin), /decía lo que te decía/)
})

test('la pausa antes del cierre se enseña sin marcar', () => {
  const { ps, fin } = decir([
    Array(45)
      .fill('palabra')
      .map((w, i) => w + i)
      .join(' '),
    1.5,
    'escribe agenda y te lo mando',
  ])
  const c = proponerCortes(ps, fin)
  assert.deepEqual(
    c.map((x) => [x.motivo, x.aplicar]),
    [['pausa_final', false]]
  )
  assert.equal(duracionFinal(c, fin), fin)
})

test('cortes solapados no restan dos veces y todo cuadra con lo que queda', () => {
  const c = (desde, hasta, aplicar = true) => ({ desde, hasta, motivo: 'silencio', texto: null, aplicar })
  assert.deepEqual(tramosQueQuedan([c(2, 5), c(4, 6), c(8, 9, false)], 10), [
    [0, 2],
    [6, 10],
  ])
  assert.equal(duracionFinal([c(2, 5), c(4, 6)], 10), 6)
  assert.deepEqual(tramosQueQuedan([c(-1, 20)], 10), [])
  const edl = listaDeMontaje([c(2, 6)], 10, 'Prueba')
  assert.match(edl, /001 {2}AX {7}B {5}C {8}00:00:00:00 00:00:02:00 00:00:00:00 00:00:02:00/)
  assert.match(edl, /002 .* 00:00:06:00 00:00:10:00 00:00:02:00 00:00:06:00/)
})

test('los subtítulos siguen al vídeo cortado', () => {
  const { ps, fin } = decir(['uno dos tres.', 3, 'cuatro cinco seis'])
  const c = proponerCortes(ps, fin)
  const srt = subtitulosSrt(ps, c, fin)
  assert.match(srt, /^1\n00:00:00,000 --> /)
  const segundo = srt.split('\n\n')[1]
  assert.match(segundo, /cuatro cinco seis/)
  assert.match(segundo, /00:00:01,\d{3} -->/)
})

test('«o sea» suelto es una muletilla; dentro de una frase no', () => {
  const a = decir(['vale', 0.3, 'o sea', 0.3, 'que sí'])
  assert.deepEqual(
    proponerCortes(a.ps, a.fin).map((x) => x.texto),
    ['o sea']
  )
  const b = decir(['uno o sea el que sea'])
  assert.equal(proponerCortes(b.ps, b.fin).length, 0)
})

test('los trozos de audio se unen en el tiempo del vídeo completo', () => {
  const p = [{ w: 'hola', t0: 1, t1: 1.3 }]
  assert.deepEqual(
    unirTrozos([
      { desde: 0, palabras: p },
      { desde: 118.4, palabras: p },
    ])[1],
    { w: 'hola', t0: 119.4, t1: 119.7 }
  )
})

test('unos cortes guardados que no cuadran no se pintan', () => {
  const bien = { version: 1, duracion: 10, palabras: [], cortes: [] }
  assert.ok(leerCortes(bien))
  for (const mal of [
    null,
    'x',
    { ...bien, duracion: 0 },
    { ...bien, cortes: [{ desde: 1, hasta: 2, motivo: 'otro' }] },
  ])
    assert.equal(leerCortes(mal), null)
  assert.equal(minutoSegundo(59.7), '1:00')
})
