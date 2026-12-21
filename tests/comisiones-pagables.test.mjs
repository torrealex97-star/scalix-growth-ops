import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { comisionesNoPagables, motivoNoPagable } from '../lib/commissions/pagables.ts'

// GUARD DE PAGO (regla de Alex, 21-dic-2026): no se paga comisión de dinero que no está, ni de dinero
// cuya comisión ya se pagó. Lo aplican el cron de aprobación y la ruta manual de aprobar/liquidar.
//   · venta que ya no está activa (cancelada/reembolsada)  → el dinero no está
//   · cobro que ya no está `collected` (revertido, disputa) → el dinero no está
//   · otra comisión idéntica (mismo cobro+persona+tipo) ya LIQUIDADA → ya se pagó

// ── Función pura ─────────────────────────────────────────────────────────────────────────────
test('venta activa con cobro cobrado y sin pago previo: pagable', () => {
  assert.equal(motivoNoPagable({ ventaStatus: 'active', cobroStatus: 'collected', yaLiquidada: false }), null)
})

test('venta cancelada: el dinero no está', () => {
  assert.equal(
    motivoNoPagable({ ventaStatus: 'cancelled', cobroStatus: 'collected', yaLiquidada: false }),
    'venta_no_activa'
  )
})

test('cobro revertido o en disputa: el dinero no está', () => {
  for (const cobroStatus of ['refunded', 'disputed', 'reversed', 'pending'])
    assert.equal(motivoNoPagable({ ventaStatus: 'active', cobroStatus, yaLiquidada: false }), 'cobro_no_cobrado')
})

test('comisión sin cobro asociado (p. ej. fija de cold caller) solo depende de la venta', () => {
  assert.equal(motivoNoPagable({ ventaStatus: 'active', cobroStatus: null, yaLiquidada: false }), null)
  assert.equal(motivoNoPagable({ ventaStatus: 'cancelled', cobroStatus: null, yaLiquidada: false }), 'venta_no_activa')
})

test('ya hay una idéntica liquidada: ya se pagó', () => {
  assert.equal(motivoNoPagable({ ventaStatus: 'active', cobroStatus: 'collected', yaLiquidada: true }), 'ya_pagada')
})

test('venta desconocida (no leída) NO se da por pagable', () => {
  assert.equal(motivoNoPagable({ ventaStatus: null, cobroStatus: 'collected', yaLiquidada: false }), 'venta_no_activa')
})

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────
function fakeSb(tablas, registro = []) {
  const from = (nombre) => {
    const t = tablas[nombre] ?? { rows: [] }
    const b = {
      select: () => b,
      eq: (c, v) => (registro.push({ tabla: nombre, eq: [c, v] }), b),
      in: (c, v) => (registro.push({ tabla: nombre, in: [c, v.length] }), b),
      then: (res) => res(t.error ? { data: null, error: { message: t.error } } : { data: t.rows ?? [], error: null }),
    }
    return b
  }
  return { from }
}

const fila = (extra) => ({
  id: 'c1',
  sale_id: 'v1',
  collection_id: 'k1',
  user_id: 'u1',
  participant_type: 'collaborator',
  ...extra,
})

test('devuelve solo las no pagables, con su motivo, y consulta todo por tenant', async () => {
  const registro = []
  const sb = fakeSb(
    {
      sales: {
        rows: [
          { id: 'v1', status: 'active' },
          { id: 'v2', status: 'cancelled' },
        ],
      },
      collections: {
        rows: [
          { id: 'k1', status: 'collected' },
          { id: 'k2', status: 'collected' },
          { id: 'k3', status: 'refunded' },
          { id: 'k4', status: 'collected' },
        ],
      },
      // k4 ya tiene su comisión idéntica liquidada con OTRO id
      commissions: { rows: [{ id: 'pagada', collection_id: 'k4', user_id: 'u1', participant_type: 'collaborator' }] },
    },
    registro
  )
  const r = await comisionesNoPagables(sb, 't1', [
    fila({ id: 'ok' }),
    fila({ id: 'cancelada', sale_id: 'v2', collection_id: 'k2' }),
    fila({ id: 'revertida', collection_id: 'k3' }),
    fila({ id: 'duplicada', collection_id: 'k4' }),
    fila({ id: 'sin-cobro', collection_id: null }),
  ])
  assert.deepEqual(Object.fromEntries(r), {
    cancelada: 'venta_no_activa',
    revertida: 'cobro_no_cobrado',
    duplicada: 'ya_pagada',
  })
  for (const tabla of ['sales', 'collections', 'commissions'])
    assert.ok(
      registro.some((x) => x.tabla === tabla && x.eq?.[0] === 'tenant_id' && x.eq?.[1] === 't1'),
      `${tabla} por tenant`
    )
})

test('una comisión no se compara contra sí misma: la que ya está liquidada y es ella misma no se bloquea aquí', async () => {
  const sb = fakeSb({
    sales: { rows: [{ id: 'v1', status: 'active' }] },
    collections: { rows: [{ id: 'k1', status: 'collected' }] },
    commissions: { rows: [{ id: 'c1', collection_id: 'k1', user_id: 'u1', participant_type: 'collaborator' }] },
  })
  const r = await comisionesNoPagables(sb, 't1', [fila({ id: 'c1' })])
  assert.equal(r.size, 0)
})

test('sin comisiones no consulta nada', async () => {
  const registro = []
  const r = await comisionesNoPagables(fakeSb({}, registro), 't1', [])
  assert.equal(r.size, 0)
  assert.equal(registro.length, 0)
})

for (const tabla of ['sales', 'collections', 'commissions']) {
  test(`un fallo de lectura en ${tabla} se propaga: nunca se lee como «todo pagable»`, async () => {
    const tablas = {
      sales: { rows: [{ id: 'v1', status: 'active' }] },
      collections: { rows: [{ id: 'k1', status: 'collected' }] },
      commissions: { rows: [] },
    }
    tablas[tabla] = { error: 'boom' }
    await assert.rejects(() => comisionesNoPagables(fakeSb(tablas), 't1', [fila({})]), /boom/)
  })
}

// ── Cableado (estilo de la casa: invariantes sobre el código sin comentarios) ───────────────────
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const limpiar = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
const leer = (p) => limpiar(readFileSync(join(root, p), 'utf8'))
const cron = leer('app/api/[tenant]/evergreen/cron/reminders/route.ts')
const batch = leer('app/api/[tenant]/evergreen/commissions/batch/route.ts')

test('el cron no aprueba lo que no es pagable y lo cuenta', () => {
  assert.match(cron, /comisionesNoPagables\(/)
  assert.match(cron, /blockedCommissions/)
})

test('la ruta manual de aprobar/liquidar rechaza (409) lo que no es pagable', () => {
  assert.match(batch, /comisionesNoPagables\(/)
  assert.match(batch, /status:\s*409/)
  assert.match(batch, /sale_id/)
  assert.match(batch, /collection_id/)
})
