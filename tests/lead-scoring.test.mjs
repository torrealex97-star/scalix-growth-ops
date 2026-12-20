import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluarLeadScore } from '../lib/metrics/cualificacion.ts'
import { fusionarCualificacion } from '../lib/contacts/cualificacion.ts'

test('puntúa alto cuando compromiso, ingresos e inversión son altos', () => {
  const result = evaluarLeadScore([
    { pregunta: 'En una escala del 1 al 10, ¿cuál es tu compromiso?', respuesta: '9' },
    { pregunta: '¿Cuánto estás generando al mes?', respuesta: 'Más de 3.000€' },
    { pregunta: '¿Estás dispuesta a invertir en ti?', respuesta: 'Sí, estoy dispuesta' },
  ])

  assert.equal(result.puntuacion, 90)
  assert.equal(result.nivel, 'alto')
  assert.equal(result.confianza, 'alta')
})

test('una negativa explícita y poca capacidad producen score bajo', () => {
  const result = evaluarLeadScore([
    { pregunta: 'Compromiso del 1 al 10', respuesta: '3' },
    { pregunta: 'Ingresos mensuales', respuesta: 'Menos de 600€' },
    { pregunta: '¿Puedes invertir?', respuesta: 'No puedo invertir ahora' },
  ])

  assert.equal(result.puntuacion, 12)
  assert.equal(result.nivel, 'bajo')
  assert.equal(result.confianza, 'alta')
})

test('no penaliza como cero una dimensión ausente y declara menor confianza', () => {
  const result = evaluarLeadScore([
    { pregunta: 'En una escala del 1 al 10, ¿cuál es tu compromiso?', respuesta: '8' },
    { pregunta: 'Ingresos mensuales', respuesta: 'Entre 1.000 y 2.000€' },
  ])

  assert.equal(result.puntuacion, 71)
  assert.equal(result.nivel, 'medio')
  assert.equal(result.confianza, 'media')
  assert.equal(result.dimensiones.find((d) => d.clave === 'inversion')?.puntuacion, null)
})

test('sin señales legibles devuelve sin datos en vez de inventar una puntuación', () => {
  const result = evaluarLeadScore([{ pregunta: '¿Cómo te llamas?', respuesta: 'Ana' }])

  assert.equal(result.puntuacion, null)
  assert.equal(result.nivel, 'sin_datos')
  assert.equal(result.confianza, 'baja')
})

test('la sílaba si dentro de una palabra no se interpreta como una intención positiva', () => {
  const result = evaluarLeadScore([{ pregunta: '¿Puedes invertir?', respuesta: 'Sin ahorros por ahora' }])

  assert.equal(result.puntuacion, null)
  assert.equal(result.nivel, 'sin_datos')
})

test('el formulario actual de cualificación se puntúa con sus opciones cerradas (no queda en sin datos)', () => {
  const result = evaluarLeadScore([
    {
      pregunta:
        'Para trazar un plan hacia tus metas de los próximos 3-6 meses, necesito entender tu punto de partida. Ahora mismo, ¿cuánto estás generando al mes?',
      respuesta: 'Más de 3.000€',
    },
    {
      pregunta:
        'Convertirte en closer requiere aprendizaje, práctica y constancia. ¿Estarías dispuesta a invertir tiempo y dinero en tu formación?',
      respuesta: 'Lista para empezar de inmediato y hacer lo necesario',
    },
    {
      pregunta:
        'Si este programa te guía paso a paso para convertirte en closer y trabajar en remoto, ¿en qué rango mensual te sentirías cómoda invirtiendo en tu formación?',
      respuesta: 'Entre 500€ y 1.500€ /mes',
    },
  ])

  assert.equal(result.nivel, 'alto')
  assert.equal(result.confianza, 'alta')
})

test('las dudas declaradas puntúan, pero no se confunden con falta de datos', () => {
  const result = evaluarLeadScore([
    {
      pregunta:
        'Para trazar un plan hacia tus metas de los próximos 3-6 meses, necesito entender tu punto de partida. Ahora mismo, ¿cuánto estás generando al mes?',
      respuesta: 'Entre 600 y 1.000€',
    },
    {
      pregunta:
        'Convertirte en closer requiere aprendizaje, práctica y constancia. ¿Estarías dispuesta a invertir tiempo y dinero en tu formación?',
      respuesta: 'Interesada, pero aún tengo dudas',
    },
  ])

  assert.notEqual(result.nivel, 'sin_datos')
  assert.notEqual(result.puntuacion, null)
})

test('si dos preguntas miden la misma dimensión, manda la última respuesta legible', () => {
  const result = evaluarLeadScore([
    { pregunta: '¿Puedes invertir tiempo y dinero?', respuesta: 'Lista para empezar de inmediato' },
    { pregunta: '¿Cuál es tu compromiso?', respuesta: 'Ahora no es mi momento' },
    { pregunta: 'Ingresos mensuales', respuesta: 'Más de 3.000€' },
  ])

  const compromiso = result.dimensiones.find((d) => d.clave === 'compromiso')
  assert.equal(compromiso?.puntuacion, 0)
  assert.equal(result.nivel, 'medio')
})

test('una respuesta de ingresos ilegible no borra una lectura anterior válida', () => {
  const result = evaluarLeadScore([
    { pregunta: 'Ingresos mensuales', respuesta: 'Más de 3.000€' },
    { pregunta: '¿Cuánto ganas al mes?', respuesta: 'depende del mes' },
  ])

  const capacidad = result.dimensiones.find((d) => d.clave === 'capacidad')
  assert.equal(capacidad?.puntuacion, 10)
})

test('un «no» exacto es negativa, no falta de datos', () => {
  const result = evaluarLeadScore([
    { pregunta: '¿Puedes invertir?', respuesta: 'No' },
    { pregunta: 'Compromiso', respuesta: 'No' },
  ])

  assert.equal(result.dimensiones.find((d) => d.clave === 'inversion')?.puntuacion, 0)
  assert.equal(result.dimensiones.find((d) => d.clave === 'compromiso')?.puntuacion, 0)
})

test('la fusión ignora huecos y datos mal formados sin borrar lo que ya había', () => {
  const f = fusionarCualificacion(
    {
      ingresos: '1500',
      instagram: 'ana',
      respuestas: [
        { q: 'Ingresos', a: '1500' },
        { q: '¿Cómo te sientes?', a: 'Quiero un cambio' },
      ],
    },
    {
      ingresos: '2000',
      instagram: null,
      respuestas: [
        { q: 'ingresos', a: '2000' },
        { q: '¿Como te sientes?', a: '' },
        null,
        { q: 'Sin respuesta', a: '   ' },
      ],
    }
  )

  assert.equal(f.ingresos, '2000')
  assert.equal(f.instagram, 'ana')
  assert.deepEqual(f.respuestas, [
    { q: '¿Cómo te sientes?', a: 'Quiero un cambio' },
    { q: 'ingresos', a: '2000' },
  ])
  assert.equal(fusionarCualificacion(f, { ingresos: '' }).ingresos, '2000')
})
