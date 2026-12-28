import test from 'node:test'
import assert from 'node:assert/strict'
import { leerCandidatos } from '../lib/conversiones/barrido.ts'

const baseDe = (tablas, errores = {}) => (t) => ({
  from(tabla) {
    const r = { data: tablas[tabla] ?? [], error: errores[tabla] ?? null }
    const q = new Proxy(
      {},
      {
        get: (_, k) =>
          k === 'then'
            ? (ok) => ok(r)
            : k === 'range'
              ? async () => r
              : () => q,
      }
    )
    t.push(tabla)
    return q
  },
})

test('leerCandidatos: cada contacto cuenta una vez como lead, con su primer formulario si existe o con el contacto si viene de otra fuente', async () => {
  const eventos = [
    {
      id: 'ev2',
      contact_id: 'c1',
      occurred_at: '2026-12-20T11:00:00Z',
      event_name: 'typeform.formulario.enviado',
      properties: { form_id: 'f1' },
    },
    {
      id: 'ev1',
      contact_id: 'c1',
      occurred_at: '2026-12-20T10:00:00Z',
      event_name: 'typeform.formulario.enviado',
      properties: { form_id: 'f1' },
    },
    {
      id: 'ev4',
      contact_id: 'c4',
      occurred_at: '2026-12-20T12:00:00Z',
      event_name: 'typeform.formulario.enviado',
      properties: { form_id: 'b' },
    },
  ]
  const contactos = [
    { id: 'c1', created_at: '2026-12-20T09:00:00Z', first_seen_at: null, first_contact_at: null },
    { id: 'c2', created_at: '2026-12-20T09:00:00Z', first_seen_at: '2026-12-19T08:00:00Z', first_contact_at: null },
    { id: 'c3', created_at: null, first_seen_at: null, first_contact_at: null },
    { id: 'c4', created_at: '2026-12-20T08:00:00Z', first_seen_at: null, first_contact_at: null },
  ]
  const tablas = []
  const r = await leerCandidatos(
    baseDe({ canonical_events: eventos, contacts: contactos })(tablas),
    't1',
    new Date('2026-12-14T00:00:00Z'),
    { preguntas: {}, fuera: ['typeform:b'] }
  )
  const leads = r.candidatos
    .filter((c) => c.evento === 'lead')
    .map((c) => ({
      clave: c.clave,
      contactId: c.contactId,
      ocurrioEn: c.ocurrioEn.toISOString(),
      canonicalEventId: c.canonicalEventId ?? null,
    }))
  assert.deepEqual(leads, [
    // c1 envió el formulario dos veces: un solo lead, con el primer envío de la ventana
    { clave: 'c1', contactId: 'c1', ocurrioEn: '2026-12-20T10:00:00.000Z', canonicalEventId: 'ev1' },
    // c2 no tiene formulario: su fecha de lead es first_seen_at; c3 sin fecha no se envía
    { clave: 'c2', contactId: 'c2', ocurrioEn: '2026-12-19T08:00:00.000Z', canonicalEventId: null },
  ])
  assert.equal(r.candidatos.filter((c) => c.evento === 'lead_cualificado').length, 2)
  // c4 solo tiene un formulario excluido: el contacto no lo reintroduce como lead
  assert.ok(!r.candidatos.some((c) => c.contactId === 'c4'))
})

test('leerCandidatos: si falla la lectura de formularios no inventa leads por contacto ni lee contactos', async () => {
  const tablas = []
  const r = await leerCandidatos(
    baseDe({}, { canonical_events: { message: 'lectura caída' } })(tablas),
    't1',
    new Date('2026-12-14T00:00:00Z')
  )
  assert.equal(r.candidatos.filter((c) => c.evento === 'lead').length, 0)
  assert.ok(r.huecos.some((h) => h.startsWith('lead:')))
  assert.ok(!tablas.includes('contacts'))
})
