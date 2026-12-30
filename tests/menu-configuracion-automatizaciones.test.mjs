// REGRESIÓN: el menú se reorganiza sin perder pantallas.
// - Actividad y Sugerencias viven dentro de Configuración, no en primer nivel.
// - Socios solo vive dentro de Analítica financiera (y su gestión se alcanza desde esa pantalla).
// - Las automatizaciones de toda la app tienen un solo lugar (/automatizaciones); los toques
//   automáticos salen de Producto y se llega a ellos desde ahí.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { NAV_SECTIONS, makeNavFilter, visibleNavItems } from '../lib/nav.ts'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const top = NAV_SECTIONS.flatMap((s) => s.items)
const hijos = top.flatMap((i) => i.children ?? [])
const seccion = (dept) => NAV_SECTIONS.find((s) => s.dept === dept)
const hijosDe = (href) => top.find((i) => i.href === href)?.children ?? []

test('Actividad y Sugerencias están dentro de Configuración y no en primer nivel', () => {
  const sistema = seccion('sistema')
  assert.equal(
    sistema.items.some((i) => i.href === '/actividad'),
    false,
    'Actividad sigue en primer nivel'
  )
  assert.equal(
    sistema.items.some((i) => i.href === '/settings/sugerencias'),
    false,
    'Sugerencias sigue en primer nivel'
  )
  const config = hijosDe('/settings').map((c) => c.href)
  assert.ok(config.includes('/actividad'), 'falta Actividad dentro de Configuración')
  assert.ok(config.includes('/settings/sugerencias'), 'falta Sugerencias dentro de Configuración')
})

test('Socios solo está dentro de Analítica financiera', () => {
  const finanzas = seccion('finanzas')
  assert.equal(
    finanzas.items.some((i) => i.href === '/finanzas/socios'),
    false,
    'Socios sigue suelto en Finanzas'
  )
  assert.ok(
    hijosDe('/finanzas/analitica/resumen').some((c) => c.href === '/finanzas/socios' && c.label === 'Socios'),
    'Socios no está entre las pantallas de Analítica financiera'
  )
  assert.equal(
    hijos.some((c) => c.href === '/settings/socios'),
    false,
    'Socios sigue duplicado en Configuración'
  )
  // La gestión no desaparece: se abre desde la propia pantalla de Socios.
  const pagina = read('app/[tenant]/finanzas/socios/page.tsx')
  assert.match(pagina, /\/settings\/socios/)
})

test('Automatizaciones es un lugar único y lo ve quien tiene alguna automatización', () => {
  const item = top.find((i) => i.href === '/automatizaciones')
  assert.ok(item, 'falta el ítem Automatizaciones')
  assert.equal(item.label, 'Automatizaciones')
  const ve = (rol) => visibleNavItems(makeNavFilter(rol)).some((i) => i.href === '/automatizaciones')
  assert.equal(ve('admin'), true)
  assert.equal(ve('csm'), true)
  assert.equal(ve('setter'), false)
})

test('Toques automáticos sale de Producto y se llega desde Automatizaciones', () => {
  assert.equal(
    top.some((i) => i.href === '/students/toques'),
    false,
    'Toques automáticos sigue en el menú departamental'
  )
  assert.equal(
    hijos.some((c) => c.href === '/students/toques'),
    false
  )
  const pagina = read('app/[tenant]/automatizaciones/page.tsx')
  assert.match(pagina, /\/students\/toques/)
  assert.match(pagina, /\/conversaciones\?tab=automatizaciones/)
  // La tarjeta de conversaciones solo la ve quien puede tocar la IA (admin/director).
  assert.match(pagina, /puede\(\['admin', 'director'\]\)/)
  // La página es accesible para CSM, que ve los toques automáticos.
  const permisos = read('lib/auth/permissions.ts')
  const csm = permisos.slice(permisos.indexOf('  csm: ['), permisos.indexOf('  // cobros ganó acceso'))
  assert.match(csm, /'\/automatizaciones'/)
})
