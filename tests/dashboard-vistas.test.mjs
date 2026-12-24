import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { unirVistas } from '../lib/dashboard/vistas.ts'

const v = (id, tenant_id = 't1') => ({ id, tenant_id })

test('una vista guardada mientras carga el dashboard no desaparece de la lista', () => {
  assert.deepEqual(unirVistas([v('a')], [v('nueva')], 't1'), [v('a'), v('nueva')])
})

test('no se duplica si la lectura ya la trae, ni se arrastra la de otra subcuenta', () => {
  assert.deepEqual(unirVistas([v('a'), v('b')], [v('b'), v('c', 't2')], 't1'), [v('a'), v('b')])
})

test('el dashboard une lo leído en vez de sustituir la lista', () => {
  const src = readFileSync('app/[tenant]/dashboard/page.tsx', 'utf8')
  assert.match(src, /setSavedViews\(\(prev\) => unirVistas\(/)
})
