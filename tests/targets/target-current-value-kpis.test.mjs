import test from 'node:test'
import assert from 'node:assert/strict'
import { targetCurrentValue } from '../../lib/analytics.ts'

const target = (metric_key) => ({
  metric_key,
  scope_type: 'tenant',
  scope_user_id: null,
  period_start: '2026-09-01',
  period_end: '2026-09-30',
  period_type: 'monthly',
})

const data = {
  sales: [
    {
      id: 's1',
      status: 'active',
      gross_amount: 1000,
      sale_date: '2026-09-10',
      closer_id: 'u1',
      contact_id: 'c1',
      payment_plan_payments: 1,
    },
    {
      id: 's2',
      status: 'active',
      gross_amount: 1000,
      sale_date: '2026-09-11',
      closer_id: 'u1',
      contact_id: 'c2',
      payment_plan_payments: 6,
    },
    {
      id: 's3',
      status: 'active',
      gross_amount: 5000,
      sale_date: '2026-08-01',
      closer_id: 'u1',
      payment_plan_payments: 1,
    },
  ],
  collections: [
    { sale_id: 's1', status: 'collected', gross_amount: 500, collected_at: '2026-09-10' },
    { sale_id: 's2', status: 'pending', gross_amount: 1000, collected_at: '2026-09-11' },
  ],
  appointments: [
    {
      id: 'a1',
      status: 'show',
      offered: true,
      setter_id: 'u1',
      closer_id: 'u1',
      contact_id: 'c1',
      appointment_datetime: '2026-09-10T12:00:00Z',
    },
    {
      id: 'a2',
      status: 'show',
      offered: false,
      setter_id: 'u1',
      closer_id: 'u1',
      contact_id: 'c2',
      appointment_datetime: '2026-09-11T12:00:00Z',
    },
    {
      id: 'a3',
      status: 'show',
      offered: true,
      setter_id: 'u1',
      closer_id: 'u1',
      contact_id: 'c1',
      appointment_datetime: '2026-08-10T12:00:00Z',
    },
  ],
  contacts: [
    {
      id: 'c1',
      lead_status: 'registrado',
      first_seen_at: '2026-09-10T10:00:00Z',
      first_contact_at: '2026-09-10T10:05:00Z',
      created_at: '2026-09-10T10:00:00Z',
    },
    {
      id: 'c2',
      lead_status: 'registrado',
      first_seen_at: '2026-09-11T10:00:00Z',
      first_contact_at: null,
      created_at: '2026-09-11T10:00:00Z',
    },
    {
      id: 'c3',
      lead_status: 'registrado',
      first_seen_at: '2026-07-01T10:00:00Z',
      first_contact_at: null,
      created_at: '2026-07-01T10:00:00Z',
    },
  ],
}

test('targetCurrentValue mide las claves nuevas de KPI de venta en la ventana móvil', () => {
  const today = '2026-09-10'
  assert.equal(targetCurrentValue(target('offers_made_pct'), data, today), 50)
  assert.equal(targetCurrentValue(target('pif_rate'), data, today), 50)
  assert.equal(targetCurrentValue(target('cash_collection_ratio'), data, today), 25)
  assert.equal(targetCurrentValue(target('aov'), data, today), 1000)
  assert.equal(targetCurrentValue(target('contact_rate'), data, today), 50)
  assert.equal(targetCurrentValue(target('speed_to_lead'), data, today), 5)
  assert.equal(targetCurrentValue(target('booking_rate'), data, today), 100)
})

test('targetCurrentValue devuelve null si la métrica nueva no se puede medir', () => {
  const empty = { sales: [], collections: [], appointments: [], contacts: [] }
  assert.equal(targetCurrentValue(target('aov'), empty, '2026-09-10'), null)
  assert.equal(
    targetCurrentValue(target('contact_rate'), { sales: [], collections: [], appointments: [] }, '2026-09-10'),
    null
  )
})

test('targetCurrentValue conserva las claves clásicas y respeta el ámbito por usuario', () => {
  const today = '2026-09-10'
  assert.equal(targetCurrentValue(target('revenue'), data, today), 2000)
  assert.equal(targetCurrentValue(target('sales_count'), data, today), 2)
  assert.equal(targetCurrentValue(target('cash_collected'), data, today), 500)
  const userTarget = { ...target('aov'), scope_type: 'user', scope_user_id: 'u2' }
  assert.equal(targetCurrentValue(userTarget, data, today), null)
})
