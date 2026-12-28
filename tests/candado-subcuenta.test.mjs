import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// NINGUNA RELACIÓN NUEVA SIN CANDADO ENTRE SUBCUENTAS.
//
// La migración del candado cubre las relaciones que existían ese día. Una migración posterior que
// enlace dos tablas tiene que volver a llamar al instalador DESPUÉS de crear la relación; si no, esa
// relación aceptaría un registro de otra subcuenta. Las claves compuestas con `tenant_id` ya lo
// impiden por sí solas.

const dir = join(dirname(dirname(fileURLToPath(import.meta.url))), 'supabase/migrations')
const CANDADO = '20261228120000_candado_subcuenta.sql'
const INSTALAR = /SELECT\s+public\.candado_subcuenta_instalar\(\)/gi

// Tablas sin subcuenta: enlazar a ellas no puede cruzar datos entre subcuentas.
const GLOBALES = new Set(['public.tenants', 'public.users', 'public.roles', 'auth.users'])

const sinComentarios = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')

function relacionesSinCandado(sqlOriginal) {
  const sql = sinComentarios(sqlOriginal)
  const ultimaInstalacion = [...sql.matchAll(INSTALAR)].at(-1)?.index ?? -1
  return [...sql.matchAll(/\bREFERENCES\s+(?:"?(\w+)"?\.)?"?(\w+)"?\s*(?:\(([^)]*)\))?/gi)]
    .filter((m) => {
      const tabla = `${m[1] ?? 'public'}.${m[2]}`.toLowerCase()
      const compuesta = /\btenant_id\b/i.test(m[3] ?? '')
      return !GLOBALES.has(tabla) && !compuesta && m.index > ultimaInstalacion
    })
    .map((m) => m[2])
}

test('el detector distingue una relación sin candado de una protegida', () => {
  const enlace = 'ALTER TABLE a ADD COLUMN sale_id uuid REFERENCES public.sales(id);'
  const instalar = 'SELECT public.candado_subcuenta_instalar();'
  assert.deepEqual(relacionesSinCandado(enlace), ['sales'])
  assert.deepEqual(relacionesSinCandado('x uuid references sales'), ['sales'])
  assert.deepEqual(relacionesSinCandado(`${enlace}\n${instalar}`), [])
  assert.deepEqual(
    relacionesSinCandado(`${instalar}\n${enlace}`),
    ['sales'],
    'instalar antes no cubre lo que viene después'
  )
  assert.deepEqual(relacionesSinCandado(`${enlace}\n-- ${instalar}`), ['sales'], 'un comentario no instala nada')
  assert.deepEqual(relacionesSinCandado('FOREIGN KEY (tenant_id, x) REFERENCES public.sales (tenant_id, id)'), [])
  assert.deepEqual(relacionesSinCandado('t uuid REFERENCES public.tenants(id), u uuid REFERENCES auth.users(id)'), [])
})

test('toda migración posterior al candado protege las relaciones que crea', () => {
  const ficheros = readdirSync(dir).filter((f) => f.endsWith('.sql'))
  assert.ok(ficheros.includes(CANDADO), 'falta la migración del candado')
  const malas = ficheros
    .filter((f) => f > CANDADO)
    .flatMap((f) => relacionesSinCandado(readFileSync(join(dir, f), 'utf8')).map((t) => `${f} → ${t}`))
  assert.deepEqual(malas, [], 'añade al final de la migración: SELECT public.candado_subcuenta_instalar();')
})
