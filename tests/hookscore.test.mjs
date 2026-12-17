import assert from 'node:assert/strict'
import test from 'node:test'
import { clasificarFormula, FORMULAS, hookHablado, puntuarHook } from '../lib/content/hookscore.ts'

test('hay 21 fórmulas, como en hooks.json del original', () => {
  assert.equal(FORMULAS.length, 21)
  assert.equal(new Set(FORMULAS.map((f) => f.id)).size, 21)
})

test('un hook concreto, a ti y con riesgo puntúa por encima de uno vago y de relleno', () => {
  const bueno = puntuarHook(
    'Si tienes una agencia, estás perdiendo 3.000 € al mes por no contestar en 5 minutos. Te enseño cómo.'
  )
  const malo = puntuarHook('Hola chicos, bienvenidos al canal, hoy un vídeo increíble')
  assert.ok(bueno.veredicto > malo.veredicto, `${bueno.veredicto} vs ${malo.veredicto}`)
  assert.equal(malo.banda, 'débil')
  assert.ok(bueno.propiedades.especificidad > malo.propiedades.especificidad)
})

test('el veredicto castiga la propiedad muerta (60% media + 40% mínimo)', () => {
  const p = puntuarHook('Qué')
  const vals = Object.values(p.propiedades)
  const esperado = Math.round(0.6 * (vals.reduce((s, v) => s + v, 0) / vals.length) + 0.4 * Math.min(...vals))
  assert.equal(p.veredicto, esperado)
  assert.equal(puntuarHook('   '), null)
})

test('los límites de palabra funcionan con acentos (el \\b de JS no)', () => {
  assert.equal(clasificarFormula('¿Por qué tu agencia no escala?'), 'La pregunta')
  assert.equal(clasificarFormula('El 87% de las agencias cierra el primer año'), 'El dato')
  assert.equal(clasificarFormula('Deja de contratar setters así'), 'El error')
  assert.equal(clasificarFormula('Resumen de la semana sin más'), null)
})

test('hook hablado: hasta el primer punto tras 5 palabras o 10 s', () => {
  const ps = 'Si tienes agencia escucha esto. Lo demás da igual'.split(' ').map((w, i) => ({ w, t0: i * 0.3 }))
  assert.equal(hookHablado(ps), 'Si tienes agencia escucha esto.')
  const largo = Array.from({ length: 60 }, (_, i) => ({ w: `p${i}`, t0: i * 0.5 }))
  assert.equal(hookHablado(largo).split(' ').length, 21)
})
