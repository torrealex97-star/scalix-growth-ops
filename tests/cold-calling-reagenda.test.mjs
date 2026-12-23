import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { elegirCita, leerCitasDeContactos, puedeReagendarCitaColdCalling } from '../lib/cold-calling/reagenda.ts'
import { sbMemoria } from './fixtures/sb-memoria.mjs'

const T = 'tenant-a'
const AHORA = Date.parse('2026-12-22T10:00:00Z')
const cita = (id, contactId, at, extra = {}) => ({
  id,
  tenant_id: T,
  contact_id: contactId,
  appointment_datetime: at,
  status: 'scheduled',
  duration_minutes: 30,
  closer_id: 'closer-1',
  external_source: 'calendly',
  calendly_event_uuid: `evt-${id}`,
  ...extra,
})

test('elegirCita: prefiere la próxima cita activa; si no hay, la más reciente', () => {
  const filas = [
    cita('vieja', 'c1', '2026-12-20T09:00:00Z', { status: 'no_show' }),
    cita('lejana', 'c1', '2026-12-24T12:00:00Z'),
    cita('proxima', 'c1', '2026-12-23T09:00:00Z'),
    cita('reagendada', 'c1', '2026-12-23T08:00:00Z', { status: 'rescheduled' }),
  ]
  assert.equal(elegirCita(filas, AHORA)?.id, 'proxima')
  assert.equal(elegirCita([cita('pasada', 'c1', '2026-12-21T09:00:00Z', { status: 'no_show' })], AHORA)?.id, 'pasada')
  assert.equal(elegirCita([{ ...cita('sin-fecha', 'c1', null), appointment_datetime: null }], AHORA), null)
})

test('leerCitasDeContactos: solo del tenant, con la cita vigente por lead y el nombre del closer', async () => {
  const { sb } = sbMemoria({
    appointments: [
      cita('a1', 'contacto-1', '2026-12-23T09:00:00Z'),
      cita('a2', 'contacto-1', '2026-12-24T09:00:00Z', { status: 'cancelled' }),
      cita('b1', 'contacto-2', '2026-12-25T09:00:00Z', { external_source: 'app', calendly_event_uuid: null }),
      { ...cita('ajena', 'contacto-1', '2026-12-23T09:00:00Z'), tenant_id: 'otra' },
    ],
    users: [
      { id: 'closer-1', full_name: 'Clara Cierra' },
      { id: 'closer-2', full_name: 'Otro' },
    ],
  })
  // Con reloj fijo (AHORA): sin él, la prueba dependía del día real y dejaba de pasar en cuanto
  // la cita «futura» del fixture (23-dic 09:00Z) pasaba a ser pasada.
  const citas = await leerCitasDeContactos(sb, T, ['contacto-1', 'contacto-2', 'contacto-sin-cita'], AHORA)
  assert.equal(citas.get('contacto-1')?.id, 'a1')
  assert.equal(citas.get('contacto-1')?.closerName, 'Clara Cierra')
  assert.equal(citas.get('contacto-1')?.reservadaEnCalendly, true)
  assert.equal(citas.get('contacto-2')?.id, 'b1')
  assert.equal(citas.get('contacto-2')?.reservadaEnCalendly, false)
  assert.equal(citas.get('contacto-sin-cita'), undefined)
})

test('puedeReagendarCitaColdCalling: la caller solo sus leads; el manager, los de la cartera', async () => {
  const { sb } = sbMemoria({
    cold_calling_assignments: [
      { id: 'asg-ana', tenant_id: T, contact_id: 'contacto-ana', caller_id: 'ana' },
      { id: 'asg-bea', tenant_id: T, contact_id: 'contacto-bea', caller_id: 'bea' },
      { id: 'asg-otra', tenant_id: 'otra', contact_id: 'contacto-ajena', caller_id: 'ana' },
    ],
  })
  const apptAna = { contact_id: 'contacto-ana', cold_caller_id: null }
  const apptBea = { contact_id: 'contacto-bea', cold_caller_id: null }
  assert.equal(await puedeReagendarCitaColdCalling(sb, T, 'cold_caller', 'ana', apptAna), true)
  assert.equal(await puedeReagendarCitaColdCalling(sb, T, 'cold_caller', 'ana', apptBea), false)
  assert.equal(await puedeReagendarCitaColdCalling(sb, T, 'cold_calling_manager', 'jefa', apptBea), true)
  assert.equal(
    await puedeReagendarCitaColdCalling(sb, T, 'cold_calling_manager', 'jefa', {
      contact_id: 'contacto-sin-cartera',
      cold_caller_id: null,
    }),
    false
  )
  assert.equal(
    await puedeReagendarCitaColdCalling(sb, T, 'cold_caller', 'ana', {
      contact_id: 'contacto-sin-cartera',
      cold_caller_id: 'ana',
    }),
    true
  )
  assert.equal(await puedeReagendarCitaColdCalling(sb, T, 'closer', 'ana', apptAna), false)
})

test('la reagenda de cold calling reutiliza la canónica y la BD guarda la traza en una transacción', () => {
  const ruta = readFileSync('app/api/[tenant]/evergreen/appointments/reschedule/route.ts', 'utf8')
  const panel = readFileSync('app/[tenant]/llamadas/page.tsx', 'utf8')
  const componente = readFileSync('components/cold-calling/ReagendarCita.tsx', 'utf8')
  const sql = readFileSync('supabase/migrations/20261222140000_cold_calling_reagenda.sql', 'utf8')

  assert.match(ruta, /cold_calling_manager/)
  assert.match(ruta, /puedeReagendarCitaColdCalling/)
  assert.match(ruta, /rpc\('registrar_reagenda_cita'/)
  assert.match(componente, /\/appointments\/reschedule/)
  assert.match(componente, /calendly\/availability/)
  assert.match(panel, /ReagendarCita/)
  assert.doesNotMatch(panel, /cold-calling\/reagenda/)

  assert.match(sql, /ADD COLUMN IF NOT EXISTS rescheduled_from_datetime/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.registrar_reagenda_cita/)
  assert.match(sql, /FOR UPDATE/)
  assert.match(sql, /'action', 'reschedule'|'reschedule'/)
  assert.match(sql, /'appointment_datetime', v_old\.appointment_datetime/)
  assert.match(sql, /'status', v_old\.status/)
  assert.match(sql, /confirmed_at = NULL/)
  assert.match(sql, /'Cita reagendada: se reinicia la confirmación'/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.registrar_reagenda_cita[\s\S]*TO service_role;/)
})
