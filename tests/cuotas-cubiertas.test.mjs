import assert from 'node:assert/strict'
import test from 'node:test'

import { estadoRealDeCuotas } from '../lib/sales/cuotas-cubiertas.ts'

const hoy = '2026-12-24'
const q = (n, due_date, status = 'overdue', extra = {}) => ({
  id: `q${n}`,
  installment_number: n,
  due_date,
  expected_gross_amount: 500,
  status,
  ...extra,
})
const cobro = (gross_amount, expected_installment_id = null, status = 'collected') => ({
  gross_amount,
  expected_installment_id,
  status,
})
const ver = (precio, cobros, cuotas) =>
  Object.fromEntries(
    [...estadoRealDeCuotas({ precio, cobros, cuotas, hoy })].map(([k, v]) => [k, `${v.estado}:${v.falta}`])
  )

test('venta pagada entera con cobros sin enlazar: ninguna cuota vencida', () => {
  const r = ver(1500, [cobro(500), cobro(500), cobro(500)], [q(1, '2026-11-09'), q(2, '2026-12-09')])
  assert.deepEqual(r, { q1: 'sin_enlazar:0', q2: 'sin_enlazar:0' })
})

test('solo pagó la entrada: la cuota vencida es un impago de verdad', () => {
  assert.deepEqual(ver(1000, [cobro(500)], [q(1, '2026-12-05')]), { q1: 'vencida:500' })
})

test('el dinero cubre la cuota más antigua aunque lleguen desordenadas', () => {
  const r = ver(1500, [cobro(500), cobro(500)], [q(2, '2026-12-05'), q(1, '2026-11-05')])
  assert.deepEqual(r, { q1: 'sin_enlazar:0', q2: 'vencida:500' })
})

test('un pago parcial descuenta de lo que falta, sin dar la cuota por pagada', () => {
  assert.deepEqual(ver(1000, [cobro(500), cobro(200)], [q(1, '2026-12-05')]), { q1: 'vencida:300' })
})

test('un cobro enlazado se queda en su cuota y no paga la anterior', () => {
  const r = ver(1000, [cobro(500, 'q2')], [q(1, '2026-11-05'), q(2, '2026-12-05')])
  assert.deepEqual(r, { q1: 'vencida:500', q2: 'cobrada:0' })
})

test('una cuota marcada cobrada sin cobro enlazado no deja que el mismo dinero pague otra', () => {
  const r = ver(1000, [cobro(500)], [q(1, '2026-11-05', 'collected'), q(2, '2026-12-05')])
  assert.deepEqual(r, { q1: 'cobrada:0', q2: 'vencida:500' })
})

test('un cobro en disputa o revertido no paga nada', () => {
  const r = ver(500, [cobro(500, null, 'disputed'), cobro(500, null, 'reversed')], [q(1, '2026-12-05')])
  assert.deepEqual(r, { q1: 'vencida:500' })
})

test('vence hoy: pendiente; ayer: vencida aunque el proceso nocturno no la haya marcado', () => {
  const r = ver(1000, [], [q(1, '2026-12-23', 'pending'), q(2, hoy, 'pending')])
  assert.deepEqual(r, { q1: 'vencida:500', q2: 'pendiente:500' })
})

test('canceladas y monitorización de la financiera quedan fuera', () => {
  const r = ver(500, [], [q(1, '2026-11-05', 'cancelled'), q(2, '2026-11-05', 'overdue', { is_monitoring: true })])
  assert.deepEqual(r, {})
})

test('un euro de diferencia por redondeo no es impago', () => {
  assert.deepEqual(ver(1000, [cobro(500), cobro(499.2)], [q(1, '2026-12-05')]), { q1: 'sin_enlazar:0' })
})
