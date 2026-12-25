import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { MAX_ACCESOS, accesoActivo, accesosMovil } from '../lib/nav-movil.ts'
import { makeNavFilter } from '../lib/nav.ts'

const ROLES = [
  'admin',
  'director',
  'manager',
  'closer',
  'setter',
  'triager',
  'cold_caller',
  'cold_calling_manager',
  'affiliate',
  'marketing',
  'adscripcion',
  'editor',
  'csm',
  'cobros',
  'gestoria',
]
const accesos = (rol, paginas = null) => accesosMovil(rol, makeNavFilter(rol, null, paginas, false, false))

test('cada rol tiene accesos, sin repetir y como mucho cuatro', () => {
  for (const rol of ROLES) {
    const a = accesos(rol)
    assert.ok(a.length >= 1 && a.length <= MAX_ACCESOS, `${rol}: ${a.length}`)
    assert.equal(new Set(a.map((x) => x.href)).size, a.length, rol)
    assert.equal(new Set(a.map((x) => x.label)).size, a.length, `${rol}: dos accesos con el mismo nombre`)
  }
})

test('la barra solo enseña lo que ese rol ya ve en su menú', () => {
  const dinero = (rol) => accesos(rol).some((a) => a.href.startsWith('/finanzas'))
  for (const rol of ['closer', 'setter', 'editor', 'marketing', 'affiliate']) assert.equal(dinero(rol), false, rol)
  assert.equal(accesos('editor')[0].href, '/marketing/contenido')
  assert.equal(accesos('cold_caller')[0].href, '/llamadas')
  // Con páginas a medida no se cuela nada más.
  const ve = makeNavFilter('closer', null, ['/crm/agendas'], false, false)
  for (const a of accesos('closer', ['/crm/agendas'])) assert.equal(ve(a), true, a.href)
})

test('se enciende un solo acceso, el más concreto', () => {
  const a = accesos('csm')
  assert.equal(accesoActivo(a, '/students/atencion'), '/students/atencion')
  assert.equal(accesoActivo(a, '/students/kpis'), '/students')
  assert.equal(accesoActivo(a, '/ventas/registro'), null)
  // «Finanzas» es toda la sección.
  assert.equal(accesoActivo(accesos('admin'), '/finanzas/cobros/devoluciones'), '/finanzas/analitica/resumen')
})

test('la app se puede instalar: los iconos del manifiesto existen', () => {
  const rutas = [...readFileSync('app/manifest.ts', 'utf8').matchAll(/src: '([^']+)'/g)].map((m) => m[1])
  assert.ok(rutas.length >= 2)
  for (const r of [...rutas, '/icono-180.png']) assert.ok(existsSync(`public${r}`), r)
})

test('cada compilación rehace los estilos: la caché de webpack publicaba el CSS anterior', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.match(scripts.prebuild, /\.next\/cache\/webpack/)
})
