// M-07: asistencia, no-show y cancelación, en cantidad y en %, por fuente y demás.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  agendasUnicas,
  desglosarResultado,
  fuenteDeAgenda,
  medirResultado,
  SIN_FUENTE,
} from '../../lib/metrics/resultado-agendas.ts'
import { buildPeriodFunnel } from '../../lib/metrics/period-funnel.ts'

const AHORA = new Date('2026-10-20T12:00:00Z')
let n = 0
const cita = (status, fuente = 'A', dia = '10') => ({
  id: `c${++n}`,
  contact_id: `p${n}`,
  status,
  fuente,
  appointment_datetime: `2026-10-${dia}T10:00:00Z`,
})
const citas = [
  cita('show'),
  cita('completed'),
  cita('show', 'B'),
  cita('no_show'),
  cita('cancelled'),
  cita('cancelled', 'B'),
  cita('rescheduled'), // cuenta en su nueva fecha
  cita('scheduled'), // pasada: sin marcar
  cita('confirmed', 'B', '25'), // futura: por celebrar
]

test('cantidades y porcentajes, cada uno sobre su base', () => {
  const r = medirResultado(citas, AHORA)
  assert.equal(r.agendas, 8)
  assert.deepEqual([r.asistidas, r.noPresentadas, r.canceladas, r.sinMarcar, r.porCelebrar], [3, 1, 2, 1, 1])
  assert.equal(r.pctAsistencia, 75)
  assert.equal(r.pctNoShow, 25)
  assert.equal(r.pctCancelacion, 25)
})

test('sin citas con resultado no hay porcentaje: nunca un 0 % inventado', () => {
  const r = medirResultado([cita('scheduled')], AHORA)
  assert.equal(r.pctAsistencia, null)
  assert.equal(r.pctNoShow, null)
})

test('la suma del desglose es el total, en todas las columnas', () => {
  const total = medirResultado(citas, AHORA)
  const filas = desglosarResultado(citas, (c) => c.fuente, AHORA)
  assert.deepEqual(
    filas.map((f) => f.clave),
    ['A', 'B']
  )
  for (const k of ['agendas', 'asistidas', 'noPresentadas', 'canceladas', 'sinMarcar', 'porCelebrar'])
    assert.equal(
      filas.reduce((a, f) => a + f[k], 0),
      total[k],
      k
    )
})

test('la misma llamada llegada por dos vías cuenta una vez, en Agendas y en Unit Economics', () => {
  const repetida = [
    { ...cita('cancelled'), contact_id: 'x' },
    { ...cita('show'), contact_id: 'x' },
  ]
  assert.deepEqual(
    agendasUnicas(repetida).map((c) => c.status),
    ['show']
  )
  const todas = [...citas, ...repetida]
  const funnel = buildPeriodFunnel([], todas, [], false, { from: null, to: null }, AHORA)
  assert.deepEqual(funnel.resultado, medirResultado(agendasUnicas(todas), AHORA))
})

test('la fuente se lee de la señal y no se supone', () => {
  const f = (utmSource, utmMedium, mas = {}) => fuenteDeAgenda({ utmSource, utmMedium, ...mas })
  assert.equal(f('ig', 'paid'), 'Meta Ads (pago)')
  assert.equal(f('fb', null), 'Meta Ads (pago)')
  assert.equal(f('120212345678901234', null), 'Meta Ads (pago)')
  assert.equal(f(null, null, { evidenciaAnuncio: true }), 'Meta Ads (pago)')
  assert.equal(f('google', 'cpc'), 'google (pago)')
  assert.equal(f('youtube', 'cpc'), 'YouTube (pago)')
  assert.equal(f('ig', 'bio'), 'Instagram orgánico')
  assert.equal(f('instagram-setting', null, { utmTerm: 'IA' }), 'IA Setting (Instagram)')
  assert.equal(f('direct', null), 'Directo')
  assert.equal(f('calendly', null), SIN_FUENTE) // quién creó la cita no es de dónde vino
  assert.equal(f(null, null), SIN_FUENTE)
})

test('cada venta cuenta en una sola cita asistida', async () => {
  const { citasConCompra } = await import('@/lib/metrics/resultado-agendas.ts')
  const cita = (id, contact_id, status, dia) => ({
    id,
    contact_id,
    status,
    appointment_datetime: `2026-12-${dia}T10:00:00Z`,
  })
  const citas = [
    cita('a1', 'a', 'show', '01'),
    cita('a2', 'a', 'show', '05'),
    cita('b1', 'b', 'no_show', '02'),
    cita('c1', 'c', 'show', '03'),
  ]
  const ids = (ventas) => [...citasConCompra(citas, ventas)].sort()
  assert.deepEqual(ids([{ contact_id: 'a' }]), ['a2'])
  assert.deepEqual(ids([{ contact_id: 'a', appointment_id: 'a1' }]), ['a1'])
  assert.deepEqual(ids([{ contact_id: 'b' }, { contact_id: 'c' }]), ['c1'])
})
