import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { MAX_REASIGNACION_MASIVA, normalizarIdsReasignacion } from '../lib/appointments/setter-masivo.ts'

test('normaliza: lote, id suelto, duplicados y vacíos', () => {
  assert.deepEqual(normalizarIdsReasignacion({ appointmentIds: ['a', ' b ', 'a', '', 7, null] }), ['a', 'b'])
  assert.deepEqual(normalizarIdsReasignacion({ appointmentId: 'x' }), ['x'])
  assert.deepEqual(normalizarIdsReasignacion({}), [])
  assert.deepEqual(normalizarIdsReasignacion({ appointmentIds: [] }), [])
})

test('normaliza: más del tope se rechaza (null), no se trunca', () => {
  const ids = Array.from({ length: MAX_REASIGNACION_MASIVA + 1 }, (_, i) => `id${i}`)
  assert.equal(normalizarIdsReasignacion({ appointmentIds: ids }), null)
  assert.equal(
    normalizarIdsReasignacion({ appointmentIds: ids.slice(0, MAX_REASIGNACION_MASIVA) })?.length,
    MAX_REASIGNACION_MASIVA
  )
})

test('ruta: solo liderazgo, acotada a la subcuenta y valida el setter una vez', () => {
  const src = readFileSync('app/api/[tenant]/evergreen/appointments/reassign-setter/route.ts', 'utf8')
  assert.match(src, /LEADERSHIP\.includes\(role\)/)
  assert.match(src, /\.in\('id', ids\)\s*\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(src, /\.in\('id', idsPropios\)\s*\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(src, /setterDeLaSubcuenta\(sb, t\.tenantId, setterId, t\.isSuperAdmin\)/)
})

test('pantalla: casillas y barra solo para liderazgo; asigna solo lo visible', () => {
  const src = readFileSync('app/[tenant]/crm/agendas/page.tsx', 'utf8')
  assert.match(src, /const canReasignarSetter = isLeadership\(currentUserRole as AppRole\)/)
  assert.match(src, /filteredAppointments\.filter\(\(a\) => selectedIds\.has\(a\.id\)\)/)
  assert.match(src, /appointmentIds: selectedVisible/)
})
