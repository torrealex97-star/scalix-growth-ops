import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { acumular } from '../lib/metrics/acumulado.ts'
import { iconoDeMetrica } from '../lib/metrics/icono.ts'

test('la evolución acumula facturado y cobrado, y una devolución baja lo cobrado', () => {
  const r = acumular(
    [
      { date: '1', amount: 100 },
      { date: '2', amount: 0 },
      { date: '3', amount: 50.1 },
    ],
    [
      { date: '1', cash: 40 },
      { date: '2', cash: -10 },
      { date: '3', cash: 20.2 },
    ]
  )
  assert.deepEqual(
    r.map((p) => [p.facturado, p.cobrado]),
    [
      [100, 40],
      [100, 30],
      [150.1, 50.2],
    ]
  )
  assert.deepEqual(acumular([], []), [])
})

test('cada métrica cae en su familia: un coste es coste aunque nombre una agenda', () => {
  const familia = (n) => iconoDeMetrica(n).familia
  assert.equal(familia('Coste por agenda'), 'coste')
  assert.equal(familia('CPL'), 'coste')
  assert.equal(familia('Inversión Meta'), 'coste')
  assert.equal(familia('Cash Collected'), 'dinero')
  assert.equal(familia('Comisión futura'), 'dinero')
  assert.equal(familia('Devoluciones del mes'), 'riesgo')
  assert.equal(familia('Cancelación'), 'riesgo')
  assert.equal(familia('Agendas'), 'marca')
  assert.equal(familia('Algo sin regla'), 'marca')
})

test('Dirección no ve dos veces facturación y cobros', () => {
  const pagina = readFileSync('app/[tenant]/dashboard/page.tsx', 'utf8')
  assert.match(pagina, /!leadershipView && !vistaPropia && \(\s*<div>\s*<h2[^>]*>\s*Resumen financiero/)
  assert.match(pagina, /!leadershipView && \(\s*<div className="lg:col-span-2">\s*<SalesChart/)
})
