import assert from 'node:assert/strict'
import test from 'node:test'
import { resumirCoberturaMensual, UMBRAL_COBERTURA_BAJA } from '../lib/fathom/cobertura.ts'
import { retryAfterMs } from '../lib/fathom/meetings.ts'

test('la cobertura mensual separa citas pasadas con Fathom de las que no tienen evidencia', () => {
  const ahora = new Date('2026-12-22T12:00:00Z')
  const r = resumirCoberturaMensual(
    [
      {
        appointment_datetime: '2026-12-10T10:00:00Z',
        fathom_meeting_id: 'https://fathom.video/share/a',
        recording_url: 'https://fathom.video/share/a',
        transcript: 'hola',
        status: 'show',
      },
      {
        appointment_datetime: '2026-12-11T10:00:00Z',
        fathom_meeting_id: null,
        recording_url: null,
        transcript: null,
        status: 'no_show',
      },
      {
        appointment_datetime: '2026-12-12T10:00:00Z',
        fathom_meeting_id: null,
        recording_url: null,
        transcript: null,
        status: 'scheduled',
      },
      {
        appointment_datetime: '2026-12-30T10:00:00Z',
        fathom_meeting_id: null,
        recording_url: null,
        transcript: null,
        status: 'scheduled',
      },
      {
        appointment_datetime: '2026-11-05T10:00:00Z',
        fathom_meeting_id: 'https://fathom.video/share/b',
        recording_url: 'https://fathom.video/share/b',
        transcript: 'hola',
        status: 'show',
      },
      {
        appointment_datetime: '2025-01-01T10:00:00Z',
        fathom_meeting_id: 'fuera-de-rango',
        status: 'show',
      },
    ],
    { ahora, meses: 2 }
  )

  const dic = r.meses.find((m) => m.mes === '2026-12')
  const nov = r.meses.find((m) => m.mes === '2026-11')
  assert.ok(dic && nov)
  // Diciembre: 4 citas en total, 3 ya pasadas (la del 30 aún no ocurre).
  assert.equal(dic.total, 4)
  assert.equal(dic.pasadas, 3)
  assert.equal(dic.conFathom, 1)
  assert.equal(dic.conGrabacion, 1)
  assert.equal(dic.conTranscripcion, 1)
  assert.equal(dic.asistieron, 1)
  assert.equal(dic.noAsistieron, 1)
  assert.equal(dic.sinResolver, 1)
  assert.equal(dic.coberturaPct, 33)
  assert.equal(dic.coberturaBaja, true)
  assert.equal(nov.pasadas, 1)
  assert.equal(nov.coberturaPct, 100)
  assert.equal(nov.coberturaBaja, false)
  assert.equal(r.total.pasadas, 4)
  assert.equal(r.total.conFathom, 2)
  assert.equal(r.total.coberturaPct, 50)
  assert.equal(r.umbral, UMBRAL_COBERTURA_BAJA)
  // La cita fuera de los dos meses pedidos no contamina el total.
  assert.equal(r.meses.length, 2)
})

test('Retry-After acepta segundos y fecha HTTP, y rechaza basura', () => {
  const now = Date.parse('2026-12-22T12:00:00Z')
  assert.equal(retryAfterMs('12', now), 12_000)
  assert.equal(retryAfterMs('1.5', now), 1_500)
  assert.equal(retryAfterMs('Tue, 22 Dec 2026 12:00:05 GMT', now), 5_000)
  assert.equal(retryAfterMs('0', now), 0)
  assert.equal(retryAfterMs('', now), null)
  assert.equal(retryAfterMs('no-es-fecha', now), null)
  assert.equal(retryAfterMs(null, now), null)
})
