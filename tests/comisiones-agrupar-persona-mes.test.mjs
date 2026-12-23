import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

import {
  agruparPorPersonaYMes,
  claveFactura,
  indexarFacturas,
  mesDePagoDeFila,
} from '../lib/commissions/agrupar-persona-mes.ts'

// Lista de comisiones por PERSONA y MES: una fila por persona y mes de pago, con su factura y el desglose dentro.
// Placeholders neutros (Privacidad): ninguna persona ni tenant real.

const fila = (o) => ({
  id: o.id,
  user_id: o.user ?? 'u1',
  participant_type: o.tipo ?? 'setter',
  commission_amount: o.amount,
  direction: o.direction ?? 'positive',
  status: o.status ?? 'pending',
  liquidation_month: o.mes ?? '2026-12-01',
  created_at: '2026-11-02T10:00:00Z',
  users: { full_name: o.nombre ?? 'Persona A' },
})

test('un setter con varias ventas del mismo mes sale UNA vez, con el total y el desglose dentro', () => {
  const g = agruparPorPersonaYMes([
    fila({ id: 'a', amount: 9.2 }),
    fila({ id: 'b', amount: 7.85 }),
    fila({ id: 'c', amount: 9.25 }),
  ])
  assert.equal(g.length, 1)
  assert.equal(g[0].lineas.length, 3)
  assert.equal(g[0].total, 26.3)
  assert.equal(g[0].mes, '2026-12')
  assert.equal(g[0].mesGenerado, '2026-11', 'se genera el mes anterior al de pago')
})

test('meses distintos o personas distintas son filas distintas; el mes más reciente va primero', () => {
  const g = agruparPorPersonaYMes([
    fila({ id: 'a', amount: 10, mes: '2026-10-01' }),
    fila({ id: 'b', amount: 20, mes: '2026-12-01' }),
    fila({ id: 'c', amount: 5, mes: '2026-12-01', user: 'u2', nombre: 'Persona B' }),
  ])
  assert.deepEqual(
    g.map((x) => [x.mes, x.nombre]),
    [
      ['2026-12', 'Persona A'],
      ['2026-12', 'Persona B'],
      ['2026-10', 'Persona A'],
    ]
  )
})

test('las devoluciones (negativas) restan del total del mes', () => {
  const [g] = agruparPorPersonaYMes([
    fila({ id: 'a', amount: 30 }),
    fila({ id: 'b', amount: 10, direction: 'negative' }),
  ])
  assert.equal(g.total, 20)
})

test('estado del grupo: uniforme o «mixto»; aprobables = pendientes y liquidables = aprobadas', () => {
  const [g] = agruparPorPersonaYMes([
    fila({ id: 'a', amount: 1, status: 'pending' }),
    fila({ id: 'b', amount: 1, status: 'approved' }),
  ])
  assert.equal(g.estado, 'mixto')
  assert.deepEqual(g.aprobables, ['a'])
  assert.deepEqual(g.liquidables, ['b'])
  const [u] = agruparPorPersonaYMes([fila({ id: 'c', amount: 1, status: 'liquidated' })])
  assert.equal(u.estado, 'liquidated')
  assert.deepEqual([u.aprobables, u.liquidables], [[], []])
})

test('mes de pago: liquidation_month, o el de creación si falta, o vacío si no hay fecha legible', () => {
  assert.equal(mesDePagoDeFila({ liquidation_month: '2027-01-01', created_at: '2026-11-02T10:00:00Z' }), '2027-01')
  assert.equal(mesDePagoDeFila({ liquidation_month: null, created_at: '2026-11-02T10:00:00Z' }), '2026-11')
  assert.equal(mesDePagoDeFila({ liquidation_month: null, created_at: 'basura' }), '')
})

test('la factura de una fila es la del mes GENERADO (el anterior al de pago) y gana la última subida', () => {
  const idx = indexarFacturas([
    { user_id: 'u1', period_month: '2026-11-01', status: 'recibida', amount: 100, created_at: '2026-12-01T00:00:00Z' },
    { user_id: 'u1', period_month: '2026-11-01', status: 'pagada', amount: 110, created_at: '2026-12-05T00:00:00Z' },
    { user_id: 'u2', period_month: '2026-11-01', status: 'recibida', amount: 5 },
  ])
  assert.equal(idx.get(claveFactura('u1', '2026-11'))?.status, 'pagada')
  assert.equal(idx.get(claveFactura('u1', '2026-11'))?.amount, 110)
  assert.equal(idx.get(claveFactura('u1', '2026-12')), undefined)
})

test('la pantalla usa la lista por persona en pendientes, aprobadas y liquidadas, con su factura', () => {
  const page = readFileSync('app/[tenant]/comisiones/page.tsx', 'utf8')
  assert.equal((page.match(/<CommissionsPorPersona/g) ?? []).length, 3)
  assert.match(page, /facturas=\{facturasMes\}/)
  assert.match(page, /from\('commission_invoices'\)/)
  assert.match(page, /\.eq\('tenant_id', tenantId\)/)
})

test('la lista por persona: un solo sistema de color, desglose con enlace a la venta y estados reales de factura', () => {
  const comp = readFileSync('components/commissions/CommissionsPorPersona.tsx', 'utf8')
  // El estado de la factura sale de la fuente única (incluye «Aprobada» y «Rechazada», no solo Recibida/Pagada).
  assert.match(comp, /etiquetaEstadoFactura/)
  // El rol va en neutro: ya no hay una pastilla de color por rol que compita con la del estado.
  assert.doesNotMatch(comp, /TIPO_COLOR|PARTICIPANT_COLORS/)
  // Trazabilidad comisión → venta y fecha de cobro dentro del desglose.
  assert.match(comp, /Ver venta/)
  assert.match(comp, /Cobrado el/)
})

test('la pantalla ya no repite todas las comisiones en un «Detalle» plano debajo y los contadores cuentan filas visibles', () => {
  const page = readFileSync('app/[tenant]/comisiones/page.tsx', 'utf8')
  assert.doesNotMatch(page, /Detalle: comision y venta asociada/)
  assert.match(page, /ventaHref=\{ventaHref\}/)
  assert.match(page, /filasPersonaMes\(pending\)/)
})

test('la tabla de facturas no deja «—» donde falta el nombre: usa el de las comisiones', () => {
  const panel = readFileSync('components/commissions/CommissionInvoicePanel.tsx', 'utf8')
  assert.match(panel, /nombres\?\.\[id\]/)
  assert.match(readFileSync('app/[tenant]/comisiones/page.tsx', 'utf8'), /nombres=\{nombresPersonas\}/)
})
