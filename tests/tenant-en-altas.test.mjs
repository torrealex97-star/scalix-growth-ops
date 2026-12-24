import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { altasSinTenant, tablasQueExigenTenant } from './helpers/altas-sin-tenant.mjs'

// TODA ALTA DICE A QUÉ SUBCUENTA PERTENECE.
//
// `tenant_id` es NOT NULL y sin valor por defecto: un alta que lo olvida la rechaza la base de datos.
// `tenant-en-consultas.test.mjs` cubre lecturas y borrados, no altas; por eso se colaron siete
// (contenido, guiones, contratos, campañas, notas, objetivos y vistas).

const root = dirname(dirname(fileURLToPath(import.meta.url)))

const T = new Set(['targets'])
const CASOS = [
  ["sb.from('targets').insert({ name: 'a' })", 1],
  ["sb.from('targets').insert({ tenant_id: t, name: 'a' })", 0],
  ["sb.from('targets').upsert({ name: 'a' }, { onConflict: 'id' })", 1],
  ["const p = { name: 'a' }; sb.from('targets').insert({ ...p, x: 1 })", 1],
  ["const p = { tenant_id: t }; sb.from('targets').insert({ ...p, x: 1 })", 0],
  ["sb.from('targets').insert(xs.map((x) => ({ tenant_id: t, x })))", 0],
  ["sb.from('targets').insert(xs.map((x) => ({ x })))", 1],
  ["sb.from('targets').insert([{ name: 'a' }])", 1],
  ["sb.from('targets').insert([{ tenant_id: t }, { name: 'a' }])", 1],
  ["function f(filas) { sb.from('targets').insert(filas) }", 1],
  ["sb.from('roles').insert({ name: 'a' })", 0],
]
for (const [fuente, n] of CASOS) test(`detector: ${fuente}`, () => assert.equal(altasSinTenant(fuente, T).length, n))

// Excepciones CERRADAS. Clave: `fichero|tabla`. Cada una dice por qué se permite.
const RUTAS = 'app/api/[tenant]/evergreen'
const EXCEPCIONES = {
  'app/[tenant]/marketing/adquisicion/campanas/page.tsx|campaigns':
    'PENDIENTE (ficha C-04): arreglarla sin el aviso C-09 ocultaría a marketing que el gasto no se apunta',
  [`${RUTAS}/collections/[id]/route.ts|commissions`]:
    'reinserta la copia íntegra de las comisiones leídas de esta misma subcuenta',
  [`${RUTAS}/commissions/invoices/route.ts|expenses`]: 'la fila sale de construirGastoFactura, que pone tenant_id',
  [`${RUTAS}/instagram/competitors/route.ts|ig_competitor_media`]: 'la fila sale de mapRow, que pone tenant_id',
  [`${RUTAS}/stripe-backfill/registrar/route.ts|sales`]: 'la fila sale de buildSaleFromPayments, que pone tenant_id',
  [`${RUTAS}/stripe-backfill/registrar/route.ts|collections`]: 'la fila sale de buildCollection, que pone tenant_id',
  [`${RUTAS}/webhooks/stripe/route.ts|canonical_events`]: 'la fila sale de hechoDesdeSobre, que pone tenant_id',
}

function ficheros(dir, acc = []) {
  for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, e.name)
    if (e.isDirectory()) ficheros(rel, acc)
    else if (/\.(ts|tsx)$/.test(e.name)) acc.push(rel)
  }
  return acc
}

const tablas = tablasQueExigenTenant(readFileSync(join(root, 'lib/types/database-generated.ts'), 'utf8'))
const infractores = [...ficheros('app'), ...ficheros('components')].flatMap((f) =>
  altasSinTenant(readFileSync(join(root, f), 'utf8'), tablas).map((a) => ({ clave: `${f}|${a.tabla}`, linea: a.linea }))
)

test('la lista de tablas se lee de los tipos generados', () => {
  for (const t of ['content_items', 'contracts', 'campaigns', 'contact_notes', 'targets', 'saved_dashboard_views'])
    assert.ok(tablas.has(t), `falta ${t}`)
})

test('ninguna alta de la app olvida la subcuenta', () => {
  assert.deepEqual(
    infractores
      .filter((i) => !(i.clave in EXCEPCIONES))
      .map((i) => `${i.clave.replace('|', ' → ')} (línea ${i.linea})`),
    [],
    'falta tenant_id en el alta: la base de datos la rechazará'
  )
})

test('las excepciones siguen siendo necesarias', () => {
  const vivas = new Set(infractores.map((i) => i.clave))
  for (const clave of Object.keys(EXCEPCIONES)) assert.ok(vivas.has(clave), `"${clave}" ya está resuelta: quítala`)
})
