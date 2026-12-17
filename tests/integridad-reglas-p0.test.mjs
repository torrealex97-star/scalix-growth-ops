// Reglas P0 del plan de tracking de ventas: venta sin pago, cuota vencida sin cobrar y suscripción que deja de cobrar
// antes de la última cuota (la que perdía unos 4.000 € en cuotas). Puras: el reloj y los datos entran por parámetro.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { auditarIntegridad } from '../lib/finance/integrityAudit.ts'
import { finDeCobro, normalizarSuscripcion } from '../lib/finance/stripeSubscriptions.ts'

const HOY = '2026-12-17'
const base = { hoy: HOY, cobros: [], pagos: [], cuotas: [], ventas: [], refundCobroIds: new Set() }
const venta = (extra = {}) => ({
  id: 'v1',
  contact_id: 'c1',
  status: 'active',
  gross_amount: 1500,
  method: 'stripe',
  created_at: '2026-12-01T10:00:00Z',
  ...extra,
})
const cobro = (extra = {}) => ({
  id: 'k1',
  sale_id: 'v1',
  gross_amount: 500,
  collected_at: '2026-12-02T10:00:00Z',
  status: 'collected',
  payment_reference: 'pi_1',
  processing_fee: 0,
  ...extra,
})
const cuota = (n, due, extra = {}) => ({
  id: `q${n}`,
  sale_id: 'v1',
  due_date: due,
  expected_gross_amount: 500,
  status: 'pending',
  ...extra,
})
const tipos = (h) => h.map((x) => x.tipo)

test('venta sin pago: activa, de hace más de 3 días y sin ningún cobro cobrado', () => {
  const h = auditarIntegridad({ ...base, ventas: [venta()] })
  assert.deepEqual(tipos(h), ['venta_sin_pago'])
})

test('venta sin pago: no salta si tiene un cobro, es de hace menos de 3 días, es una reserva o está anulada', () => {
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()] })), [])
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [venta({ created_at: '2026-12-16T10:00:00Z' })] })), [])
  // MONEY D8: una reserva no es venta ni se espera su cobro completo.
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [venta({ method: 'reserva' })] })), [])
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [venta({ status: 'cancelled' })] })), [])
})

test('venta sin pago: una venta anterior a la ventana de cobros leída no se juzga (sus cobros no se ven)', () => {
  const vieja = venta({ created_at: '2026-06-01T10:00:00Z' })
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [vieja], desdeVentana: '2026-08-19T00:00:00Z' })), [])
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [vieja] })), ['venta_sin_pago'], 'sin ventana, sí')
})

test('cuota vencida sin cobrar: más de 3 días vencida y sin cobro cerca', () => {
  const h = auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: [cuota(2, '2026-12-10')] })
  assert.deepEqual(tipos(h), ['cuota_vencida_sin_cobrar'])
})

test('cuota vencida sin cobrar: no salta con gracia, con cobro cercano (eso es otra regla) ni si vence en el futuro', () => {
  assert.deepEqual(
    tipos(auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: [cuota(2, '2026-12-15')] })),
    []
  )
  assert.deepEqual(
    tipos(auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: [cuota(2, '2027-01-10')] })),
    []
  )
  const conCobro = cobro({ id: 'k2', collected_at: '2026-12-10T09:00:00Z', payment_reference: 'pi_2' })
  const h = auditarIntegridad({
    ...base,
    ventas: [venta()],
    cobros: [cobro(), conCobro],
    cuotas: [cuota(2, '2026-12-10')],
  })
  assert.ok(!tipos(h).includes('cuota_vencida_sin_cobrar'))
  assert.ok(tipos(h).includes('cuota_vencida_con_cobro'), 'la regla 4 sí lo ve: cobro sin enlazar')
})

const sub = (extra = {}) => ({
  id: 'sub_1',
  contactId: 'c1',
  status: 'active',
  cancelAt: '2027-01-15T00:00:00Z',
  ...extra,
})
const plan3 = [cuota(1, '2026-12-15'), cuota(2, '2027-01-15'), cuota(3, '2027-02-15')]

test('suscripción que termina antes: la última cuota vence después del fin y no se cobraría', () => {
  const h = auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: plan3, suscripciones: [sub()] })
  const f = h.find((x) => x.tipo === 'suscripcion_termina_antes')
  assert.ok(f, 'hay hallazgo')
  assert.equal(f.ref, 'sub_1')
  assert.match(f.detalle, /2 cuotas \(1000 €\)/, 'las cuotas 2 y 3 se perderían (vencen en el fin o después)')
  assert.match(f.detalle, /2027-02-15/)
})

test('suscripción que termina antes: no salta si cubre todas las cuotas, si no tiene fin o si ya no está viva', () => {
  const ok = (s) =>
    tipos(
      auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: plan3, suscripciones: [s] })
    ).includes('suscripcion_termina_antes')
  assert.equal(ok(sub({ cancelAt: '2027-03-15T00:00:00Z' })), false, 'termina después de la última cuota')
  assert.equal(ok(sub({ cancelAt: null })), false)
  assert.equal(ok(sub({ status: 'canceled' })), false)
  assert.equal(ok(sub({ contactId: null })), false, 'sin contacto no se puede cruzar con una venta')
  assert.equal(ok(sub({ contactId: 'otro' })), false, 'cuotas de otro contacto no cuentan')
})

test('suscripción que termina antes: sin suscripciones leídas no se evalúa (no inventa nada)', () => {
  assert.deepEqual(tipos(auditarIntegridad({ ...base, ventas: [venta()], cobros: [cobro()], cuotas: plan3 })), [])
})

test('fin de cobro de Stripe: fin programado, cierre del periodo si se cancela al final, o el fin ya ocurrido', () => {
  const t = (iso) => Math.floor(Date.parse(iso) / 1000)
  assert.equal(
    finDeCobro({ id: 's', status: 'active', customer: 'cus_1', cancel_at: t('2027-01-15T00:00:00Z') }),
    '2027-01-15T00:00:00.000Z'
  )
  assert.equal(
    finDeCobro({
      id: 's',
      status: 'active',
      customer: 'cus_1',
      cancel_at_period_end: true,
      current_period_end: t('2027-01-10T00:00:00Z'),
    }),
    '2027-01-10T00:00:00.000Z'
  )
  assert.equal(
    finDeCobro({ id: 's', status: 'canceled', customer: 'cus_1', ended_at: t('2026-12-01T00:00:00Z') }),
    '2026-12-01T00:00:00.000Z'
  )
  assert.equal(finDeCobro({ id: 's', status: 'active', customer: 'cus_1' }), null)
  assert.equal(
    normalizarSuscripcion({ id: 's', status: 'active', customer: { id: 'cus_9' } }).stripeCustomerId,
    'cus_9'
  )
})

test('la ruta de integridad lee las suscripciones sin romper la auditoría si Stripe falla', () => {
  const ruta = readFileSync('lib/finance/integrityLoad.ts', 'utf8')
  const endpoint = readFileSync('app/api/[tenant]/evergreen/finanzas/integridad/route.ts', 'utf8')
  assert.match(endpoint, /cargarAuditoria\(/, 'la ruta usa el cargador compartido')
  assert.match(ruta, /leerSuscripciones\(/)
  assert.match(ruta, /avisos\.push\(/, 'un fallo de Stripe se declara en `avisos`, no tumba la auditoría')
  assert.match(ruta, /desdeVentana: desde/)
  assert.match(ruta, /\.eq\('tenant_id', t\)/, 'filtra por subcuenta')
})
