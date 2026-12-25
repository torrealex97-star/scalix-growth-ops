import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { PERMISSIONS } from '../lib/auth/permissions.ts'
import { cuotasDeMorosidad, enLista, situacionDeVenta } from '../lib/payments/cartera.ts'
import { auditarIntegridad } from '../lib/finance/integrityAudit.ts'
import {
  cubierta,
  pareceRevision,
  REVISIONES,
  revisionVigente,
  textoRevision,
  ventasCerradas,
} from '../lib/payments/revision-cobro.ts'

const hoy = '2026-12-25'
const cuota = (id, due_date, status) => ({ id, installment_number: 1, due_date, expected_gross_amount: 500, status })
const nota = (note, dia) => ({ note, created_at: `${dia}T10:00:00Z`, quien: 'Ana' })
const venta = (precio, cuotas, revision = null, cobrado = 500) => ({
  ...situacionDeVenta({
    precio,
    cobros: [{ gross_amount: cobrado, status: 'collected' }],
    cuotas,
    reservaAbierta: false,
    hoy,
  }),
  id: 'v',
  precio,
  morosas: [],
  vigiladas: [],
  revision,
})
const ids = (v, l) =>
  cuotasDeMorosidad([v], hoy)
    .filter((q) => enLista(q, l, hoy))
    .map((q) => q.id)
const decide = (clave, dia) => revisionVigente([nota(textoRevision(clave), dia)])

test('cada opción se guarda y se vuelve a leer igual, con su nota entera', () => {
  for (const { value, label } of REVISIONES) {
    const r = revisionVigente([nota(textoRevision(value, ' 3 cuotas — día 5 '), '2026-12-25')])
    assert.deepEqual([r.clave, r.label, r.nota, r.quien], [value, label, '3 cuotas — día 5', 'Ana'])
  }
  assert.equal(textoRevision('inventada'), null)
})

test('manda la última revisión; un intento de cobro posterior no la borra', () => {
  const r = revisionVigente([
    nota('WhatsApp · No contesta', '2026-12-24'),
    nota(textoRevision('baja'), '2026-12-23'),
    nota(textoRevision('cobrar'), '2026-12-20'),
  ])
  assert.equal(r.clave, 'baja')
  assert.equal(revisionVigente([nota('Llamada · Promete pagar', '2026-12-24')]), null)
})

test('una nota libre no puede hacerse pasar por una revisión', () => {
  assert.ok(pareceRevision('  revisión: Es baja'))
  assert.ok(!pareceRevision('WhatsApp · No contesta'))
})

test('por revisar: lo vencido y las ventas a medias sin calendario; no lo que aún no vence', () => {
  assert.deepEqual(
    ids(venta(1500, [cuota('a', '2026-12-05', 'overdue'), cuota('b', '2027-01-05', 'pending')]), 'revisar'),
    ['a']
  )
  assert.deepEqual(ids(venta(1500, []), 'revisar'), ['venta:v'])
  assert.deepEqual(ids(venta(1500, []), 'vencidas'), [])
  assert.deepEqual(ids(venta(500, []), 'revisar'), [])
})

test('«es baja» y «no cobrar» dejan de reclamar; «debe pagarla» se sigue reclamando', () => {
  const c = [cuota('a', '2026-12-05', 'overdue'), cuota('b', '2026-12-28', 'pending')]
  for (const clave of ['baja', 'no_cobrar']) {
    const v = venta(1500, c, decide(clave, '2026-12-01'))
    assert.deepEqual([ids(v, 'revisar'), ids(v, 'hoy')], [[], []])
    assert.deepEqual(ids(v, 'vencidas'), ['a'], 'la deuda sigue a la vista')
  }
  const v = venta(1500, c, decide('cobrar', '2026-12-25'))
  assert.deepEqual([ids(v, 'revisar'), ids(v, 'hoy')], [[], ['a', 'b']])
})

test('una cuota que vence después de decidir vuelve a revisión', () => {
  assert.equal(cubierta(decide('mas_tarde', '2026-12-10'), '2026-12-05', hoy), true)
  assert.equal(cubierta(decide('mas_tarde', '2026-12-10'), '2026-12-20', hoy), false)
})

test('solo anota y revisa quien gestiona los cobros: servidor, base de datos y botones', () => {
  const s = readFileSync(
    new URL('../app/api/[tenant]/evergreen/sales/[id]/follow-ups/route.ts', import.meta.url),
    'utf8'
  )
  const post = s.slice(s.indexOf('export async function POST'))
  const veto = post.search(/canManagePayments[\s\S]{0,200}status: 403/)
  assert.ok(veto > 0 && veto < post.indexOf('await req.json()'), 'se comprueba antes de leer la nota')
  assert.match(s, /pareceRevision\(texto\)[\s\S]{0,200}status: 400/)
  const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  const roles = ['admin', 'director', 'cobros']
  const sql = leer('supabase/migrations/20261225210000_notas_de_cobro_quien_anota.sql')
  assert.ok(sql.includes(`IN (${roles.map((r) => `'${r}'`).join(', ')})`), 'la base de datos usa los mismos roles')
  assert.deepEqual(
    ['admin', 'director', 'manager', 'closer', 'setter', 'cobros', 'csm', 'affiliate', 'marketing'].filter((r) =>
      PERMISSIONS.canManagePayments(r)
    ),
    roles
  )
  assert.match(leer('components/finanzas/InstallmentsMorosidadView.tsx'), /puedeMarcar && <RegistrarIntento/)
  assert.match(leer('app/[tenant]/ventas/pagos/page.tsx'), /puedeAnotar \? \{ texto: 'Registrar intento'/)
  assert.match(leer('app/[tenant]/ventas/registro/[id]/page.tsx'), /\{puedeAnotar && \(/)
})

test('sin calendario, lo que se sigue reclamando vuelve a revisión a los 7 días; cerrar el caso es definitivo', () => {
  assert.deepEqual(ids(venta(1500, [], decide('mas_tarde', '2026-12-19')), 'revisar'), [])
  assert.deepEqual(ids(venta(1500, [], decide('mas_tarde', '2026-12-18')), 'revisar'), ['venta:v'])
  assert.deepEqual(ids(venta(1500, [], decide('baja', '2026-01-01')), 'revisar'), [])
})

test('no es impago lo que paga la financiera ni una venta de esta semana', () => {
  const v = venta(1500, [])
  const f = { id: 'f', numero: 1, vence: '2027-01-05', importe: 1000, vencida: false }
  assert.deepEqual(ids({ ...v, vigiladas: [f] }, 'revisar'), [])
  assert.deepEqual(ids({ ...v, fecha: '2026-12-24' }, 'revisar'), [])
  assert.deepEqual(ids({ ...v, fecha: '2026-12-10' }, 'revisar'), ['venta:v'])
})

test('una venta cerrada no se reclama por recobro ni se etiqueta en GHL', () => {
  const n = (sale_id, clave, dia) => ({ sale_id, note: textoRevision(clave), created_at: `${dia}T10:00:00Z` })
  const cerradas = ventasCerradas([
    n('a', 'baja', '2026-12-20'),
    n('b', 'cobrar', '2026-12-20'),
    n('b', 'baja', '2026-12-01'),
  ])
  assert.deepEqual([...cerradas], ['a'], 'manda la última decisión de cada venta')
  const q = (sale_id) => ({
    id: `q-${sale_id}`,
    sale_id,
    due_date: '2026-11-01',
    expected_gross_amount: 100,
    status: 'overdue',
  })
  const vta = (id) => ({
    id,
    contact_id: `c-${id}`,
    status: 'active',
    gross_amount: 100,
    method: null,
    created_at: null,
  })
  const h = auditarIntegridad({
    hoy,
    cobros: [],
    pagos: [],
    cuotas: [q('a'), q('b')],
    ventas: [vta('a'), vta('b')],
    refundCobroIds: new Set(),
    ventasCerradas: cerradas,
  })
  assert.deepEqual(
    h.filter((x) => x.tipo === 'cuota_vencida_sin_cobrar').map((x) => x.ref),
    ['q-b']
  )
  const s = readFileSync(new URL('../lib/recovery/servidor.ts', import.meta.url), 'utf8')
  assert.match(s, /cerradas\.has\(c\.sale_id\)\) return \[\]/)
})
