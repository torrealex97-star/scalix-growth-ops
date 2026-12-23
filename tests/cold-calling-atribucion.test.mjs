import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { sbMemoria } from './fixtures/sb-memoria.mjs'
import {
  atribuirVentaLanzamiento,
  lanzamientoEfectivoVenta,
  validarMotivoAtribucion,
} from '../lib/cold-calling/atribucion.ts'
import { ventasQueCuentan } from '../lib/cold-calling/comisiones.ts'
import { leerConversiones } from '../lib/launch/conversiones.ts'
import { leerInforme } from '../lib/launch/informe-datos.ts'

const T = 'T'
const ACTOR = '00000000-0000-4000-8000-000000000001'
const SALE = '00000000-0000-4000-8000-000000000010'
const L1 = '00000000-0000-4000-8000-000000000020'
const L2 = '00000000-0000-4000-8000-000000000021'

// ── Validación y RPC de atribución ──────────────────────────────────────────

test('motivo de reatribución: obligatorio, recortado y con límite de 2000 caracteres', () => {
  assert.equal(validarMotivoAtribucion('  la venta vino del seguimiento  '), 'la venta vino del seguimiento')
  assert.throws(() => validarMotivoAtribucion('   '), /motivo de la reatribución/i)
  assert.throws(() => validarMotivoAtribucion(null), /motivo de la reatribución/i)
  assert.throws(() => validarMotivoAtribucion('x'.repeat(2001)), /2000/)
  assert.equal(validarMotivoAtribucion('x'.repeat(2000)).length, 2000)
})

test('lanzamiento efectivo: manda la atribución explícita; sin ella, el de origen', () => {
  assert.equal(lanzamientoEfectivoVenta({ launchId: L1, attributedLaunchId: null }), L1)
  assert.equal(lanzamientoEfectivoVenta({ launchId: L1 }), L1)
  assert.equal(lanzamientoEfectivoVenta({ launchId: L1, attributedLaunchId: L2 }), L2)
})

function sbConRpc(tablas, respuesta) {
  const m = sbMemoria(tablas)
  const llamadas = []
  const sb = {
    ...m.sb,
    rpc: async (nombre, args) => {
      llamadas.push({ nombre, args })
      return typeof respuesta === 'function' ? respuesta(nombre, args) : respuesta
    },
  }
  return { sb, llamadas, datos: m.datos }
}

const base = () => ({
  sales: [
    {
      id: SALE,
      tenant_id: T,
      contact_id: 'c1',
      status: 'active',
      attributed_launch_id: null,
    },
  ],
  launches: [
    {
      id: L1,
      tenant_id: T,
      fecha: '2026-11-01',
      created_at: '2026-11-01T10:00:00Z',
      opened_at: '2026-10-28T10:00:00Z',
      closed_at: '2026-12-01T10:00:00Z',
    },
    {
      id: L2,
      tenant_id: T,
      fecha: '2026-12-20',
      created_at: '2026-12-01T10:00:00Z',
      opened_at: '2026-12-01T10:00:00Z',
      closed_at: null,
    },
  ],
  cold_calling_assignments: [{ id: 'a1', tenant_id: T, contact_id: 'c1', launch_id: L1, caller_id: 'ana' }],
})

test('atribuir venta: valida, llama a la RPC con el motivo limpio y devuelve la venta', async () => {
  const { sb, llamadas } = sbConRpc(base(), { data: SALE, error: null })
  const r = await atribuirVentaLanzamiento(sb, T, {
    saleId: SALE,
    launchId: L2,
    motivo: '  seguimiento de la campaña actual  ',
    actorId: ACTOR,
  })
  assert.deepEqual(r, { saleId: SALE, launchId: L2 })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].nombre, 'atribuir_venta_lanzamiento')
  assert.deepEqual(llamadas[0].args, {
    p_tenant_id: T,
    p_sale_id: SALE,
    p_launch_id: L2,
    p_actor_id: ACTOR,
    p_motivo: 'seguimiento de la campaña actual',
  })
})

test('atribuir venta: rechaza sin RPC motivo vacío, lanzamiento no activo, venta inactiva o sin cold calling', async () => {
  const motivoVacio = sbConRpc(base(), { data: SALE, error: null })
  await assert.rejects(
    atribuirVentaLanzamiento(motivoVacio.sb, T, { saleId: SALE, launchId: L2, motivo: ' ', actorId: ACTOR }),
    /motivo de la reatribución/i
  )
  assert.equal(motivoVacio.llamadas.length, 0)

  const aCerrado = sbConRpc(base(), { data: SALE, error: null })
  await assert.rejects(
    atribuirVentaLanzamiento(aCerrado.sb, T, { saleId: SALE, launchId: L1, motivo: 'motivo', actorId: ACTOR }),
    /lanzamiento activo/
  )
  assert.equal(aCerrado.llamadas.length, 0)

  const inactiva = base()
  inactiva.sales[0].status = 'refunded'
  const aInactiva = sbConRpc(inactiva, { data: SALE, error: null })
  await assert.rejects(
    atribuirVentaLanzamiento(aInactiva.sb, T, { saleId: SALE, launchId: L2, motivo: 'motivo', actorId: ACTOR }),
    /Venta activa no encontrada/
  )
  assert.equal(aInactiva.llamadas.length, 0)

  const sinCold = base()
  sinCold.cold_calling_assignments = []
  const aSinCold = sbConRpc(sinCold, { data: SALE, error: null })
  await assert.rejects(
    atribuirVentaLanzamiento(aSinCold.sb, T, { saleId: SALE, launchId: L2, motivo: 'motivo', actorId: ACTOR }),
    /no procede de cold calling/
  )
  assert.equal(aSinCold.llamadas.length, 0)
})

test('atribuir venta: si la RPC no encuentra la venta/lanzamiento responde 409 y un fallo de BD sale como error interno', async () => {
  const nula = sbConRpc(base(), { data: null, error: null })
  await assert.rejects(
    atribuirVentaLanzamiento(nula.sb, T, { saleId: SALE, launchId: L2, motivo: 'motivo', actorId: ACTOR }),
    (e) => e.status === 409 && /han cambiado/.test(e.message)
  )
  const rota = sbConRpc(base(), { data: null, error: { message: 'boom interno' } })
  await assert.rejects(
    atribuirVentaLanzamiento(rota.sb, T, { saleId: SALE, launchId: L2, motivo: 'motivo', actorId: ACTOR }),
    (e) => e.name === 'Error' && e.status === undefined
  )
})

// ── La atribución no toca el cálculo de comisiones ──────────────────────────

test('comisiones: la atribución viaja como dato de informe y no cambia número, importe ni persona', () => {
  const asignacion = {
    id: 'a1',
    launch_id: 'L1',
    contact_id: 'c1',
    caller_id: 'ana',
    assigned_at: '2026-11-01T10:00:00Z',
  }
  const llamada = {
    assignment_id: 'a1',
    caller_id: 'ana',
    actor_id: 'ana',
    tipo: 'estado',
    status: 'llamado',
    created_at: '2026-11-02T10:00:00Z',
  }
  const venta = {
    id: 's1',
    contact_id: 'c1',
    created_at: '2026-11-05T10:00:00Z',
    sale_date: '2026-11-05',
    refund_deadline_at: '2026-11-19',
    status: 'active',
    is_upsell: false,
    reservation_completed_at: null,
    payment_plan_method: 'tarjeta',
    attributed_launch_id: 'L2',
  }
  const r = ventasQueCuentan({
    asignaciones: [asignacion],
    eventos: [llamada],
    ventas: [venta],
    tramos: [{ desde: 1, hasta: null, importe: 50 }],
  })
  assert.equal(r.length, 1)
  assert.equal(r[0].callerId, 'ana')
  assert.equal(r[0].launchId, 'L1', 'el lanzamiento de origen se conserva')
  assert.equal(r[0].attributedLaunchId, 'L2')
  assert.equal(r[0].numero, 1)
  assert.equal(r[0].importe, 50)
})

// ── Informe del lanzamiento ─────────────────────────────────────────────────

const leadInforme = (contactId, createdAt) => ({
  id: `cl-${contactId}`,
  tenant_id: T,
  launch_id: L2,
  contact_id: contactId,
  created_at: createdAt,
  confirmed_at: null,
  invitado_at: null,
  utm: null,
  contacts: { qualification: null },
})

const ventaInforme = (o) => ({
  id: 's',
  tenant_id: T,
  contact_id: 'c',
  status: 'active',
  created_at: '2026-11-10T10:00:00Z',
  reservation_completed_at: null,
  attributed_launch_id: null,
  payment_plans: { method: 'tarjeta' },
  ...o,
})

test('informe: una venta apuntada a este lanzamiento pero atribuida a otro sale de este informe', async () => {
  const { sb } = sbMemoria({
    launches: [{ id: L1, tenant_id: T, label: 'Anterior', fecha: '2026-11-01' }],
    contact_launches: [leadInforme('c1', '2026-11-01T10:00:00Z')],
    sales: [
      ventaInforme({
        id: 's1',
        contact_id: 'c1',
        created_at: '2026-11-05T10:00:00Z',
        attributed_launch_id: L2,
      }),
    ],
  })
  const informe = await leerInforme(sb, T, L1, {})
  const ventas = informe.embudo.find((p) => p.id === 'ventas')
  assert.equal(ventas.n, 0)
  assert.equal(
    informe.faltan.some((f) => f.id === 'ventas'),
    true,
    'sin ventas se marca el dato como ausente'
  )
})

test('informe: una venta atribuida tarde al lanzamiento cuenta aunque su contacto no esté apuntado', async () => {
  const { sb } = sbMemoria({
    launches: [{ id: L2, tenant_id: T, label: 'Actual', fecha: '2026-12-20' }],
    contact_launches: [leadInforme('c2', '2026-11-20T10:00:00Z')],
    sales: [
      // Venta de un contacto de otro lanzamiento, atribuida a este.
      ventaInforme({ id: 's2', contact_id: 'c3', attributed_launch_id: L2 }),
      // Reserva abierta atribuida: sigue sin contar (D8).
      ventaInforme({
        id: 's3',
        contact_id: 'c4',
        attributed_launch_id: L2,
        payment_plans: { method: 'reserva' },
      }),
    ],
  })
  const informe = await leerInforme(sb, T, L2, {})
  const ventas = informe.embudo.find((p) => p.id === 'ventas')
  assert.equal(ventas.n, 1)
  assert.equal(
    informe.faltan.some((f) => f.id === 'ventas'),
    false
  )
})

test('conversiones: sin contactos apuntados, una venta atribuida sigue contando en el informe', async () => {
  const { sb } = sbMemoria({
    appointments: [],
    sales: [ventaInforme({ id: 's2', contact_id: 'c3', attributed_launch_id: L2 })],
  })
  const c = await leerConversiones(sb, T, [], null, L2)
  assert.deepEqual([...c.conVenta], ['c3'])
  assert.equal(c.ventasLeidas, true)
})

// ── Contrato de la migración y de la superficie ─────────────────────────────

test('migración CC-4: columna con FK RESTRICT, índice, RPC con auditoría y protección contra cambios directos', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/20261222150000_cold_calling_atribucion_venta.sql', import.meta.url),
    'utf8'
  )
  assert.match(
    sql,
    /ADD COLUMN IF NOT EXISTS attributed_launch_id UUID REFERENCES public\.launches\(id\) ON DELETE RESTRICT/
  )
  assert.match(
    sql,
    /CREATE INDEX IF NOT EXISTS idx_sales_attributed_launch\s+ON public\.sales \(attributed_launch_id\)/
  )
  assert.match(sql, /FUNCTION public\.atribuir_venta_lanzamiento/)
  assert.match(sql, /INSERT INTO public\.audit_logs/)
  assert.match(sql, /'sale'/)
  assert.match(sql, /'attribute_launch'/)
  assert.match(sql, /'reason', v_motivo/)
  assert.match(sql, /UPDATE public\.sales\s+SET attributed_launch_id = p_launch_id/)
  assert.doesNotMatch(
    sql,
    /UPDATE public\.(sales|commissions)[\s\S]{0,120}(sale_date|gross_amount|commission_amount|importe)/
  )
  assert.doesNotMatch(sql, /UPDATE public\.commissions/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.atribuir_venta_lanzamiento[\s\S]*FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.atribuir_venta_lanzamiento[\s\S]*TO service_role/)
  assert.match(
    sql,
    /CREATE TRIGGER proteger_atribucion_venta[\s\S]*BEFORE INSERT OR UPDATE OF attributed_launch_id ON public\.sales/
  )
  assert.match(sql, /auth\.role\(\) = 'authenticated'/)
  assert.match(sql, /antiguo|v_activo <> p_launch_id/)
})
