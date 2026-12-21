import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { importeAtrasado, ventasConCobroAtrasado } from '../lib/commissions/retencion-morosidad.ts'

// RETENCIÓN POR MOROSIDAD (decisión de Alex, 21-dic-2026, tras revisar WDC): el cron aprueba solo
// toda comisión `pending` al cerrarse la ventana de devolución, sin mirar si el cliente va al
// corriente. La comisión de una COLABORADORA se retiene (sigue `pending`, no se borra ni se
// cancela) mientras su venta tenga cobro atrasado.
//
// "Atrasado" se calcula desde CAJA, no desde el estado de `sale_expected_installments`: ese estado
// no es fiable (los cobros de Stripe casi nunca se enlazan a su cuota, así que una venta pagada
// entera sigue con la cuota en `overdue`). Atrasado = precio − cobrado − cuotas aún por vencer.

// ── Función pura ─────────────────────────────────────────────────────────────────────────────
test('venta pagada entera NO está atrasada aunque su cuota siga marcada overdue', () => {
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 1997, futuro: 0, conCalendario: true }), 0)
})

test('primera cuota cobrada y segunda vencida sin pagar: atrasado = lo que falta', () => {
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 998.5, futuro: 0, conCalendario: true }), 998.5)
})

test('plan al día: lo que falta son cuotas futuras, no atraso', () => {
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 634.1, futuro: 1363.3, conCalendario: true }), 0)
})

test('tolerancia de céntimos/redondeo de Stripe: no retiene por menos de 1 €', () => {
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 1996.4, futuro: 0, conCalendario: true }), 0)
  assert.ok(importeAtrasado({ precio: 1997, cobrado: 1990, futuro: 0, conCalendario: true }) > 0)
})

test('SIN calendario de cuotas no se puede saber si va atrasada: no se retiene (p. ej. suscripción mensual)', () => {
  // Cobrado 828,80 de 1997 y ninguna cuota registrada: puede estar pagando mes a mes por Stripe y ir al día.
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 828.8, futuro: 0, conCalendario: false }), 0)
})

test('sobrecobro nunca da atraso negativo', () => {
  assert.equal(importeAtrasado({ precio: 1997, cobrado: 2047, futuro: 0, conCalendario: true }), 0)
})

// ── Lectura: filtra por tenant, comprueba errores, solo cobros collected y cuotas no canceladas ──
function fakeSb(tablas, registro = []) {
  const from = (nombre) => {
    const t = tablas[nombre]
    const filtros = []
    const b = {
      select: (cols) => (registro.push({ tabla: nombre, select: cols }), b),
      eq: (c, v) => (filtros.push([c, v]), registro.push({ tabla: nombre, eq: [c, v] }), b),
      neq: (c, v) => (registro.push({ tabla: nombre, neq: [c, v] }), b),
      gte: (c, v) => (registro.push({ tabla: nombre, gte: [c, v] }), b),
      in: (c, v) => (registro.push({ tabla: nombre, in: [c, v.length] }), b),
      then: (res) => res(t.error ? { data: null, error: { message: t.error } } : { data: t.rows ?? [], error: null }),
    }
    return b
  }
  return { from }
}

test('detecta solo las ventas atrasadas y consulta todo con tenant_id', async () => {
  const registro = []
  const sb = fakeSb(
    {
      sales: {
        rows: [
          { id: 'sonia', gross_amount: 1997 },
          { id: 'cristal', gross_amount: 1997 },
          { id: 'michelle', gross_amount: 1997 },
          // sinplan: 828,80 de 1997 pero SIN calendario de cuotas (paga por suscripción): no se puede afirmar atraso.
          { id: 'sinplan', gross_amount: 1997 },
        ],
      },
      collections: {
        rows: [
          { sale_id: 'sonia', gross_amount: 998.5 },
          { sale_id: 'cristal', gross_amount: 998.5 },
          { sale_id: 'cristal', gross_amount: 998.5 },
          { sale_id: 'michelle', gross_amount: 634.1 },
          { sale_id: 'sinplan', gross_amount: 828.8 },
        ],
      },
      sale_expected_installments: {
        rows: [
          // sonia: 2ª cuota vencida y sin pagar. cristal: cuota vencida pero la venta está pagada entera.
          { sale_id: 'sonia', expected_gross_amount: 998.5, due_date: '2026-12-05' },
          { sale_id: 'cristal', expected_gross_amount: 998.5, due_date: '2026-11-12' },
          // michelle: plan al día, el resto son cuotas futuras.
          { sale_id: 'michelle', expected_gross_amount: 1363.3, due_date: '2027-01-25' },
        ],
      },
    },
    registro
  )
  const atrasadas = await ventasConCobroAtrasado(sb, 't1', ['sonia', 'cristal', 'michelle', 'sinplan'], '2026-12-21')
  assert.deepEqual([...atrasadas], ['sonia'])
  for (const tabla of ['sales', 'collections', 'sale_expected_installments']) {
    assert.ok(
      registro.some((r) => r.tabla === tabla && r.eq?.[0] === 'tenant_id' && r.eq?.[1] === 't1'),
      `${tabla} debe filtrarse por tenant_id`
    )
  }
  assert.ok(registro.some((r) => r.tabla === 'collections' && r.eq?.[0] === 'status' && r.eq?.[1] === 'collected'))
  assert.ok(
    registro.some(
      (r) => r.tabla === 'sale_expected_installments' && r.neq?.[0] === 'status' && r.neq?.[1] === 'cancelled'
    )
  )
})

test('sin ventas no consulta nada', async () => {
  const registro = []
  const r = await ventasConCobroAtrasado(fakeSb({}, registro), 't1', [], '2026-12-21')
  assert.equal(r.size, 0)
  assert.equal(registro.length, 0)
})

for (const tabla of ['sales', 'collections', 'sale_expected_installments']) {
  test(`un fallo de lectura en ${tabla} se propaga: nunca se lee como "no hay atraso"`, async () => {
    const tablas = { sales: { rows: [] }, collections: { rows: [] }, sale_expected_installments: { rows: [] } }
    tablas[tabla] = { error: 'boom' }
    await assert.rejects(() => ventasConCobroAtrasado(fakeSb(tablas), 't1', ['v1'], '2026-12-21'), /boom/)
  })
}

// ── Cableado en el cron (estilo de la casa: invariantes sobre el código sin comentarios) ─────────
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const limpiar = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
const cron = limpiar(readFileSync(join(root, 'app/api/[tenant]/evergreen/cron/reminders/route.ts'), 'utf8'))

test('el cron usa la retención y solo la aplica a colaboradoras de ventas atrasadas', () => {
  assert.match(cron, /ventasConCobroAtrasado\(/)
  assert.match(cron, /participant_type\s*===\s*['"]collaborator['"]/)
  assert.match(cron, /retainedCommissions/)
})

test('lo que no es colaboradora se sigue aprobando como antes (la retención no le afecta)', () => {
  assert.match(cron, /participant_type\s*!==\s*['"]collaborator['"]\s*\|\|\s*!atrasadas\.has\(/)
})
