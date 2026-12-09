import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (p) => readFileSync(p, 'utf8')
const MIG = 'supabase/migrations/20261209120000_csm_ve_alumnos.sql'

test('CSM lee las ventas de la subcuenta y los contactos que tienen venta (solo lectura, solo csm)', () => {
  const m = leer(MIG)
  assert.match(m, /r\.key = 'csm'/)
  assert.doesNotMatch(m, /r\.key IN/, 'el helper no puede abrirse a otros roles')
  assert.match(m, /ALTER POLICY sales_select_scope ON public\.sales[\s\S]*\(select is_student_staff\(\)\)/)
  assert.match(
    m,
    /\(select is_student_staff\(\)\)\s+AND EXISTS \(SELECT 1 FROM sales s WHERE s\.contact_id = contacts\.id\)/
  )
  // Se conservan las ramas anteriores: ni closer, ni liderazgo, ni colaboradores pierden nada.
  for (const rama of [
    'is_admin_or_director()',
    'is_team_scope_allowed()',
    'is_team_scheduling_scope_allowed()',
    'is_my_collaborator_sale(id)',
    'is_my_collaborator_row(id)',
  ])
    assert.ok(m.includes(rama), `falta ${rama}`)
  assert.match(m, /GRANT EXECUTE ON FUNCTION public\.is_student_staff\(\) TO authenticated/)
  assert.doesNotMatch(m, /ON public\.(collections|commissions|stripe_payments|expenses)/, 'no toca dinero')
})

test('las APIs de seguimiento de alumnos ya admiten a csm', () => {
  for (const f of [
    'app/api/[tenant]/evergreen/students/journey/route.ts',
    'app/api/[tenant]/evergreen/students/course-access/route.ts',
    'app/api/[tenant]/evergreen/sales/[id]/route.ts',
  ])
    assert.match(leer(f), /ALLOWED_ROLES = \[[^\]]*'csm'/, f)
})
