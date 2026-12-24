import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cuotasDeMorosidad,
  diasDeRetraso,
  enLista,
  entradasPorMes,
  pasoReclamacion,
  porPersona,
  resumenCartera,
  situacionDeVenta,
} from '../lib/payments/cartera.ts'

const hoy = '2026-12-24'
const cuota = (n, due_date, status = 'pending') => ({
  id: `q${n}`,
  installment_number: n,
  due_date,
  expected_gross_amount: 500,
  status,
})
const cobro = (gross_amount) => ({ gross_amount, status: 'collected' })
const situacion = (precio, cobros, cuotas, reservaAbierta = false) =>
  situacionDeVenta({ precio, cobros, cuotas, reservaAbierta, hoy })
const venta = (id, contactId, s, extra = {}) => ({
  id,
  contactId,
  producto: 'P',
  precio: 0,
  cobradoPorMes: {},
  ...s,
  ...extra,
})

test('cobrado + vencido + por vencer + sin cuota cuadra siempre con el precio', () => {
  const s = situacion(2000, [cobro(500)], [cuota(1, '2026-12-05', 'overdue'), cuota(2, '2027-01-05')])
  // 1.000 € de entrada, solo entraron 500: el resto no lo reclama ninguna cuota.
  assert.deepEqual([s.cobrado, s.vencido, s.porVencer, s.sinCuota], [500, 500, 500, 500])
  assert.equal(s.cobrado + s.vencido + s.porVencer + s.sinCuota, 2000)
  assert.deepEqual(s.tramos, ['sin_cuota', 'vencido', 'pendiente'])
})

test('falta dinero y no hay cuotas: «falta», nunca «completado»', () => {
  assert.equal(situacion(1000, [cobro(500)], []).etapa, 'falta')
  assert.equal(situacion(1000, [cobro(1000)], []).etapa, 'completado')
})

test('una cuota marcada vencida con el dinero dentro no es impago', () => {
  const s = situacion(1000, [cobro(500), cobro(500)], [cuota(1, '2026-12-05', 'overdue')])
  assert.equal(s.etapa, 'completado')
  assert.equal(s.cuotas[0].estado, 'sin_enlazar')
  assert.equal(s.proxima, null)
})

test('una reserva abierta es reserva aunque falte dinero, y no suma en lo vendido (D8)', () => {
  const reserva = venta('v1', 'c1', situacion(100, [cobro(100)], [], true), { precio: 100 })
  const real = venta('v2', 'c2', situacion(1000, [cobro(400)], []), { precio: 1000 })
  assert.equal(reserva.etapa, 'reserva')
  assert.deepEqual(resumenCartera([reserva, real]), {
    ventas: 1,
    vendido: 1000,
    cobrado: 400,
    vencido: 0,
    porVencer: 0,
    sinCuota: 600,
  })
})

test('por persona junta sus ventas y manda la que está en impago', () => {
  const pagada = venta('v1', 'c1', situacion(500, [cobro(500)], []), { precio: 500 })
  const mora = venta('v2', 'c1', situacion(500, [], [cuota(1, '2026-12-01', 'overdue')]), { precio: 500 })
  const [p, ...resto] = porPersona([pagada, mora])
  assert.equal(resto.length, 0)
  assert.deepEqual([p.etapa, p.precio, p.cobrado, p.vencido, p.ventas], ['impago', 1000, 500, 500, 2])
})

test('las ventas sin contacto no se funden en una misma persona', () => {
  const s = situacion(500, [], [])
  assert.equal(porPersona([venta('a', null, s), venta('b', null, s)]).length, 2)
})

test('qué toca según los días de retraso, con los bordes', () => {
  const toca = (d) => pasoReclamacion(d)?.key ?? null
  assert.deepEqual([-8, -7, -1, 0, 1, 3, 4, 6, 7, 9, 10, 11, 30, 31].map(toca), [
    null,
    'recordatorio',
    'recordatorio',
    'aviso',
    'amistoso',
    'amistoso',
    'formal',
    'formal',
    'suspension',
    'suspension',
    'accesos',
    'expediente',
    'expediente',
    'legal',
  ])
  assert.equal(diasDeRetraso('2026-12-05', hoy), 19)
  assert.equal(diasDeRetraso('2027-01-01', hoy), -8)
})

test('entradas por mes: cruza el año y separa cobrado, vencido y previsto', () => {
  const v = venta('v', 'c', situacion(1000, [], [cuota(1, '2026-12-05', 'overdue'), cuota(2, '2027-01-05')]), {
    cobradoPorMes: { '2026-11': 300 },
  })
  const m = entradasPorMes([v], hoy)
  assert.deepEqual(
    m.map((x) => x.ym),
    ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']
  )
  assert.deepEqual([m[2].cobrado, m[3].vencido, m[4].previsto], [300, 500, 500])
})

test('Morosidad: lo vencido no depende del mes, lo pagado sin enlazar no se reclama y la financiera va aparte', () => {
  const debe = venta(
    'v1',
    'c1',
    situacion(1500, [], [cuota(1, '2026-08-01', 'overdue'), cuota(2, '2026-12-28'), cuota(3, '2027-02-01')]),
    {
      morosas: ['q1'],
      vigiladas: [{ id: 'm1', numero: 1, vence: '2026-12-01', importe: 90, vencida: true }],
    }
  )
  const pagada = venta('v2', 'c2', situacion(500, [cobro(500)], [{ ...cuota(1, '2026-12-05', 'overdue'), id: 'p1' }]), {
    morosas: [],
    vigiladas: [],
  })
  const filas = cuotasDeMorosidad([pagada, debe], hoy)
  const ids = (l) => filas.filter((q) => enLista(q, l, hoy)).map((q) => q.id)
  assert.deepEqual(ids('vencidas'), ['q1', 'm1'])
  assert.deepEqual(ids('hoy'), ['q1', 'q2'])
  assert.deepEqual(ids('mes'), ['q2'])
  assert.deepEqual(ids('proximas'), ['q3'])
  assert.deepEqual(ids('sin_enlazar'), ['p1'])
  assert.equal(filas.find((q) => q.id === 'm1').paso, null)
  assert.equal(filas.find((q) => q.id === 'q1').morosa, true)
})
