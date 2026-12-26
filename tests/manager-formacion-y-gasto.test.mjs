import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { gastoDelMes } from '../lib/ads/gasto-mensual.ts'
import { allowedPrefixesFor, rolesDeDepartamento } from '../lib/auth/permissions.ts'
import { gestionFormacion, puedeGestionarCurso } from '../lib/formacion/gestion.ts'
import { makeNavFilter, visibleNavItems } from '../lib/nav.ts'

const leer = (r) => readFileSync(join(import.meta.dirname, '..', r), 'utf8')
const manager = (departamentos) => gestionFormacion({ administra: false, rol: 'manager', departamentos })

// ---------------------------------------------------------------- gasto de campañas (C-15)
test('gasto del mes: el acumulado no se cuenta dos veces', () => {
  assert.equal(gastoDelMes(300, []), 300)
  assert.equal(gastoDelMes(500, [300]), 200)
  assert.equal(gastoDelMes(500, [300, 200]), 0)
  assert.equal(gastoDelMes(0.3, [0.1]), 0.2, 'sin restos de coma flotante')
  assert.equal(gastoDelMes(100, [300]), null, 'acumulado menor que lo ya apuntado: no se inventa un gasto negativo')
})

test('API gasto: el importe sale de la campaña guardada, con subcuenta en cada consulta y sin Meta', () => {
  const api = leer('app/api/[tenant]/evergreen/campanas/gasto/route.ts')
  assert.match(api, /requirePantalla\(tenant, '\/marketing\/adquisicion\/campanas'\)/)
  assert.match(api, /const ROLES = \['admin', 'director', 'marketing'\]/)
  assert.match(api, /t\.role === 'manager' && t\.rolGlobal === 'manager'/, 'manager sí; director recortado, no')
  assert.doesNotMatch(api, /body\??\.(adspend|amount|importe|period|tenant)/, 'nada de importes en la petición')
  assert.match(api, /provider === 'meta'/)
  assert.equal(api.split(".eq('tenant_id', t.tenantId)").length - 1, 2)
  assert.match(api, /tenant_id: t\.tenantId/)
})

// ---------------------------------------------------------------- formación para admin y managers (C-13)
test('gestión: administración y manager gestionan todo; manager de cold calling solo sus cold callers; el resto, nada', () => {
  assert.deepEqual(gestionFormacion({ administra: true, rol: 'admin', departamentos: null }), {
    roles: null,
    ambito: null,
  })
  for (const d of [null, [], ['marketing'], ['sistema']]) assert.deepEqual(manager(d), { roles: null, ambito: null })
  for (const rol of ['closer', 'setter', 'director', null])
    assert.equal(gestionFormacion({ administra: false, rol, departamentos: ['ventas'] }), null, String(rol))
  assert.deepEqual(gestionFormacion({ administra: false, rol: 'cold_calling_manager', departamentos: null }), {
    roles: ['cold_caller'],
    ambito: 'cold calling',
  })
})

test('admin y manager pueden elegir cualquier público, incluido todo el equipo; el manager de cold calling no', () => {
  const g = manager(null)
  for (const publico of [null, [], ['closer', 'setter'], ['editor', 'closer'], ['manager']])
    assert.ok(puedeGestionarCurso(g, publico), JSON.stringify(publico))
  const cc = gestionFormacion({ administra: false, rol: 'cold_calling_manager', departamentos: null })
  assert.ok(puedeGestionarCurso(cc, ['cold_caller']))
  for (const publico of [null, [], ['closer'], ['cold_caller', 'closer']])
    assert.ok(!puedeGestionarCurso(cc, publico), JSON.stringify(publico))
  assert.ok(rolesDeDepartamento('ventas').every((r) => !['admin', 'director', 'manager'].includes(r)))
})

test('API formación: el ámbito acotado se comprueba antes de cualquier escritura', () => {
  const api = leer('app/api/[tenant]/evergreen/formacion/route.ts')
  const post = api.slice(api.indexOf('export async function POST'))
  const ambito = post.indexOf('if (gestion.roles !== null)')
  assert.ok(ambito > 0 && ambito < post.indexOf('switch (body.action)'))
  assert.match(
    api,
    /return \{ gestion: gestionFormacion\(\{ administra: t\.administraTenant, rol: t\.rolGlobal \}\) \}/
  )
  assert.match(
    api,
    /!t\.administraTenant && !gestionar/,
    'al gestionar no se ocultan pantallas: se borrarían al guardar'
  )
})

test('asignar departamento a un manager no le cambia el menú; a otro rol sí lo acota, como siempre', () => {
  assert.equal(allowedPrefixesFor('manager', ['ventas'], null), undefined)
  const menu = (d) => visibleNavItems(makeNavFilter('manager', d)).map((i) => i.href)
  assert.deepEqual(menu(['ventas']), menu(null))
  assert.ok(allowedPrefixesFor('closer', ['marketing'], null)?.length)
})

// ---------------------------------------------------------------- permisos pendientes de aplicar (C-11 y C-14)
test('migración del manager: crea y edita, no borra, no toca gastos ni contratos de equipo', () => {
  const sql = leer('supabase/migrations/20261224100000_manager_crea_su_trabajo.sql').replace(/--.*$/gm, '')
  assert.doesNotMatch(sql, /expenses|FOR ALL|FOR DELETE|DROP|ALTER/i)
  for (const p of sql.split(';').filter((s) => /ON public\.contracts/.test(s))) assert.match(p, /'equipo'/)
  assert.doesNotMatch(sql.replaceAll('(SELECT public.get_my_role())', ''), /get_my_role/, 'rol siempre en InitPlan')
})

test('C-04 · una campaña manual sin fecha de inicio no desaparece del filtro «este mes»', () => {
  const p = leer('app/[tenant]/marketing/adquisicion/campanas/page.tsx')
  assert.match(p, /inPeriod\(c\.start_date \?\? c\.created_at, range\)/)
})

test('«Nueva campaña» solo sale a quien la base de datos deja crearla: no a adscripción', () => {
  const p = leer('app/[tenant]/marketing/adquisicion/campanas/page.tsx')
  assert.match(p, /\['admin', 'director', 'manager', 'marketing'\]\.includes\(sesion\.rol/)
  assert.match(p, /\{puedeCrear && \(\s*<button\s+onClick=\{\(\) => setShowNew\(true\)\}/)
})

test('customer success: ve contratos de alumnos, nunca los de equipo', () => {
  const menu = visibleNavItems(makeNavFilter('csm')).map((i) => i.href)
  assert.ok(allowedPrefixesFor('csm')?.includes('/contratos'))
  assert.ok(menu.includes('/contratos'))
  assert.ok(!menu.includes('/contratos/equipo') && !menu.includes('/contratos/plantillas'))
  assert.match(leer('app/[tenant]/contratos/page.tsx'), /\.neq\('kind', 'equipo'\)/)
  assert.match(
    leer('app/[tenant]/layout.tsx'),
    /LEADERSHIP_ONLY_PREFIXES = \['\/contratos\/equipo', '\/contratos\/plantillas'\]/
  )
  assert.ok(!allowedPrefixesFor('closer', null, null, true)?.includes('/contratos'), 'a un closer le saldría vacía')
  const sql = leer('supabase/migrations/20261224101000_csm_sin_contratos_de_equipo.sql').replace(/--.*$/gm, '')
  const politicas = sql.split(';').filter((s) => /CREATE POLICY/.test(s))
  assert.equal(politicas.length, 4)
  for (const p of politicas) assert.match(p, /AS RESTRICTIVE/)
})

test('guion de un editor: la pieza nace a su nombre', () => {
  assert.match(leer('components/os/ScriptQueue.tsx'), /sesion\?\.rol === 'editor' \? \{ assigned_to: sesion\.userId \}/)
})
