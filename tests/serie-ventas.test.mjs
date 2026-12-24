import assert from 'node:assert/strict'
import test from 'node:test'

import { serieVentas } from '../lib/sales/serie-ventas.ts'

const total = (s) => s.puntos.reduce((t, p) => t + p.importe, 0)

test('un mes: un punto por día, con los días sin ventas a cero', () => {
  const s = serieVentas(
    [
      { fecha: '2026-12-03', importe: 500 },
      { fecha: '2026-12-03', importe: 200 },
    ],
    '2026-12-01',
    '2026-12-05'
  )
  assert.equal(s.porMes, false)
  assert.deepEqual(
    s.puntos.map((p) => p.importe),
    [0, 0, 700, 0, 0]
  )
  assert.equal(s.puntos[2].ventas, 2)
})

test('más de dos meses: un punto por mes, cruzando el año', () => {
  const s = serieVentas(
    [
      { fecha: '2026-11-30', importe: 100 },
      { fecha: '2027-01-02', importe: 50 },
    ],
    null,
    '2027-02-10'
  )
  assert.equal(s.porMes, true)
  assert.deepEqual(
    s.puntos.map((p) => p.clave),
    ['2026-11', '2026-12', '2027-01', '2027-02']
  )
  assert.equal(total(s), 150)
})

test('una venta fechada después de hoy sigue sumando', () => {
  const s = serieVentas([{ fecha: '2026-12-28', importe: 90 }], '2026-12-01', '2026-12-24')
  assert.equal(total(s), 90)
})

test('sin ventas no se rompe', () => {
  assert.equal(serieVentas([], null, '2026-12-24').puntos.length, 1)
})
