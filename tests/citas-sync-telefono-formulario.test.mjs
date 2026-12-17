import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { telefonoDeRespuestas } from '../lib/qualification.ts'

// EL TELÉFONO DE LA RESPUESTA DEL FORMULARIO (14-dic).
//
// El pull de Calendly leía solo `invitee.text_reminder_number`. Cuando el número se pide como
// pregunta del formulario, Calendly deja ese campo vacío: medido en producción (WDC, 90 días),
// 428 citas traían la respuesta del teléfono y el contacto seguía sin número. El webhook ya lo
// leía de las respuestas; ahora el pull usa la MISMA función, y el recordatorio de texto sigue
// mandando cuando existe.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

// La pregunta tal como llega en producción, con el texto de WhatsApp detrás.
const PREGUNTA_REAL = '¿Cuál es tu número de teléfono? Te escribiremos por WhatsApp para confirmar tu llamada.'

test('lee el teléfono de las respuestas y lo deja en dígitos', () => {
  const qa = [
    { question: '¿A qué te dedicas?', answer: 'Estudiante' },
    { question: PREGUNTA_REAL, answer: '+34 600 11 22 33' },
  ]
  assert.equal(telefonoDeRespuestas(qa), '+34600112233')
})

test('no inventa un teléfono: sin pregunta, sin respuesta o sin dígitos devuelve null', () => {
  assert.equal(telefonoDeRespuestas(null), null)
  assert.equal(telefonoDeRespuestas(undefined), null)
  assert.equal(telefonoDeRespuestas('+34600112233'), null)
  assert.equal(telefonoDeRespuestas([{ question: '¿A qué te dedicas?', answer: 'Estudiante' }]), null)
  assert.equal(telefonoDeRespuestas([{ question: PREGUNTA_REAL, answer: '' }]), null)
  // Un «no» o un texto sin número no es un teléfono: no se escribe nada en la ficha.
  assert.equal(telefonoDeRespuestas([{ question: PREGUNTA_REAL, answer: 'no' }]), null)
})

test('el pull de Calendly lee la respuesta, igual que el webhook', () => {
  const sync = leer('lib/integrations/citas-sync.ts')
  const calendly = sync.slice(sync.indexOf('export async function syncCalendly'))
  assert.match(calendly, /telefonoDeRespuestas\(invitee\.questions_and_answers\)/)
  // El número verificado por Calendly (recordatorio de texto) sigue teniendo prioridad.
  assert.match(
    calendly,
    /phone: text\(invitee\.text_reminder_number\) \|\| telefonoDeRespuestas\(invitee\.questions_and_answers\)/
  )
  // Una sola lectura del teléfono: el webhook usa la misma función, no una copia del bucle.
  const webhook = leer('app/api/[tenant]/evergreen/webhooks/calendly/route.ts')
  assert.match(webhook, /telefonoDeRespuestas\(p\.questions_and_answers\)/)
  assert.doesNotMatch(webhook, /key === 'telefono' && !phone/)
})

test('un pull sin teléfono no borra el que ya tenga la ficha', () => {
  const sync = leer('lib/integrations/citas-sync.ts')
  const inicio = sync.indexOf('export async function findOrCreateContact')
  const fin = sync.indexOf('export function ventana')
  const bloque = sync.slice(inicio, fin)
  // La clave se omite cuando la fuente no trae número: el update no toca la columna, así que un
  // teléfono puesto por el webhook o a mano sobrevive a la pasada diaria.
  assert.match(bloque, /\.\.\.\(phone \? \{ phone \} : \{\}\)/)
  assert.doesNotMatch(bloque, /^\s+phone,$/m)
})
