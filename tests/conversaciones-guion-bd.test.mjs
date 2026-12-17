import assert from 'node:assert/strict'
import test from 'node:test'
import { guardarGuion, leerGuionActivo, listarVersionesGuion, textoDeVersion } from '../lib/conversaciones/guion-bd.ts'
import { cliente } from './fixtures/supabase-memoria.mjs'

// Tenants FICTICIOS. El fixture en memoria no tiene `rpc`, así que se añade aquí lo justo.
const T1 = 'tenant-a'
const T2 = 'tenant-b'
const fila = (tenant_id, version, texto, activa, autor_user_id = null) => ({
  tenant_id,
  version,
  texto,
  activa,
  autor_user_id,
  created_at: `2026-12-0${version}T10:00:00.000Z`,
})

const baseDatos = () => ({
  conversaciones_guion_versiones: [
    fila(T1, 1, 'guion viejo de A', false),
    fila(T1, 2, 'guion activo de A', true, 'u1'),
    fila(T2, 1, 'guion activo de B', true),
  ],
})

/** Cliente de errores: cualquier consulta o RPC falla. */
const clienteRoto = () => {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    limit: () => q,
    maybeSingle: () => q,
    then: (res) => Promise.resolve({ data: null, error: { message: 'fallo de red' } }).then(res),
  }
  return { from: () => q, rpc: async () => ({ data: null, error: { message: 'fallo del rpc' } }) }
}

test('leerGuionActivo devuelve el texto de la versión activa del tenant pedido', async () => {
  const r = await leerGuionActivo(cliente(baseDatos()), T1)
  assert.deepEqual(r, { ok: true, texto: 'guion activo de A' })
})

test('leerGuionActivo nunca devuelve el guion de otro tenant', async () => {
  const db = { conversaciones_guion_versiones: [fila(T2, 1, 'guion activo de B', true)] }
  assert.deepEqual(await leerGuionActivo(cliente(db), T1), { ok: true, texto: null })
  assert.deepEqual(await leerGuionActivo(cliente(db), T2), { ok: true, texto: 'guion activo de B' })
})

test('leerGuionActivo sin filas da texto null, y un error del cliente da ok:false (no null)', async () => {
  assert.deepEqual(await leerGuionActivo(cliente({}), T1), { ok: true, texto: null })
  const r = await leerGuionActivo(clienteRoto(), T1)
  assert.equal(r.ok, false)
  assert.match(r.error, /guion/i)
})

test('listarVersionesGuion devuelve la activa con su texto y las versiones SIN texto, de la más nueva a la más vieja', async () => {
  const r = await listarVersionesGuion(cliente(baseDatos()), T1)
  assert.equal(r.ok, true)
  assert.deepEqual(r.activa, { version: 2, texto: 'guion activo de A' })
  assert.deepEqual(
    r.versiones.map((v) => v.version),
    [2, 1]
  )
  for (const v of r.versiones) assert.ok(!('texto' in v), 'el listado no debe traer el texto')
  assert.deepEqual(r.versiones[0], { version: 2, creadoEn: '2026-12-02T10:00:00.000Z', autorId: 'u1', activa: true })
})

test('listarVersionesGuion solo ve las versiones de su tenant y avisa del error', async () => {
  const r = await listarVersionesGuion(cliente(baseDatos()), T2)
  assert.deepEqual(
    r.versiones.map((v) => v.version),
    [1]
  )
  const vacio = await listarVersionesGuion(cliente({}), T1)
  assert.deepEqual(vacio, { ok: true, activa: null, versiones: [] })
  assert.equal((await listarVersionesGuion(clienteRoto(), T1)).ok, false)
})

test('textoDeVersion lee una versión concreta de su tenant y devuelve null si no existe o es de otro', async () => {
  const sb = cliente(baseDatos())
  assert.equal(await textoDeVersion(sb, T1, 1), 'guion viejo de A')
  assert.equal(await textoDeVersion(sb, T1, 99), null)
  assert.equal(await textoDeVersion(sb, T2, 2), null)
  assert.equal(await textoDeVersion(clienteRoto(), T1, 1), null)
})

test('guardarGuion llama al RPC con tenant, texto y autor y devuelve la versión', async () => {
  const llamadas = []
  const sb = {
    rpc: async (nombre, args) => {
      llamadas.push([nombre, args])
      return { data: 3, error: null }
    },
  }
  const r = await guardarGuion(sb, T1, 'u1', 'texto nuevo')
  assert.deepEqual(r, { ok: true, version: 3 })
  assert.deepEqual(llamadas, [
    ['conversaciones_guardar_guion', { p_tenant_id: T1, p_texto: 'texto nuevo', p_autor: 'u1' }],
  ])
  const sinAutor = await guardarGuion(sb, T1, null, 'otro')
  assert.equal(sinAutor.ok, true)
  assert.equal(llamadas[1][1].p_autor, null)
})

test('guardarGuion: un error del RPC o una respuesta no numérica dan ok:false', async () => {
  assert.equal((await guardarGuion(clienteRoto(), T1, null, 'x')).ok, false)
  const raro = { rpc: async () => ({ data: 'no-es-numero', error: null }) }
  assert.equal((await guardarGuion(raro, T1, null, 'x')).ok, false)
})

test('si la tabla aún no existe (migración sin aplicar) no hay guion propio: no se rompe el agente', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const q = {}
    for (const m of ['select', 'eq', 'order', 'limit', 'maybeSingle']) q[m] = () => q
    q.then = (res) => Promise.resolve({ data: null, error: { code, message: 'no existe' } }).then(res)
    const sb = { from: () => q }
    assert.deepEqual(await leerGuionActivo(sb, T1), { ok: true, texto: null })
    assert.deepEqual(await listarVersionesGuion(sb, T1), { ok: true, activa: null, versiones: [] })
  }
})
