import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (r) => readFileSync(r, 'utf8')

test('reassign-setter valida que el setter pertenezca a la subcuenta (no solo el rol)', () => {
  const ruta = leer('app/api/[tenant]/evergreen/appointments/reassign-setter/route.ts')
  assert.match(ruta, /setterDeLaSubcuenta\(sb, t\.tenantId, setterId, t\.isSuperAdmin\)/)
  const helper = leer('lib/appointments/closer.ts')
  const cuerpo = helper.slice(helper.indexOf('export async function setterDeLaSubcuenta'))
  assert.match(cuerpo, /from\('tenant_members'\)/)
  assert.match(cuerpo, /\.eq\('tenant_id', tenantId\)/)
})

test('el detalle de agenda enseña «Asignar»/«Cambiar» y avisa cuando falta setter o closer', () => {
  const ui = leer('components/appointments/AppointmentDetail.tsx')
  for (const quien of ['closer', 'setter']) {
    assert.match(ui, new RegExp(`Sin ${quien}`))
  }
  assert.match(ui, /'Asignar'/)
})

test('la lista de agendas filtra por «sin setter» y «sin closer»', () => {
  const pagina = leer('app/[tenant]/crm/agendas/page.tsx')
  assert.match(pagina, /Sin setter asignado/)
  assert.match(pagina, /Sin closer asignado/)
  assert.match(pagina, /setterFilter === '__none__'/)
  assert.match(pagina, /closerFilter === '__none__'/)
})
