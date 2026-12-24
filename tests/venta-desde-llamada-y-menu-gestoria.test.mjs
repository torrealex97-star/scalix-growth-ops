import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { makeNavFilter, navItemForRole, visibleNavItems, NAV_SECTIONS } from '../lib/nav.ts'
import { esUuid, filtroVentaDeCita, rutaAltaDesdeCita } from '../lib/sales/venta-de-cita.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const FACTURAS = '/finanzas/gastos-facturas/facturas'
const EXPORT = '/finanzas/gastos-facturas/gestoria'
const GASTOS = '/finanzas/gastos-facturas/gastos'
const cita = {
  id: '11111111-1111-4111-8111-111111111111',
  contact_id: '22222222-2222-4222-8222-222222222222',
  appointment_datetime: '2026-12-10T23:30:00Z',
}

const menu = (rol, dept, paginas) => {
  const visible = makeNavFilter(rol, dept, paginas)
  return visibleNavItems(visible).map((i) => navItemForRole(i, rol, visible))
}

test('C-17 · gestoría ve Facturas y el export, y nunca un enlace a Gastos', () => {
  const m = menu('gestoria')
  const grupo = m.find((i) => i.label === 'Facturas y gestoría')
  assert.equal(grupo?.href, FACTURAS)
  assert.ok(m.some((i) => i.label === 'Facturas') && m.some((i) => i.href === EXPORT))
  assert.ok(!m.some((i) => i.href === GASTOS))
  // Con permisos a medida, enlaza a la única que tiene.
  assert.equal(menu('gestoria', null, [EXPORT]).find((i) => i.label === 'Facturas y gestoría')?.href, EXPORT)
})

test('C-17 · el grupo de los demás roles no cambia', () => {
  const grupo = NAV_SECTIONS.flatMap((s) => s.items).find((i) => i.href === GASTOS)
  for (const rol of ['admin', 'director', 'manager', 'cobros', 'closer']) {
    assert.equal(navItemForRole(grupo, rol, makeNavFilter(rol)), grupo)
  }
  for (const rol of ['cobros', 'closer', 'csm', 'marketing']) assert.equal(makeNavFilter(rol)(grupo), false)
})

test('C-18 · la venta de la llamada es la vinculada, o la de esa persona sin cita desde ese día en España', () => {
  assert.equal(
    filtroVentaDeCita(cita),
    `appointment_id.eq.${cita.id},and(appointment_id.is.null,contact_id.eq.${cita.contact_id},sale_date.gte.2026-12-11)`
  )
  assert.equal(filtroVentaDeCita({ ...cita, contact_id: null }), `appointment_id.eq.${cita.id}`)
  assert.equal(esUuid(cita.id), true)
  assert.equal(esUuid(`${cita.id},status.eq.active`), false)
})

test('C-18 · el alta recibe persona y llamada, y vincula esa llamada', () => {
  assert.equal(
    rutaAltaDesdeCita('demo', cita.contact_id, cita.id),
    `/demo/ventas/registro/nueva?contact=${cita.contact_id}&appointment=${cita.id}`
  )
  const alta = leer('app/[tenant]/ventas/registro/nueva/page.tsx')
  assert.match(alta, /setCitaDeOrigen\(params\.get\('appointment'\)\)/)
  assert.match(alta, /appointments\.find\(\(row\) => row\.id === citaDeOrigen\) \?\?/)
})

test('C-18 · la ruta acota a la subcuenta, exige poder registrar ventas y no devuelve la venta', () => {
  const ruta = leer('app/api/[tenant]/evergreen/appointments/venta/route.ts')
  assert.match(ruta, /requirePantalla\(tenant, '\/ventas\/registro'\)/)
  assert.equal(ruta.match(/\.eq\('tenant_id', t\.tenantId\)/g)?.length, 2)
  assert.match(ruta, /NextResponse\.json\(\{ registrada: ventas\.length > 0 \}\)/)
})
