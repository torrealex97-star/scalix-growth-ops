import assert from 'node:assert/strict'
import test from 'node:test'
import { esVersionVieja, puedeRecargar } from '../lib/observability/version-vieja.ts'

test('reconoce un fichero de una versión anterior y no confunde otros errores', () => {
  assert.equal(esVersionVieja({ name: 'ChunkLoadError', message: '' }), true)
  assert.equal(esVersionVieja({ message: 'Loading chunk 33111 failed.' }), true)
  assert.equal(esVersionVieja({ message: 'Loading CSS chunk 12 failed.' }), true)
  assert.equal(esVersionVieja({ message: 'Failed to fetch dynamically imported module: x' }), true)
  assert.equal(esVersionVieja({ name: 'TypeError', message: "reading 'id'" }), false)
  assert.equal(esVersionVieja({}), false)
})

test('recarga una vez por minuto y nunca en bucle', () => {
  const m = new Map()
  const almacen = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
  assert.equal(puedeRecargar(almacen, 1_000_000), true)
  assert.equal(puedeRecargar(almacen, 1_030_000), false)
  assert.equal(puedeRecargar(almacen, 1_061_000), true)
  const bloqueado = {
    getItem: () => {
      throw new Error('bloqueado')
    },
    setItem: () => {},
  }
  assert.equal(puedeRecargar(bloqueado, 1), false)
})
