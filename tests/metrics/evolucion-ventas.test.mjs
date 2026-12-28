import test from 'node:test'
import assert from 'node:assert/strict'
import { agrupacionDe, medirTodo, serieEvolucion, VOLUMENES } from '../../lib/metrics/evolucion-ventas.ts'

const ahora = new Date('2026-09-28T12:00:00Z')
const cita = (id, dia, status, offered = null) => ({
  id,
  contact_id: `c${id}`,
  status,
  offered,
  appointment_datetime: `2026-09-${dia}T10:00:00Z`,
})
const filas = {
  citas: [
    cita('1', '01', 'show', true),
    cita('2', '02', 'no_show'),
    cita('3', '15', 'show', false),
    cita('4', '16', 'cancelled'),
    cita('5', '30', 'scheduled'),
  ],
  ventas: [
    { id: 'v', contact_id: 'c1', closer_id: 'x', status: 'active', gross_amount: 1000, sale_date: '2026-09-03' },
  ],
  cobros: [{ status: 'collected', gross_amount: 400, collected_at: '2026-09-05T10:00:00Z' }],
  contactos: [],
}
const mes = { desde: '2026-09-01', hasta: '2026-09-30' }

test('los volúmenes de la gráfica suman exactamente la cifra del periodo', () => {
  const total = medirTodo(filas, ahora)
  for (const m of VOLUMENES) {
    const suma = serieEvolucion(filas, m, mes, ahora).puntos.reduce((n, p) => n + p.value, 0)
    assert.equal(suma, total[m], m)
  }
  assert.equal(total.cash, 400)
})

test('los días sin actividad son cero y lo que aún no ha pasado no se pinta', () => {
  assert.equal(serieEvolucion(filas, 'agendas', mes, ahora).puntos.length, 30)
  const ventas = serieEvolucion(filas, 'ventas', mes, ahora).puntos
  assert.equal(ventas.length, 28)
  assert.equal(ventas[9].value, 0)
})

test('una tasa se agrupa por semana, y una semana sin citas es un hueco, no un 0 %', () => {
  const { agrupacion, puntos } = serieEvolucion(filas, 'asistencia', mes, ahora)
  assert.equal(agrupacion, 'semana')
  assert.deepEqual(
    puntos.map((p) => p.value),
    [50, null, 100, null, null]
  )
  assert.equal(puntos[0].date, '2026-08-31') // lunes
})

test('la agrupación la decide el periodo', () => {
  assert.equal(agrupacionDe(31, false), 'día')
  assert.equal(agrupacionDe(90, false), 'semana')
  assert.equal(agrupacionDe(365, true), 'mes')
})
