import test from 'node:test'
import assert from 'node:assert/strict'
import { unirLeadsCrm } from '../lib/conversiones/barrido.ts'

test('unirLeadsCrm: cada contacto cuenta una vez como lead, con Typeform si existe o con el contacto si viene de otra fuente', () => {
  const eventos = [
    { id: 'ev1', contact_id: 'c1', occurred_at: '2026-12-20T10:00:00Z' },
    { id: 'ev2', contact_id: 'c1', occurred_at: '2026-12-20T11:00:00Z' },
    { id: 'ev3', contact_id: null, occurred_at: '2026-12-20T12:00:00Z' },
  ]
  const contactos = [
    { id: 'c1', created_at: '2026-12-20T09:00:00Z', first_seen_at: null, first_contact_at: null },
    { id: 'c2', created_at: '2026-12-20T09:00:00Z', first_seen_at: '2026-12-19T08:00:00Z', first_contact_at: null },
    { id: 'c3', created_at: null, first_seen_at: null, first_contact_at: null },
  ]
  const r = unirLeadsCrm(eventos, contactos)
  assert.deepEqual(
    r.map((c) => ({ evento: c.evento, clave: c.clave, contactId: c.contactId, ocurrioEn: c.ocurrioEn.toISOString() })),
    [
      { evento: 'lead', clave: 'ev1', contactId: 'c1', ocurrioEn: '2026-12-20T10:00:00.000Z' },
      { evento: 'lead', clave: 'ev2', contactId: 'c1', ocurrioEn: '2026-12-20T11:00:00.000Z' },
      // c2 no tiene Typeform: su fecha de lead es first_seen_at; c3 sin fecha no se envía
      { evento: 'lead', clave: 'contacto_c2', contactId: 'c2', ocurrioEn: '2026-12-19T08:00:00.000Z' },
    ]
  )
})
