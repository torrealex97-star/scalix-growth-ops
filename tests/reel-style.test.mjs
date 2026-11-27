import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analizarFotogramas,
  bhattacharyya,
  guiaMarkdown,
  histogramaHsv,
  limpiarPalabras,
  medirGrado,
  piezasDelReel,
  picos,
  reglasParaGuion,
  resumirHabla,
  resumirMontaje,
  rgbALab,
  transcripcionTemporizada,
  validarMedicionVisual,
  velocidadMontaje,
} from '../lib/social/reel-style.ts'

const W = 54
const H = 96
const FPS = 8

/** Fotograma sólido con algo de ruido determinista (una toma real nunca es un color plano perfecto). */
function solido([r, g, b], semilla = 1) {
  const px = new Uint8ClampedArray(W * H * 4)
  let s = semilla
  for (let i = 0; i < W * H; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    const n = (s % 7) - 3
    px[i * 4] = r + n
    px[i * 4 + 1] = g + n
    px[i * 4 + 2] = b + n
    px[i * 4 + 3] = 255
  }
  return px
}

/** Secuencia a 8 fps: [color, segundos] por plano. */
function secuencia(planos) {
  const frames = []
  let t = 0
  for (const [color, dur] of planos) {
    const n = Math.round(dur * FPS)
    for (let k = 0; k < n; k++) {
      frames.push({ t: Math.round(t * 1000) / 1000, px: solido(color, frames.length + 1) })
      t += 1 / FPS
    }
  }
  return frames
}

test('Bhattacharyya: 0 para histogramas iguales, ~1 para colores disjuntos', () => {
  const rojo = histogramaHsv(solido([200, 30, 30]), W, 0, H)
  const azul = histogramaHsv(solido([30, 30, 200]), W, 0, H)
  assert.ok(bhattacharyya(rojo, rojo) < 1e-6)
  assert.ok(bhattacharyya(rojo, azul) > 0.9)
})

test('picos respeta umbral, máximo local y separación mínima', () => {
  assert.deepEqual(picos([0, 0.1, 0.9, 0.5, 0, 0.8, 0.85, 0], 0.33, 1), [2, 6])
  assert.deepEqual(picos([0, 0.2, 0.3], 0.33, 1), [])
})

test('detecta cortes secos en su segundo real y clasifica el flash blanco', () => {
  const frames = secuencia([
    [[200, 40, 40], 2],
    [[40, 40, 200], 1.5],
    [[250, 250, 250], 0.25],
    [[40, 180, 60], 2],
  ])
  const v = analizarFotogramas(frames, W, H, FPS)
  assert.equal(v.cortes.length, 3)
  assert.ok(Math.abs(v.cortes[0] - 2) <= 1 / FPS + 1e-9, `primer corte en ${v.cortes[0]}`)
  assert.ok(Math.abs(v.cortes[1] - 3.5) <= 1 / FPS + 1e-9)
  assert.equal(v.transiciones[1].tipo, 'flash blanco')
  assert.equal(v.transiciones[0].tipo, 'corte seco')
  assert.ok(v.grado)
})

test('una toma continua no inventa cortes', () => {
  const v = analizarFotogramas(secuencia([[[120, 100, 90], 6]]), W, H, FPS)
  assert.deepEqual(v.cortes, [])
  const piezas = piezasDelReel({ estilo_visual: v })
  assert.match(piezas.find((p) => p.clave === 'montaje').titular, /Plano secuencia/)
})

test('un cambio solo en la mitad superior (split con B-roll) también es un corte', () => {
  const mk = (top) => {
    const px = solido([90, 90, 90])
    const [r, g, b] = top
    for (let i = 0; i < W * (H / 2); i++) {
      px[i * 4] = r
      px[i * 4 + 1] = g
      px[i * 4 + 2] = b
    }
    return px
  }
  const frames = []
  for (let k = 0; k < 24; k++) frames.push({ t: k / FPS, px: mk(k < 12 ? [220, 60, 20] : [20, 60, 220]) })
  const v = analizarFotogramas(frames, W, H, FPS)
  assert.equal(v.cortes.length, 1)
  assert.equal(v.cortes[0], 1.5)
})

test('Lab: blanco ≈ L100 neutro, negro ≈ L0', () => {
  const [l, a, b] = rgbALab(255, 255, 255)
  assert.ok(Math.abs(l - 100) < 0.5 && Math.abs(a) < 0.5 && Math.abs(b) < 0.5)
  assert.ok(rgbALab(0, 0, 0)[0] < 0.5)
})

test('el grado distingue un vídeo oscuro y cálido de uno luminoso', () => {
  const oscuro = medirGrado([solido([60, 35, 15])])
  const claro = medirGrado([solido([235, 235, 240])])
  assert.ok(oscuro.medio < 32 && oscuro.calidez > 6)
  assert.ok(claro.medio > 62)
  const pieza = piezasDelReel({
    estilo_visual: { version: 1, fps: 8, duracion: 4, cortes: [], transiciones: [], grado: oscuro },
  }).find((p) => p.clave === 'color')
  assert.match(pieza.titular, /Clave baja/)
  assert.equal(pieza.origen, 'medido')
})

test('Whisper verbose_json: limpia palabras y descarta tiempos inválidos', () => {
  const ps = limpiarPalabras([
    { word: ' Hola ', start: 0.1, end: 0.4 },
    { word: 'roto', start: 2, end: 1 },
    { word: '', start: 1, end: 2 },
    { word: 'mundo', start: 0.5, end: 0.9 },
  ])
  assert.deepEqual(ps, [
    { w: 'Hola', t0: 0.1, t1: 0.4 },
    { w: 'mundo', t0: 0.5, t1: 0.9 },
  ])
  assert.deepEqual(limpiarPalabras('nope'), [])
})

const palabras = (() => {
  // 3 palabras/s durante 20 s, con una pausa de 1 s en el segundo 10 y un CTA al final.
  const out = []
  let t = 0.2
  for (let i = 0; i < 56; i++) {
    if (i === 30) t += 1
    out.push({
      w: i === 52 ? 'Comenta' : `p${i}`,
      t0: Math.round(t * 100) / 100,
      t1: Math.round((t + 0.28) * 100) / 100,
    })
    t += 1 / 3
  }
  return out
})()

test('hook y habla medidos: arranque, palabras en 3 s, pausas y CTA verbal', () => {
  const r = resumirHabla({ version: 1, duracion: 20, palabras })
  assert.equal(r.arranque, 0.2)
  assert.equal(r.palabrasHook, 9)
  assert.equal(r.pausas, 1)
  assert.ok(r.pps > 2.6 && r.pps < 3.1)
  assert.ok(r.cta > 17 && r.cta < 20)
  const piezas = piezasDelReel({ medicion: { version: 1, duracion: 20, palabras } })
  assert.deepEqual(
    piezas.map((p) => p.clave),
    ['hook', 'habla']
  )
  assert.match(piezas[0].titular, /primer fotograma/)
})

test('transcripción temporizada en bloques de 3 s para anclar los beats', () => {
  const txt = transcripcionTemporizada(palabras.slice(0, 12))
  assert.match(txt, /^\[0-3s\] p0 p1/)
  assert.match(txt, /\n\[3-6s\]/)
})

test('cortes sobre palabra y velocidad de montaje con los umbrales del original', () => {
  const v = { version: 1, fps: 8, duracion: 6, cortes: [1, 2.5, 4], transiciones: [], grado: null }
  const r = resumirMontaje(v, [{ w: 'x', t0: 0.98, t1: 1.3 }])
  assert.equal(r.sobrePalabra, 1 / 3)
  assert.equal(r.cortesHook, 2)
  assert.equal(velocidadMontaje(1), 'muy rápido')
  assert.equal(velocidadMontaje(3), 'constante')
})

test('la estructura de la IA nunca se presenta como medida', () => {
  const [p] = piezasDelReel({
    beats: [
      { desde: 0, hasta: 3, tipo: 'hook', resumen: 'promesa' },
      { desde: 3, hasta: 20, tipo: 'prueba', resumen: 'caso' },
    ],
    reglas: ['Abre con el resultado.'],
  })
  assert.equal(p.clave, 'estructura')
  assert.equal(p.origen, 'estimado')
  assert.equal(p.titular, 'hook → prueba')
})

test('validación del cuerpo del navegador: rechaza basura y recorta lo inválido', () => {
  assert.equal(validarMedicionVisual(null), null)
  assert.equal(validarMedicionVisual({ version: 2 }), null)
  assert.equal(validarMedicionVisual({ version: 1, fps: 8, duracion: 9999, transiciones: [] }), null)
  const ok = validarMedicionVisual({
    version: 1,
    fps: 8,
    duracion: 10,
    cortes: ['ignorado'],
    transiciones: [
      { t: 2, tipo: 'corte seco' },
      { t: 99, tipo: 'corte seco' },
      { t: 3, tipo: '<script>' },
    ],
    grado: {
      negro: 1,
      blanco: 2,
      medio: 3,
      contraste: 1,
      saturacion: 0.3,
      calidez: 0,
      sombras: 'red',
      medios: '#000000',
      luces: '#ffffff',
      tinteSombras: [0, 0],
      tinteLuces: [0, 0],
    },
  })
  assert.deepEqual(ok.cortes, [2])
  assert.equal(ok.grado, null)
})

test('Mi estilo: guía Markdown con origen por pieza y reglas para el guionista', () => {
  const piezas = piezasDelReel({ medicion: { version: 1, duracion: 20, palabras } })
  const estilo = {
    hook: { pieza: piezas[0], fuente: '@referencia-a', guardadaEn: '2026-11-27' },
    habla: { pieza: piezas[1], fuente: '@referencia-b', guardadaEn: '2026-11-27' },
  }
  const md = guiaMarkdown('Mi estilo', estilo)
  assert.match(md, /^# Mi estilo/)
  assert.match(md, /2 reels de referencia/)
  assert.match(md, /MEDIDO \(audio\)/)
  const reglas = reglasParaGuion(estilo)
  assert.match(reglas, /\[Hook \(0-3 s\)\]/)
  assert.ok(!/Color/.test(reglas))
})

test('fusionarEnEstilo es idempotente y respeta el texto manual', async () => {
  const { fusionarEnEstilo } = await import('../lib/social/reel-style.ts')
  const una = fusionarEnEstilo('Tono directo.', '- [Hook] Habla ya.')
  const dos = fusionarEnEstilo(una, '- [Hook] Habla antes de 0,4 s.')
  assert.match(dos, /^Tono directo\./)
  assert.equal((dos.match(/mi-estilo:inicio/g) || []).length, 1)
  assert.match(dos, /antes de 0,4 s/)
  assert.ok(!/Habla ya/.test(dos))
  assert.equal(fusionarEnEstilo(dos, ''), 'Tono directo.')
})

test('una medición guardada con cortes pero sin transiciones no rompe las piezas', () => {
  const piezas = piezasDelReel({
    estilo_visual: { version: 1, fps: 8, duracion: 10, cortes: [1, 3], transiciones: [], grado: null },
  })
  assert.deepEqual(
    piezas.map((p) => p.clave),
    ['montaje']
  )
})
