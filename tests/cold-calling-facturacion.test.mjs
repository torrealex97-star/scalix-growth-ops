import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  contarActividadCaller,
  contarVentasCaller,
  mesFacturacionValido,
  rangoMesNegocio,
} from '../lib/cold-calling/facturacion.ts'
import {
  accionRevisionValida,
  esUuid,
  estadoTrasAccion,
  etiquetaEstadoFactura,
  notaRevisionValida,
} from '../lib/commissions/factura-revision.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

// CC-5 — Facturación por caller: informe del periodo y revisión/pago sobre commission_invoices.

const CALLER = '11111111-1111-4111-8111-111111111111'
const OTRO = '22222222-2222-4222-8222-222222222222'
const MANAGER = '33333333-3333-4333-8333-333333333333'
const RANGO = rangoMesNegocio('2026-10')

test('el mes del informe solo acepta YYYY-MM real', () => {
  assert.equal(mesFacturacionValido('2026-10'), true)
  assert.equal(mesFacturacionValido('2026-12'), true)
  for (const malo of [null, undefined, 7, '', '2026-13', '2026-00', '2026-10-01', 'octubre']) {
    assert.equal(mesFacturacionValido(malo), false, String(malo))
  }
  assert.equal(rangoMesNegocio('2026-13'), null)
})

test('el rango del mes usa la zona del negocio (octubre empieza en CEST y noviembre en CET)', () => {
  assert.deepEqual(RANGO, {
    desde: '2026-09-30T22:00:00.000Z',
    hasta: '2026-10-31T23:00:00.000Z',
  })
  assert.deepEqual(rangoMesNegocio('2026-01'), {
    desde: '2025-12-31T23:00:00.000Z',
    hasta: '2026-01-31T23:00:00.000Z',
  })
})

test('llamadas y seguimientos cuentan solo lo hecho por la propia caller en el mes', () => {
  const eventos = [
    { tipo: 'estado', status: 'llamado', actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-02T10:00:00Z' },
    { tipo: 'estado', status: 'no_contesta', actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-03T10:00:00Z' },
    { tipo: 'estado', status: 'whatsapp', actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-04T10:00:00Z' },
    { tipo: 'nota', status: null, actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-05T10:00:00Z' },
    { tipo: 'recordatorio', status: null, actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-06T10:00:00Z' },
    // Un manager corrigiendo un estado no suma llamadas ni seguimientos a la caller.
    { tipo: 'estado', status: 'confirmado', actor_id: MANAGER, caller_id: CALLER, created_at: '2026-10-07T10:00:00Z' },
    { tipo: 'nota', status: null, actor_id: MANAGER, caller_id: CALLER, created_at: '2026-10-08T10:00:00Z' },
    // Otra caller no entra en su informe.
    { tipo: 'estado', status: 'llamado', actor_id: OTRO, caller_id: OTRO, created_at: '2026-10-09T10:00:00Z' },
    // Pendiente no es llamada ni seguimiento.
    { tipo: 'estado', status: 'pendiente', actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-10T10:00:00Z' },
    // Fuera del mes (1-nov en Madrid es 31-oct 23:00 UTC).
    { tipo: 'estado', status: 'llamado', actor_id: CALLER, caller_id: CALLER, created_at: '2026-10-31T23:00:00Z' },
    { tipo: 'nota', status: null, actor_id: CALLER, caller_id: CALLER, created_at: '2026-09-30T21:59:59Z' },
  ]
  assert.deepEqual(contarActividadCaller(eventos, CALLER, RANGO), { llamadas: 2, seguimientos: 3 })
  // Sin rango también es puro y estable.
  assert.deepEqual(contarActividadCaller(eventos.slice(0, 5), CALLER), { llamadas: 2, seguimientos: 3 })
})

test('las ventas del informe son las de la caller en su mes y suman su comisión', () => {
  const ventas = [
    { callerId: CALLER, fecha: '2026-10-05T10:00:00.000Z', importe: 50 },
    { callerId: CALLER, fecha: '2026-10-20T10:00:00.000Z', importe: 100 },
    { callerId: CALLER, fecha: '2026-10-21T10:00:00.000Z', importe: null },
    { callerId: CALLER, fecha: '2026-09-30T10:00:00.000Z', importe: 500 },
    { callerId: OTRO, fecha: '2026-10-22T10:00:00.000Z', importe: 999 },
  ]
  assert.deepEqual(contarVentasCaller(ventas, CALLER, '2026-10'), { ventas: 3, importeVentas: 150 })
})

test('revisión: acciones, motivo obligatorio al rechazar y transiciones permitidas', () => {
  assert.equal(accionRevisionValida('aprobar'), 'aprobar')
  assert.equal(accionRevisionValida('pagar'), 'pagar')
  assert.equal(accionRevisionValida('rechazar'), 'rechazar')
  for (const malo of [null, '', 'cancelar', 'PAGAR', 7]) assert.equal(accionRevisionValida(malo), null)

  assert.deepEqual(notaRevisionValida('aprobar', '   '), { ok: true, nota: null })
  assert.deepEqual(notaRevisionValida('aprobar', ' todo ok '), { ok: true, nota: 'todo ok' })
  assert.equal(notaRevisionValida('rechazar', '').ok, false)
  assert.equal(notaRevisionValida('rechazar', '   ').ok, false)
  assert.equal(notaRevisionValida('rechazar', 'x'.repeat(2001)).ok, false)
  assert.deepEqual(notaRevisionValida('rechazar', ' importe incorrecto '), {
    ok: true,
    nota: 'importe incorrecto',
  })
  assert.equal(notaRevisionValida('rechazar', 7).ok, false)

  assert.equal(estadoTrasAccion('recibida', 'aprobar'), 'aprobada')
  assert.equal(estadoTrasAccion('recibida', 'rechazar'), 'rechazada')
  assert.equal(estadoTrasAccion('aprobada', 'rechazar'), 'rechazada')
  assert.equal(estadoTrasAccion('aprobada', 'pagar'), 'pagada')
  assert.equal(estadoTrasAccion('recibida', 'pagar'), null, 'sin aprobar no se paga')
  assert.equal(estadoTrasAccion('rechazada', 'aprobar'), null)
  assert.equal(estadoTrasAccion('pagada', 'rechazar'), null)

  for (const s of ['recibida', 'aprobada', 'rechazada', 'pagada']) {
    assert.ok(etiquetaEstadoFactura(s).length > 0)
  }
  assert.equal(esUuid('11111111-1111-4111-8111-111111111111'), true)
  assert.equal(esUuid('factura-1'), false)
})

test('migración CC-5: columnas, RPC transaccional, auditoría, protección y sincronización del gasto', () => {
  const sql = leer('supabase/migrations/20261222160000_cold_calling_facturacion.sql')
  assert.match(sql, /ADD COLUMN IF NOT EXISTS caller_report JSONB/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS reviewed_by UUID/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ/)
  assert.match(sql, /commission_invoices_status_check[\s\S]{0,120}'aprobada'/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.revisar_factura_comision/)
  assert.match(sql, /SECURITY DEFINER/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.revisar_factura_comision/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.revisar_factura_comision[\s\S]{0,120}TO service_role/)
  assert.match(sql, /INSERT INTO public\.audit_logs/)
  assert.match(sql, /'approve_commission_invoice'|'reject_commission_invoice'|'pay_commission_invoice'/)
  assert.match(sql, /UPDATE public\.expenses[\s\S]{0,500}auto_source IN/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.proteger_campos_factura_comision/)
  assert.match(sql, /auth\.role\(\) = 'authenticated'/)
  assert.match(sql, /app\.factura_comision_interna/)
  assert.match(
    sql,
    /CREATE TRIGGER sincronizar_gasto_factura_comision[\s\S]{0,120}AFTER UPDATE OF status ON public\.expenses/
  )
  assert.match(sql, /status = 'pagada'/)
})

test('migración CC-5 (gasto de nómina): sincroniza la factura adjunta al gasto salary', () => {
  const sql = leer('supabase/migrations/20261222170000_cold_calling_facturacion_gasto_nomina.sql')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sincronizar_gasto_factura_comision/)
  assert.match(sql, /auto_source LIKE 'commission_invoice:%'[\s\S]{0,140}split_part\(NEW\.auto_source, ':', 3\)::uuid/)
  assert.match(sql, /auto_source LIKE 'salary:%'[\s\S]{0,140}split_part\(NEW\.auto_source, ':', 2\)::uuid/)
  assert.match(sql, /status IN \('recibida', 'aprobada'\)/)
  assert.match(sql, /status = CASE WHEN reviewed_by IS NOT NULL THEN 'aprobada' ELSE 'recibida' END/)
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.sincronizar_gasto_factura_comision\(\) FROM PUBLIC, anon, authenticated/
  )
  assert.match(sql, /app\.factura_comision_interna/)

  const ruta = leer('app/api/[tenant]/evergreen/commissions/invoices/route.ts')
  const guard = ruta.indexOf("sueldo?.status === 'pagado' || propio?.status === 'pagado'")
  const ia = ruta.indexOf('await leerConIa(', guard)
  assert.ok(guard > 0 && ia > guard, 'el gasto de nómina pagado debe rechazarse antes de llamar a la IA')
})

test('API y panel: revisión por servidor, informe y sin escritura directa de estados desde el navegador', () => {
  const ruta = leer('app/api/[tenant]/evergreen/commissions/invoices/route.ts')
  assert.match(ruta, /export async function PATCH/)
  assert.match(ruta, /auth\.role === 'admin' \|\| auth\.role === 'director'/)
  assert.match(ruta, /revisar_factura_comision/)
  assert.match(ruta, /leerInformeCaller\(sb, auth\.tenantId, auth\.userId, periodo\.ym\)/)
  assert.match(ruta, /caller_report: callerReport/)
  assert.match(ruta, /rolClave === 'cold_caller'/)

  const reporte = leer('app/api/[tenant]/evergreen/commissions/invoices/reporte/route.ts')
  assert.match(reporte, /requireTenant/)
  assert.match(reporte, /leerInformeCaller\(sb, auth\.tenantId, objetivo, period\)/)
  assert.match(reporte, /objetivo !== auth\.userId && !esAdmin/)
  assert.match(reporte, /rolClave !== 'cold_caller'/)

  const panel = leer('components/commissions/CommissionInvoicePanel.tsx')
  assert.match(panel, /Informe de tu actividad/)
  assert.match(panel, /commissions\/invoices\/reporte/)
  assert.match(panel, /method: 'PATCH'/)
  assert.match(panel, /revisarFactura\(inv, 'aprobar'\)/)
  assert.match(panel, /revisarFactura\(inv, 'pagar'\)/)
  assert.match(panel, /Motivo del rechazo/)
  assert.doesNotMatch(panel, /from\('commission_invoices'\)\.upsert/)
  assert.doesNotMatch(panel, /from\('commission_invoices'\)\s*\.update/)
})
