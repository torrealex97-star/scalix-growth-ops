import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { allowedPrefixesFor, puedeGestionarAlumnos } from '../lib/auth/permissions.ts'
import { makeNavFilter } from '../lib/nav.ts'
import { autorizaAlumnos, leerTambienCsm } from '../lib/auth/tambien-csm.ts'

const leer = (p) => readFileSync(p, 'utf8')
const MIG = 'supabase/migrations/20261209120000_csm_ve_alumnos.sql'

// Cliente falso de Supabase: solo el encadenado .from().select().eq().maybeSingle() que usa el helper.
const clienteFalso = (resultado) => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => resultado }) }) }),
})

test('la migración deja leer alumnos a csm O a quien tiene also_csm, sin abrirlo a otros roles ni al dinero', () => {
  const m = leer(MIG)
  assert.match(m, /ADD COLUMN IF NOT EXISTS also_csm boolean NOT NULL DEFAULT false/)
  assert.match(m, /\(r\.key = 'csm' OR u\.also_csm\)/)
  assert.doesNotMatch(m, /r\.key IN/)
  assert.match(m, /ALTER POLICY sales_select_scope ON public\.sales[\s\S]*\(select is_student_staff\(\)\)/)
  assert.match(
    m,
    /\(select is_student_staff\(\)\)\s+AND EXISTS \(SELECT 1 FROM sales s WHERE s\.contact_id = contacts\.id\)/
  )
  for (const rama of [
    'is_admin_or_director()',
    'is_team_scope_allowed()',
    'is_team_scheduling_scope_allowed()',
    'is_my_collaborator_sale(id)',
    'is_my_collaborator_row(id)',
    // Esta rama existe en la política viva: un ALTER POLICY copia la expresión entera y perderla quitaría
    // acceso a quien se lo dio a sí misma una cita (cold caller). Regresión real detectada en revisión.
    'a.cold_caller_id',
  ])
    assert.ok(m.includes(rama), `falta ${rama}`)
  assert.match(m, /GRANT EXECUTE ON FUNCTION public\.is_student_staff\(\) TO authenticated/)
  assert.doesNotMatch(m, /ON public\.(collections|commissions|stripe_payments|expenses)/)
})

test('un closer «también CSM» suma las pantallas de alumnos sin perder las de ventas', () => {
  const solo = allowedPrefixesFor('closer', null, null)
  const doble = allowedPrefixesFor('closer', null, null, true)
  assert.ok(!solo.includes('/students'))
  assert.ok(doble.includes('/students'))
  for (const p of solo) assert.ok(doble.includes(p), `perdió ${p}`)
  // También con permisos a medida por página: la capacidad se suma a la lista explícita.
  assert.ok(allowedPrefixesFor('closer', null, ['/crm/agendas'], true).includes('/students'))
  assert.ok(!allowedPrefixesFor('closer', null, ['/crm/agendas'], false).includes('/students'))
  // Liderazgo sigue sin restricción.
  assert.equal(allowedPrefixesFor('admin', null, null, true), undefined)
})

test('el menú enseña Alumnos al closer «también CSM» y no a un closer normal', () => {
  const alumnos = { href: '/students', label: 'Alumnos', roles: ['admin', 'director', 'manager', 'csm'] }
  assert.equal(makeNavFilter('closer')(alumnos), false)
  assert.equal(makeNavFilter('closer', null, null, false, true)(alumnos), true)
  // Su menú de ventas no cambia.
  const agendas = { href: '/crm/agendas', label: 'Agendas', roles: ['closer', 'setter'] }
  assert.equal(makeNavFilter('closer', null, null, false, true)(agendas), true)
})

test('las rutas de seguimiento admiten al rol de gestión o a la capacidad also_csm, y fallan cerradas', async () => {
  assert.equal(puedeGestionarAlumnos('csm'), true)
  assert.equal(puedeGestionarAlumnos('closer'), false)
  assert.equal(puedeGestionarAlumnos('closer', true), true)
  assert.equal(await autorizaAlumnos(clienteFalso({ data: { also_csm: true }, error: null }), 'closer', 'u1'), true)
  assert.equal(await autorizaAlumnos(clienteFalso({ data: { also_csm: false }, error: null }), 'closer', 'u1'), false)
  assert.equal(await autorizaAlumnos(clienteFalso({ data: { also_csm: false }, error: null }), 'csm', 'u1'), true)
  // Columna aún inexistente (código antes que migración) o fallo de lectura: sin capacidad, nunca un 500 ni un permiso.
  assert.equal(
    await leerTambienCsm(clienteFalso({ data: null, error: { message: 'column does not exist' } }), 'u1'),
    false
  )
  assert.equal(await autorizaAlumnos(clienteFalso({ data: null, error: { message: 'x' } }), 'closer', 'u1'), false)
  for (const f of [
    'app/api/[tenant]/evergreen/students/journey/route.ts',
    'app/api/[tenant]/evergreen/students/course-access/route.ts',
    'app/api/[tenant]/evergreen/sales/[id]/route.ts',
  ])
    assert.match(leer(f), /autorizaAlumnos\(/, f)
})

test('requireTenant no lee la columna nueva: no puede tumbar la API si el código llega antes que la migración', () => {
  assert.doesNotMatch(leer('lib/auth/requireTenant.ts'), /also_csm/)
})
