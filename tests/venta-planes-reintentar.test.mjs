import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const pagina = readFileSync(new URL('../app/[tenant]/ventas/registro/nueva/page.tsx', import.meta.url), 'utf8')
const carga = pagina.slice(pagina.indexOf('const loadPaymentPlans'), pagina.indexOf('const searchAppointments'))

test('si falla la carga de planes se avisa y se puede reintentar, no sale una lista vacía muda', () => {
  assert.match(carga, /const \{ data, error \} = await/)
  assert.match(carga, /setEstadoPlanes\(error \? 'error' : 'listo'\)/)
  assert.match(pagina, /No se han podido cargar los planes de pago/)
  assert.match(pagina, /loadPaymentPlans\(selectedProduct\.id\)\}>\s*Reintentar/)
})

test('la respuesta de un producto anterior no pisa los planes del que se acaba de elegir', () => {
  assert.ok(carga.indexOf('pedido !== pedidoPlanes.current') < carga.indexOf('setPaymentPlans(data'))
})
