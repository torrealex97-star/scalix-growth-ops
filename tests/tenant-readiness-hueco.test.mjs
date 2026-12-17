import assert from 'node:assert/strict'
import test from 'node:test'

import { tenantsReadiness } from '../lib/tenants/provision.ts'

// ── W1-01: UN CONTADOR ILEGIBLE NO ES UN CERO ────────────────────────────────────────────────
//
// `tenantsReadiness` descartaba `memberError` y dejaba los contadores en 0 cuando fallaba la
// lectura de una tabla. La pantalla de subcuentas pintaba «0 productos · 0 planes» y «sin producto
// o sin plan no se puede vender» sobre una subcuenta que sí los tenía. Ahora un fallo viaja como
// `null` y la UI dice «s/d»; un cero real sigue siendo 0.

function fakeSb(resultados) {
  const sb = {
    from(tabla) {
      const res = resultados[tabla] ?? { data: [], error: null }
      const chain = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then') {
              const p = Promise.resolve(res)
              return p.then.bind(p)
            }
            return () => chain
          },
        }
      )
      return chain
    },
  }
  return sb
}

const tenant = {
  id: 't1',
  slug: 'demo',
  name: 'Demo',
  status: 'active',
  settings: null,
  created_at: '2026-01-01T00:00:00Z',
}
const miembro = { tenant_id: 't1', user_id: 'u1', role: 'admin', users: { email: 'a@b.c', full_name: 'Ana' } }

test('una tabla ilegible deja su contador en null y no en 0', async () => {
  const filas = await tenantsReadiness(
    fakeSb({
      tenants: { data: [tenant], error: null },
      tenant_members: { data: [miembro], error: null },
      products: { data: null, error: { message: 'conexión perdida' } },
      payment_plans: { data: [], error: null },
      integration_settings: { data: [], error: null },
    })
  )
  assert.equal(filas.length, 1)
  assert.equal(filas[0].counts.productos, null, 'products ilegible no puede pintarse como 0')
  assert.equal(filas[0].counts.planes, 0, 'una lectura correcta sin filas sí es un cero real')
  assert.equal(filas[0].counts.miembros, 1)
})

test('si falla tenant_members, la lista de miembros y su contador son desconocidos', async () => {
  const filas = await tenantsReadiness(
    fakeSb({
      tenants: { data: [tenant], error: null },
      tenant_members: { data: null, error: { message: 'conexión perdida' } },
      products: { data: [{ tenant_id: 't1' }], error: null },
      payment_plans: { data: [], error: null },
      integration_settings: { data: [], error: null },
    })
  )
  assert.equal(filas[0].members, null, 'una lista vacía fingiría que la subcuenta no tiene a nadie')
  assert.equal(filas[0].counts.miembros, null)
  assert.equal(filas[0].counts.productos, 1)
})

test('si no se pueden leer las subcuentas, se lanza (no se devuelve una lista vacía)', async () => {
  await assert.rejects(
    () => tenantsReadiness(fakeSb({ tenants: { data: null, error: { message: 'conexión perdida' } } })),
    (error) => error?.message === 'conexión perdida'
  )
})
