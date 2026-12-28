import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { normalizarEnvio, procesarFormularioExterno } from '../lib/forms/entrada-externa.ts'
import { WEBHOOKS_ENTRANTES } from '../lib/webhooks/entrantes.ts'

test('entiende el Custom Webhook de GoHighLevel: persona, preguntas y origen del anuncio', () => {
  const e = normalizarEnvio(
    {
      first_name: 'Ana',
      last_name: 'Prueba',
      email: 'ANA@example.com',
      phone: '+34 600 000 000',
      '¿Cuánto ingresas al mes?': 'Más de 2.000 €',
      contact: {
        attributionSource: { utmSource: 'facebook', url: 'https://x.test/?utm_medium=paid&utm_campaign=C1&fbclid=abc' },
      },
      customData: { gop_id: 'visitante-0001', '¿Trabajas?': ['Sí', 'Autónoma'] },
    },
    'Registro'
  )
  assert.equal(e.formulario, 'Registro')
  assert.equal(e.nombre, 'Ana Prueba')
  assert.equal(e.email, 'ana@example.com')
  assert.equal(e.telefono, '+34600000000')
  assert.deepEqual(e.respuestas, [
    { q: '¿Trabajas?', a: 'Sí, Autónoma' },
    { q: '¿Cuánto ingresas al mes?', a: 'Más de 2.000 €' },
  ])
  assert.deepEqual(e.ocultos, {
    gop_id: 'visitante-0001',
    utm_source: 'facebook',
    utm_medium: 'paid',
    utm_campaign: 'C1',
    fbclid: 'abc',
  })
})

test('entiende un JSON propio con las respuestas en lista o en objeto', () => {
  const base = { email: 'a@example.com', name: 'Ana', formulario: 'Web', submission_id: 's1' }
  const lista = normalizarEnvio({ ...base, respuestas: [{ pregunta: 'P', respuesta: 'R' }] })
  const objeto = normalizarEnvio({ ...base, respuestas: { P: 'R' } })
  assert.deepEqual(lista, objeto)
  assert.equal(lista.id, 's1')
  assert.deepEqual(lista.respuestas, [{ q: 'P', a: 'R' }])
})

function base({ inquilino = { id: 't1' } } = {}) {
  const escrito = []
  return {
    escrito,
    from(tabla) {
      const q = {
        select: () => q,
        eq: () => q,
        update: (v) => (escrito.push([tabla, 'update', v]), q),
        insert: async (v) => (escrito.push([tabla, 'insert', v]), { error: null }),
        upsert: (v) => (escrito.push([tabla, 'upsert', v]), q),
        single: async () => ({ data: { id: 'sobre1' }, error: null }),
        maybeSingle: async () => ({ data: tabla === 'tenants' ? inquilino : null, error: null }),
        then: (ok) => ok({ error: null }),
      }
      return q
    },
  }
}
const llamar = (sb, { secreto, cuerpo = '{}' } = {}) =>
  procesarFormularioExterno({
    req: new Request('https://app.test/api/demo/evergreen/webhooks/formularios', {
      method: 'POST',
      headers: secreto ? { 'x-form-secret': secreto } : {},
      body: cuerpo,
    }),
    params: Promise.resolve({ tenant: 'demo' }),
    pruebas: { cliente: sb, config: { FORMULARIOS_WEBHOOK_SECRET: 'un-secreto-largo-de-prueba' } },
  })

test('sin secreto, con otro o en una subcuenta que no existe: mismo 401 y ningún contacto', async () => {
  const casos = [
    [base(), {}],
    [base(), { secreto: 'otro' }],
    [base({ inquilino: null }), { secreto: 'un-secreto-largo-de-prueba' }],
  ]
  const respuestas = await Promise.all(casos.map(([sb, o]) => llamar(sb, o)))
  assert.deepEqual(
    respuestas.map((r) => r.status),
    [401, 401, 401]
  )
  const textos = await Promise.all(respuestas.map((r) => r.text()))
  assert.equal(new Set(textos).size, 1)
  assert.ok(casos.every(([sb]) => sb.escrito.every(([t]) => t === 'raw_events')))
})

test('un envío sin correo ni teléfono se guarda y se cierra sin inventar un contacto', async () => {
  const sb = base()
  const r = await llamar(sb, { secreto: 'un-secreto-largo-de-prueba', cuerpo: '{"respuestas":{"P":"R"}}' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).contacto, false)
  assert.deepEqual(
    sb.escrito.map(([t, v]) => `${t}.${v}`),
    ['raw_events.upsert', 'raw_events.update']
  )
  assert.equal(sb.escrito[1][2].processing_status, 'normalized')
})

test('la cabecera y la clave que explica Integraciones son las que lee el webhook', () => {
  const w = WEBHOOKS_ENTRANTES.find((x) => x.id === 'formularios')
  const motor = readFileSync('lib/forms/entrada-externa.ts', 'utf8')
  assert.ok(motor.includes(`'${w.auth.nombre}'`) && motor.includes(`'${w.auth.configKey}'`))
  assert.equal(w.guia.secretoLoEligesTu, true)
})

test('el toque del lanzamiento lleva una fecha, no un texto', () => {
  assert.match(readFileSync('lib/launch/webhook.ts', 'utf8'), /source: 'ghl-lanzamiento', enEl: ahora/)
})
