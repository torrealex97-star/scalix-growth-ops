// El plegado «Detalle de los anuncios» (y los demás que usan Plegado) se abre con un botón propio
// con aria-expanded, no con <details>/<summary>: el clic o toque siempre alterna.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const fuente = readFileSync('components/marketing/graficas.tsx', 'utf8')
const plegado = fuente.slice(fuente.indexOf('export function Plegado('))

test('Plegado usa un botón con aria-expanded y un panel oculto con hidden', () => {
  assert.match(plegado, /<button/)
  assert.match(plegado, /type="button"/)
  assert.match(plegado, /aria-expanded=\{abiertoAhora\}/)
  assert.match(plegado, /aria-controls=\{panelId\}/)
  assert.match(plegado, /hidden=\{!abiertoAhora\}/)
  assert.ok(!/<details|<summary/.test(plegado), 'Plegado no debe depender de <details>/<summary>')
})

test('Plegado alterna con setState en onClick y respeta el abierto inicial y su cambio posterior', () => {
  assert.match(plegado, /onClick=\{\(\) => setAbiertoAhora\(\(v\) => !v\)\}/)
  assert.match(plegado, /useState\(!!abierto\)/)
  assert.match(plegado, /if \(abierto\) setAbiertoAhora\(true\)/)
})
