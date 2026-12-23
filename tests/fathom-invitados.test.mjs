import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dominioDeEmail,
  dominiosDeEmails,
  elegirInvitadoExterno,
  MOTIVO_OMISION_INVITADO,
} from '../lib/fathom/invitados.ts'
import { procesarMeetingFathom } from '../lib/fathom/ingesta.ts'

const internos = new Set(['empresa.test'])

test('el dominio interno sale de los usuarios de la subcuenta, sin lista escrita a mano', () => {
  assert.equal(dominioDeEmail(' Persona@Empresa.TEST '), 'empresa.test')
  assert.equal(dominioDeEmail('sin-arroba'), null)
  assert.equal(dominioDeEmail(null), null)
  assert.deepEqual([...dominiosDeEmails(['a@empresa.test', 'b@EMPRESA.test', 'c@cliente.test', null])].sort(), [
    'cliente.test',
    'empresa.test',
  ])
})

test('prefiere el invitado marcado externo y nunca elige un dominio interno', () => {
  const meeting = {
    calendar_invitees: [
      { email: 'equipo@empresa.test', is_external: false },
      { email: 'cliente@cliente.test', is_external: true },
    ],
  }
  assert.deepEqual(elegirInvitadoExterno(meeting, internos), { email: 'cliente@cliente.test', motivo: null })

  const marcadoMal = {
    calendar_invitees: [{ email: 'equipo@empresa.test', is_external: true }],
  }
  assert.deepEqual(elegirInvitadoExterno(marcadoMal, internos), { email: null, motivo: 'solo_internos' })
})

test('si falta la marca externa acepta un dominio externo, pero no usa invitees[0] interno', () => {
  const sinMarca = {
    calendar_invitees: [{ email: 'equipo@empresa.test' }, { email: 'cliente@cliente.test' }],
  }
  assert.equal(elegirInvitadoExterno(sinMarca, internos).email, 'cliente@cliente.test')
})

test('sin invitados, sin email o solo internos devuelve motivo de omisión', () => {
  assert.deepEqual(elegirInvitadoExterno({}, internos), { email: null, motivo: 'sin_invitados' })
  assert.deepEqual(elegirInvitadoExterno({ calendar_invitees: [] }, internos), { email: null, motivo: 'sin_invitados' })
  assert.deepEqual(elegirInvitadoExterno({ calendar_invitees: [{ email: 'no-es-email' }] }, internos), {
    email: null,
    motivo: 'sin_email_externo',
  })
  assert.deepEqual(elegirInvitadoExterno({ calendar_invitees: [{ email: 'a@empresa.test' }] }, internos), {
    email: null,
    motivo: 'solo_internos',
  })
  for (const motivo of Object.keys(MOTIVO_OMISION_INVITADO)) {
    assert.ok(MOTIVO_OMISION_INVITADO[motivo].length > 0)
  }
})

test('una reunión interna se omite sin escribir en la cola ni tocar citas', async () => {
  const tablas = []
  const escrituras = []
  const chain = {
    select() {
      return chain
    },
    eq() {
      return chain
    },
    maybeSingle: async () => ({ data: null, error: null }),
    update(payload) {
      escrituras.push(['update', payload])
      return chain
    },
    upsert(payload) {
      escrituras.push(['upsert', payload])
      return chain
    },
  }
  const sb = {
    from(table) {
      tablas.push(table)
      return chain
    },
  }
  const resultado = await procesarMeetingFathom(
    sb,
    'tenant-test',
    {
      share_url: 'https://fathom.video/share/interna',
      scheduled_start_time: '2026-09-10T10:00:00.000Z',
      calendar_invitees: [{ email: 'equipo@empresa.test', is_external: false }],
    },
    { dominiosInternos: new Set(['empresa.test']) }
  )
  assert.equal(resultado.kind, 'a_revision_sin_candidatos')
  assert.equal(resultado.omitida, true)
  assert.match(resultado.razon, /internos/)
  assert.deepEqual(tablas, ['fathom_match_review'])
  assert.deepEqual(escrituras, [])
})
