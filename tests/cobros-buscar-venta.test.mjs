import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { importesVenta, nombreMetodo } from '../lib/sales/importes-venta.ts'

const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8')

test('lo que se puede devolver es lo cobrado menos lo ya devuelto, nunca el precio', () => {
  const venta = {
    gross_amount: 1997,
    collections: [
      { gross_amount: '199.70', status: 'collected' },
      { gross_amount: 199.7, status: 'collected' },
      { gross_amount: 199.7, status: 'reversed' },
      { gross_amount: 199.7, status: 'disputed' },
    ],
    refunds: [{ gross_refund_amount: 99.4 }],
  }
  assert.deepEqual(importesVenta(venta), { cobrado: 399.4, porCobrar: 1597.6, devolvible: 300 })
  assert.deepEqual(importesVenta({ gross_amount: 500 }), { cobrado: 0, porCobrar: 500, devolvible: 0 })
  const pasada = { gross_amount: 100, collections: [{ gross_amount: 120, status: 'collected' }] }
  assert.equal(importesVenta(pasada).porCobrar, 0, 'un sobrecobro no deja pendiente negativo')
})

test('el mismo método escrito distinto cuenta como uno', () => {
  assert.equal(nombreMetodo('tarjeta'), nombreMetodo('Tarjeta'))
  assert.equal(nombreMetodo('stripe'), 'Stripe')
  assert.equal(nombreMetodo(null), 'Sin indicar')
  assert.equal(nombreMetodo('  '), 'Sin indicar')
  assert.equal(nombreMetodo('Klarna'), 'Klarna')
})

// La pantalla de devoluciones pedía «6 ventas cualesquiera» sin mirar lo escrito, y la de cobros filtraba con una
// sintaxis (`contacts.full_name.ilike` dentro de `or`) que PostgREST rechaza: el error se callaba y no salía nadie.
test('buscar una venta filtra por la persona, en la tabla de contactos', () => {
  const pieza = leer('components/sales/BuscarVenta.tsx')
  assert.match(pieza, /contacts!inner/)
  assert.match(
    pieza,
    /\.or\(`full_name\.ilike\.\$\{patron\},email\.ilike\.\$\{patron\},phone\.ilike\.\$\{patron\}`, \{ referencedTable: 'contacts' \}\)/
  )
  assert.match(pieza, /fase: 'error'/, 'un fallo de lectura no se enseña como «nadie»')
  for (const r of ['cobros/new', 'devoluciones']) {
    const pagina = leer(`app/[tenant]/finanzas/cobros/${r}/page.tsx`)
    assert.match(pagina, /<BuscarVenta/)
    assert.doesNotMatch(pagina, /\.limit\(6\)/)
  }
})
