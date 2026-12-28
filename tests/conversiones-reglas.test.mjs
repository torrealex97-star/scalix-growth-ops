import assert from 'node:assert/strict'
import test from 'node:test'
import { claveTexto, encajaSegunReglas, hayReglas, leerReglas, limpiarReglas } from '../lib/conversiones/reglas.ts'

const REGLAS = limpiarReglas({
  preguntas: {
    '¿Cuánto ingresas al mes?': { 'Menos de 600€': 'no', 'Entre 1.000€ y 2.000€': 'si' },
    '¿Dispuesta a invertir?': { No: 'no', Sí: 'si', Quizá: 'ignorar' },
  },
  fuera: ['typeform:x', 'typeform:x', 3],
})
const r = (...pares) => pares.map(([pregunta, respuesta]) => ({ pregunta, respuesta }))

test('la misma pregunta escrita de otra forma usa la misma regla', () => {
  assert.equal(claveTexto('¿Cuánto ingresas?  '), claveTexto('cuanto ingresas'))
  assert.equal(claveTexto('Entre 1.000€ y  2.000€ /mes'), claveTexto('Entre 1.000 € y 2.000 €'))
  assert.notEqual(claveTexto('Más de 3.000€'), claveTexto('Más de 300€'))
  assert.notEqual(claveTexto('Sí'), claveTexto('No'))
})

test('un «no encaja» descarta; hace falta al menos un «encaja»; lo no marcado se ignora', () => {
  assert.equal(encajaSegunReglas(r(['cuánto ingresas al mes', 'Entre 1.000€ y 2.000€ /mes']), REGLAS), true)
  assert.equal(
    encajaSegunReglas(
      r(['¿Cuánto ingresas al mes?', 'Entre 1.000€ y 2.000€'], ['¿Dispuesta a invertir?', 'No']),
      REGLAS
    ),
    false
  )
  assert.equal(encajaSegunReglas(r(['¿Dispuesta a invertir?', 'Quizá']), REGLAS), null)
  assert.equal(encajaSegunReglas(r(['¿Tu nombre?', 'Ana']), REGLAS), null)
  assert.equal(
    encajaSegunReglas(r(['¿Dispuesta a invertir?', 'Sí, No']), REGLAS),
    false,
    'varias opciones: cuenta cada una'
  )
})

test('lo guardado a medias o roto no rompe nada', () => {
  assert.deepEqual(REGLAS.fuera, ['typeform:x'])
  assert.equal(hayReglas(leerReglas('{mal')), false)
  assert.equal(hayReglas(leerReglas(undefined)), false)
  assert.equal(hayReglas(leerReglas('{"preguntas":{"a":{"b":"quizá"}}}')), false)
})
