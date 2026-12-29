import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
// Los comentarios explican justo lo que estos tests prohíben, así que se quitan antes de buscar:
// si no, un test pasaría o fallaría por el texto de una explicación.
const sinComentarios = (src) => src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

const ROUTE = 'app/api/[tenant]/evergreen/fathom-revision/route.ts'
const PAGE = 'app/[tenant]/crm/fathom-revision/page.tsx'
const LAYOUT = 'app/[tenant]/crm/fathom-revision/layout.tsx'
const CRM_LAYOUT = 'app/[tenant]/crm/layout.tsx'
const GUARD = 'lib/auth/fathom-revision.ts'
const UNIT_ECONOMICS = 'app/[tenant]/unit-economics/page.tsx'
const MIGRACION_RLS = 'supabase/migrations/20261228130000_fathom_review_select_solo_direccion.sql'
const sinComentariosSql = (src) => src.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
const sentencia = (sql, inicio) => sql.match(new RegExp(`${inicio}[\\s\\S]*?\\);`, 'i'))?.[0] ?? ''

// La cola existe precisamente porque el matcher se NIEGA a elegir cuando hay empate. Si la ruta que
// la resuelve eligiera sola (el primer candidato, el más cercano, el último…) volveríamos al fallo
// original por la puerta de atrás, y encima con aspecto de decisión humana.
test('resolver exige una cita elegida: nunca se elige sola', () => {
  const route = sinComentarios(read(ROUTE))
  assert.match(route, /if \(!body\.appointmentId\)/, 'la ruta no exige appointmentId para asignar')
  assert.doesNotMatch(route, /candidate_appointment_ids\[0\]/, 'la ruta coge el primer candidato por su cuenta')
  assert.doesNotMatch(route, /decideMatch/, 'la resolución manual no debe volver a pasar por el matcher')

  const page = sinComentarios(read(PAGE))
  // Ni la pantalla debe preseleccionar: un radio marcado por defecto es una decisión tomada por el
  // sistema que la persona puede confirmar sin mirar.
  assert.doesNotMatch(page, /useState<Record<string, string>>\(\{\s*\[/, 'la pantalla preselecciona una candidata')
  assert.match(
    page,
    /disabled=\{working === item\.id \|\| !choice\[item\.id\]\}/,
    'el botón de asignar no exige elección'
  )
})

// El tenant sale de la URL y lo valida requireTenant. Si saliera del body, cualquiera podría
// resolver casos de otra subcuenta cambiando un campo del JSON.
test('el tenant sale de los params y nunca del body', () => {
  const route = sinComentarios(read(ROUTE))
  assert.match(route, /const \{ tenant \} = await params/)
  assert.doesNotMatch(route, /body\.(tenant|tenantId|tenant_id)/)
  // Toda consulta a las dos tablas va filtrada por el tenant de la sesión, porque el cliente es
  // service_role y no pasa por RLS.
  const consultas = [...route.matchAll(/\.from\('(fathom_match_review|appointments)'\)/g)]
  assert.ok(consultas.length >= 5, 'no se han encontrado las consultas esperadas')
  const filtros = [...route.matchAll(/\.eq\('tenant_id', (?:tenantId|session\.tenantId)\)/g)]
  assert.ok(
    filtros.length >= consultas.length,
    `hay ${consultas.length} consultas a tablas con tenant_id y solo ${filtros.length} filtros por tenant`
  )
})

// Leer y resolver la cola son la misma decisión de acceso: GET y POST usan el mismo guard, que
// solo permite admin, dirección y superadmin.
test('la API usa el mismo guard para leer y resolver: solo admin, dirección y superadmin', () => {
  const route = sinComentarios(read(ROUTE))
  const get = route.slice(route.indexOf('export async function GET'), route.indexOf('export async function POST'))
  const post = route.slice(route.indexOf('export async function POST'))
  assert.match(get, /exigirAccesoRevision\(session\)/, 'el GET no comprueba el acceso')
  assert.match(post, /exigirAccesoRevision\(session\)/, 'el POST no usa el mismo guard que el GET')
  assert.match(route, /acceso === 'denegado'[\s\S]{0,200}status: 403/, 'el guard no devuelve 403')
  assert.match(route, /acceso === 'error'[\s\S]{0,200}status: 500/, 'el guard no falla cerrado')
  assert.match(route, /Solo admin o dirección pueden ver o resolver/, 'el 403 no explica el conjunto de roles')
  assert.doesNotMatch(sinComentarios(read(PAGE)), /canResolve/, 'la pantalla conserva un permiso redundante')
})

// Ocultar la pestaña no bloquea la URL directa: la página tiene que redirigir en servidor y la API
// tiene que negar la lectura. Todos los lados comparten el mismo guard y el mismo conjunto de roles.
test('solo admin, dirección y superadmin entran; el resto y las colaboradoras quedan fuera', () => {
  const guard = sinComentarios(read(GUARD))
  assert.match(guard, /if \(sesion\.isSuperAdmin\) return 'permitido'/)
  assert.match(
    guard,
    /if \(sesion\.role !== 'admin' && sesion\.role !== 'director'\) return 'denegado'/,
    'el guard no limita a admin y dirección'
  )
  assert.doesNotMatch(guard, /'setter'|'affiliate'|'manager'/, 'el guard usa otro conjunto de roles')
  assert.match(guard, /from\('collaborator_profiles'\)/, 'el guard no comprueba la ficha de colaboradora')
  assert.match(guard, /\.eq\('tenant_id', sesion\.tenantId\)/, 'la ficha no se filtra por subcuenta')
  assert.match(guard, /\.eq\('user_id', sesion\.userId\)/, 'la ficha no se filtra por persona')
  assert.match(guard, /if \(error\) return 'error'/, 'el guard no falla cerrado si no puede leer la ficha')

  const layout = sinComentarios(read(LAYOUT))
  assert.match(layout, /^import \{ redirect \} from 'next\/navigation'/m, 'la página debe redirigir en servidor')
  assert.doesNotMatch(layout, /'use client'/, 'el guard de página no puede ser cliente')
  assert.match(layout, /accesoRevisionFathom\(session\)/, 'el layout no comprueba el acceso')
  assert.match(
    layout,
    /if \(acceso !== 'permitido'\)[\s\S]{0,120}redirect\(`\/\$\{tenant\}\/crm\/agendas`\)/,
    'el layout no redirige cuando se deniega el acceso'
  )

  const crm = sinComentarios(read(CRM_LAYOUT))
  assert.match(crm, /!esColab/, 'la pestaña no se oculta a las colaboradoras')
  assert.match(
    crm,
    /sesion\.isSuperAdmin \|\| sesion\.rol === 'admin' \|\| sesion\.rol === 'director'/,
    'la pestaña no usa el mismo conjunto de roles'
  )
})

// La API bloquea la lectura, pero la tabla seguía siendo legible por PostgREST con la sesión del
// usuario: la policy antigua permitía SELECT a cualquier miembro del tenant. La nueva deja solo a
// admin, dirección y superadmin, con el rol acotado a la subcuenta.
test('RLS: fathom_match_review solo la leen admin, dirección y superadmin', () => {
  const sql = sinComentariosSql(read(MIGRACION_RLS))
  const acotado = (bloque, nombre) => {
    assert.ok(bloque, `falta ${nombre}`)
    assert.match(bloque, /is_super_admin\(\)/, `${nombre} no permite al superadmin`)
    assert.match(bloque, /tenant_id IN \(SELECT public\.auth_tenant_ids\(\)\)/, `${nombre} no acota por subcuenta`)
    assert.match(
      bloque,
      /rol_en_tenant\(tenant_id\) IN \('admin', 'director'\)/,
      `${nombre} no limita por rol efectivo`
    )
    assert.doesNotMatch(bloque, /get_my_role\(\)\s+IS NOT NULL/i, `${nombre} acepta a cualquier miembro`)
    assert.doesNotMatch(bloque, /is_admin_or_director\(\)/i, `${nombre} usa el rol global sin acotar`)
  }

  for (const policy of ['fathom_review_select_team', 'fathom_review_admin_write']) {
    assert.match(
      sql,
      new RegExp(`DROP POLICY IF EXISTS ${policy} ON public\\.fathom_match_review`, 'i'),
      `se queda ${policy}`
    )
  }

  const select = sentencia(sql, 'CREATE POLICY fathom_review_select_team')
  assert.match(select, /ON public\.fathom_match_review\s+FOR SELECT TO authenticated/i)
  acotado(select, 'la lectura')

  // La policy FOR ALL de escritura también concedía SELECT; se acota entera: USING y WITH CHECK.
  const admin = sentencia(sql, 'CREATE POLICY fathom_review_admin_write')
  assert.match(admin, /FOR ALL TO authenticated/i)
  const corte = admin.search(/WITH CHECK/i)
  assert.ok(corte > 0, 'la policy de escritura no tiene WITH CHECK')
  acotado(admin.slice(0, corte), 'el USING de escritura')
  acotado(admin.slice(corte), 'el WITH CHECK de escritura')

  // Setter y colaboradora no aparecen como roles permitidos, y el aislamiento por subcuenta se queda.
  assert.doesNotMatch(sql, /'setter'|'affiliate'|'manager'/)
  assert.doesNotMatch(sql, /DROP POLICY IF EXISTS fathom_review_tenant_isolation/i)
})

// La RLS deja leer la cola solo a admin, dirección y superadmin. Unit Economics leía la tabla
// directo con la sesión del usuario: un manager habría recibido 0 filas sin error y una métrica
// incompleta. La métrica no se pinta ahí, así que se oculta quitando la lectura directa.
test('unit-economics no lee fathom_match_review directo (manager no ve métrica incompleta)', () => {
  const page = sinComentarios(read(UNIT_ECONOMICS))
  assert.doesNotMatch(page, /from\('fathom_match_review'\)/, 'la pantalla sigue leyendo la cola directo')
  assert.doesNotMatch(page, /buildSalesOverview\(/, 'la pantalla sigue calculando la métrica de llamadas sin cita')
  assert.doesNotMatch(page, /fathomSueltas|fathomVisible/, 'quedan restos de la métrica de Fathom')
})

// Supabase no da error cuando un UPDATE afecta a 0 filas: sin .select() daríamos por escrito lo que
// RLS, un id obsoleto o una condición de carrera dejaron sin tocar.
test('toda escritura comprueba las filas afectadas', () => {
  const route = sinComentarios(read(ROUTE))
  const updates = [...route.matchAll(/\.update\(/g)].length
  const selects = [...route.matchAll(/\.select\('id'\)/g)].length
  assert.ok(selects >= updates, `hay ${updates} updates y solo ${selects} comprobaciones de filas`)
  assert.match(route, /updated\.length === 0/, 'no se comprueba el resultado del update de la cita')
  // Cerrar el caso solo si sigue pendiente: dos personas resolviendo a la vez no deben pisarse.
  assert.match(route, /\.eq\('status', 'pendiente'\)/)
})

// El fallo que creó esta cola era escribir la misma llamada en N citas. Resolver a mano no puede
// reproducirlo, ni pisar la transcripción de otra llamada ya importada en la cita elegida.
test('resolver no puede duplicar una llamada ni pisar otra', () => {
  const route = sinComentarios(read(ROUTE))
  assert.match(route, /cita_ocupada/, 'no se comprueba que la cita ya tenga otra llamada')
  assert.match(route, /llamada_ya_atribuida/, 'no se comprueba que la llamada esté ya en otra cita')
  assert.match(route, /\.neq\('id', appointmentId\)/, 'la comprobación de duplicado no excluye la propia cita')
})

// Si la reunión no aparece en las páginas recorridas de Fathom, no se sabe si tiene transcripción o
// no. Decir "sin transcripción" sería afirmar algo no comprobado: la misma regla que "un hueco no es
// un cero" aplicada a un texto.
test('no se afirma que no hay transcripción cuando solo es que no se encontró', () => {
  const route = sinComentarios(read(ROUTE))
  assert.match(route, /no_encontrada_en_fathom/)
  assert.match(route, /la_reunion_no_tiene/)
  assert.match(route, /transcript_status: 'pendiente'/, 'la cita debería quedar pendiente de transcribir')
  const page = read(PAGE)
  assert.match(page, /no apareció en las últimas/, 'la pantalla no explica el caso de "no encontrada"')
})

// El sync salta los casos que ya están en la cola para no pisar la decisión humana. Por eso la
// transcripción tiene que traerla la resolución: si no, no llegaría nunca.
test('la resolución trae la transcripción porque el sync ya no volverá a por ella', () => {
  assert.match(read(ROUTE), /findMeetingById/)
  const sync = read('lib/fathom/sync-subcuenta.ts')
  assert.match(sync, /ya_en_revision\+\+/, 'el sync ya no salta los casos en revisión')
})

// El formato de la transcripción y el acceso a la API viven en un solo módulo: antes estaban inline
// en el sync, y la resolución habría acabado con una segunda versión divergiendo.
test('el acceso a Fathom está en un único módulo compartido', () => {
  const helper = read('lib/fathom/meetings.ts')
  assert.match(helper, /api\.fathom\.ai\/external\/v1\/meetings/)
  const sync = read('app/api/[tenant]/evergreen/settings/integraciones/history-sync/route.ts')
  assert.doesNotMatch(
    sinComentarios(sync),
    /api\.fathom\.ai/,
    'el sync vuelve a construir la URL de Fathom por su cuenta'
  )
  assert.match(read('lib/fathom/sync-subcuenta.ts'), /from '@\/lib\/fathom\/meetings'/)
  assert.match(sync, /from '@\/lib\/fathom\/sync-subcuenta'/)
})

test('la ruta y la pantalla están registradas en el menú y en los permisos, con los roles de dirección', () => {
  const nav = read('lib/nav.ts')
  assert.match(nav, /href: '\/crm\/fathom-revision'/)
  assert.match(
    nav,
    /href: '\/crm\/fathom-revision',\s*icon: Mic,\s*roles: \['admin', 'director'\]/,
    'el menú no usa el mismo conjunto de roles'
  )
  assert.match(read('lib/auth/permissions.ts'), /href: '\/crm\/fathom-revision'/)
})
