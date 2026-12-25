import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { cuotasDeMorosidad, enLista, situacionDeVenta } from '../lib/payments/cartera.ts'
import { cubierta, pareceRevision, REVISIONES, revisionVigente, textoRevision } from '../lib/payments/revision-cobro.ts'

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
  assert.equal(cubierta(decide('mas_tarde', '2026-12-10'), '2026-12-05'), true)
  assert.equal(cubierta(decide('mas_tarde', '2026-12-10'), '2026-12-20'), false)
})

test('solo revisa quien gestiona los cobros, y lo comprueba el servidor', () => {
  const s = readFileSync(
    new URL('../app/api/[tenant]/evergreen/sales/[id]/follow-ups/route.ts', import.meta.url),
    'utf8'
  )
  assert.match(s, /revision !== undefined[\s\S]{0,200}canManagePayments[\s\S]{0,200}status: 403/)
  assert.match(s, /pareceRevision\(texto\)[\s\S]{0,200}status: 400/)
})
