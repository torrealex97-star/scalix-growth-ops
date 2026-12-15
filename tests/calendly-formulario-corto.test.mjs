import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { respuestasHabituales, revisarFormulariosCalendly } from '../lib/metrics/formulario-calendly.ts'

// EL FORMULARIO CORTO DE CALENDLY (15-dic).
//
// Un tipo de evento duplicado con el formulario recortado (solo el teléfono) recibió 169 reservas
// sin una sola respuesta puntuable, y la sincronización no dio ningún error: el hueco solo se veía
// al abrir una agenda. Esta comprobación compara cada calendario con el formulario habitual de la
// subcuenta y devuelve el que se queda corto, para que el panel lo avise.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

const LARGO = 'https://api.calendly.com/event_types/3c78c1b7-5a18-466f-aaa2-1b6a07b07327'
const CORTO = 'https://api.calendly.com/event_types/6734f2fc-c18b-4ce0-ad9b-9051f2f59eaa'

const cita = ({ eventType, nombre, respuestas, status = 'scheduled', fuente = 'calendly' }) => ({
  external_source: fuente,
  status,
  raw_payload: {
    event: { event_type: eventType, name: nombre },
    invitee: {
      questions_and_answers: Array.from({ length: respuestas }, (_, i) => ({
        question: `Pregunta ${i + 1}`,
        answer: 'Respuesta',
      })),
    },
  },
})

test('avisa del calendario que trae menos respuestas que el formulario habitual', () => {
  const r = revisarFormulariosCalendly([
    cita({ eventType: LARGO, nombre: 'Women Digital Closers', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Women Digital Closers', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Women Digital Closers', respuestas: 8 }),
    cita({ eventType: CORTO, nombre: 'Women Digital Closers  (Calendly)', respuestas: 1 }),
    cita({ eventType: CORTO, nombre: 'Women Digital Closers  (Calendly)', respuestas: 2 }),
  ])
  assert.equal(r.respuestasEsperadas, 8)
  assert.equal(r.formulariosCortos.length, 1)
  const corto = r.formulariosCortos[0]
  assert.equal(corto.eventType, CORTO)
  assert.equal(corto.nombre, 'Women Digital Closers  (Calendly)')
  assert.equal(corto.reservas, 2)
  assert.equal(corto.conMenosRespuestas, 2)
  assert.equal(corto.maxRespuestas, 2)
  assert.equal(corto.respuestasEsperadas, 8)
})

test('el formulario habitual es la moda, no el máximo: una cita con preguntas de más no vuelve corto al resto', () => {
  // En producción un formulario viejo tenía 10 respuestas y el normal 8: con el máximo, el normal
  // saldría «corto» para siempre.
  const r = revisarFormulariosCalendly([
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 10 }),
  ])
  assert.equal(r.respuestasEsperadas, 8)
  assert.deepEqual(r.formulariosCortos, [])
})

test('un calendario con respuestas completas no se marca aunque alguna cita venga incompleta', () => {
  const r = revisarFormulariosCalendly([
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 6 }),
  ])
  assert.equal(r.formulariosCortos.length, 0)
})

test('las canceladas y reagendadas no cuentan como reservas', () => {
  const r = revisarFormulariosCalendly([
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: CORTO, nombre: 'Corto', respuestas: 1, status: 'cancelled' }),
    cita({ eventType: CORTO, nombre: 'Corto', respuestas: 1, status: 'cancelled' }),
  ])
  assert.deepEqual(r.formulariosCortos, [])
})

test('solo mira citas de Calendly: las de GHL no cuentan ni como formulario habitual', () => {
  const r = revisarFormulariosCalendly([
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: LARGO, nombre: 'Largo', respuestas: 8 }),
    cita({ eventType: CORTO, nombre: 'Corto', respuestas: 1 }),
    { external_source: 'ghl', status: 'scheduled', raw_payload: { notes: 'texto libre' } },
  ])
  assert.equal(r.respuestasEsperadas, 8)
  assert.equal(r.formulariosCortos.length, 1)
  assert.equal(r.formulariosCortos[0].eventType, CORTO)
})

test('sin reservas legibles no se inventa un formulario corto', () => {
  assert.deepEqual(revisarFormulariosCalendly([]), { respuestasEsperadas: null, formulariosCortos: [] })
  assert.deepEqual(revisarFormulariosCalendly([{ external_source: 'ghl', raw_payload: {} }]), {
    respuestasEsperadas: null,
    formulariosCortos: [],
  })
})

test('con un solo calendario y el mismo número de respuestas no hay aviso: falta referencia', () => {
  const r = revisarFormulariosCalendly([
    cita({ eventType: CORTO, nombre: 'Solo', respuestas: 1 }),
    cita({ eventType: CORTO, nombre: 'Solo', respuestas: 1 }),
  ])
  assert.equal(r.respuestasEsperadas, 1)
  assert.deepEqual(r.formulariosCortos, [])
})

test('respuestasHabituales desempata por la cifra más alta', () => {
  assert.equal(respuestasHabituales([8, 8, 1, 1]), 8)
  assert.equal(respuestasHabituales([1, 8]), 8)
  assert.equal(respuestasHabituales([]), null)
})

test('el brief consulta las respuestas de Calendly y avisa con alerta de calidad de dato', () => {
  const ruta = leer('app/api/[tenant]/evergreen/metricas/brief/route.ts')
  const consulta = leer('lib/metrics/consulta.ts')
  assert.match(consulta, /external_source, qualification, raw_payload/)
  assert.match(ruta, /revisarFormulariosCalendly\(consulta\.citas\)/)
  assert.match(ruta, /key: `formulario_calendly_\$\{/)
  assert.match(ruta, /alertaCalidadDato\(/)
  assert.match(ruta, /Añadir al tipo de evento las preguntas que falten en Calendly/)
})
