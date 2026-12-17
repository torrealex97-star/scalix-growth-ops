import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// W3/W1 — LA MISMA REGLA EN LOS SITIOS QUE FALTABAN: UN FALLO DE LECTURA NO ES «SIN PERMISOS».
//
// El barrido del 28-nov encontró seis sitios que leían el rol (o la subcuenta) sin mirar
// `{ error }`. Como el rol salía `undefined`, la respuesta era 403 «No autorizado» (o 401, o 404
// «Subcuenta no encontrada»): se culpaba a los permisos de la persona de un fallo de BD, y el
// reintento no ocurría porque el cliente no distingue ese 403 de uno real.
//
// Cubre: `collections/[id]` (dinero), el disparo manual de `cron/sequra-morosos`, `suggestions`
// (el alcance de la lista), `documents/{override,register}` (documentos legales) y el camino cron
// de `eventos/replay`.

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(join(raiz, p), 'utf8')
const limpiar = (s) => s.replace(/\s+/g, ' ')

const ADMIN = 'app/api/[tenant]/evergreen'

test('collections/[id]: un fallo al leer el rol es 500, no 403 «Sin permisos»', () => {
  const src = limpiar(leer(`${ADMIN}/collections/[id]/route.ts`))
  assert.match(src, /const \{ data, error: rolErr \} = await sb\.from\('users'\)\.select\('roles\(key\)'\)/)
  assert.match(src, /if \(rolErr\) return \{ error: `No se pudo comprobar el rol: \$\{rolErr\.message\}`, status: 500/)
  assert.ok(src.indexOf('if (rolErr)') < src.indexOf("'Sin permisos'"), 'el 500 va antes del 403 de permisos')
})

test('cron/sequra-morosos (manual): un fallo al leer el rol es 500, no 401', () => {
  const src = limpiar(leer(`${ADMIN}/cron/sequra-morosos/route.ts`))
  assert.match(src, /const \{ data, error: rolErr \} = await sb\.from\('users'\)\.select\('roles\(key\)'\)/)
  assert.match(src, /if \(rolErr\) \{[\s\S]{0,160}status: 500/)
  assert.ok(src.indexOf('if (rolErr)') < src.indexOf("if (!(role === 'admin'"), 'el 500 va antes del 401 por rol')
})

test('suggestions: sin rol fiable no se decide el alcance de la lista', () => {
  const src = limpiar(leer(`${ADMIN}/suggestions/route.ts`))
  assert.match(src, /async function getRole\([\s\S]{0,200}const \{ data, error \} = await sb/)
  assert.match(src, /if \(error\) throw new Error\(`No se pudo comprobar el rol: \$\{error\.message\}`\)/)
  // La ruta ya convierte la excepción en 500; lo que no puede es seguir con `role = null`.
  assert.match(src, /catch \(err\) \{[\s\S]{0,200}status: 500/)
})

test('documents/{override,register}: el rol de los documentos legales se lee con error', () => {
  for (const ruta of ['documents/override', 'documents/register']) {
    const src = limpiar(leer(`${ADMIN}/${ruta}/route.ts`))
    assert.match(
      src,
      /const \{ data, error \} = await supabase\.from\('users'\)\.select\('role_id'\)/,
      `${ruta}: users`
    )
    assert.match(src, /error\.code !== 'PGRST116'/, `${ruta}: solo «sin fila» es «sin rol»`)
    assert.match(src, /const \{ data: role, error: roleErr \} = await supabase\.from\('roles'\)/, `${ruta}: roles`)
    assert.match(src, /if \(roleErr && roleErr\.code !== 'PGRST116'\) throw new Error/, `${ruta}: el fallo lanza`)
  }
})

test('eventos/replay (cron): un fallo al leer la subcuenta es 500, no 404', () => {
  const src = limpiar(leer(`${ADMIN}/eventos/replay/route.ts`))
  assert.match(src, /const \{ data, error: tenantErr \} = await sb/)
  assert.match(src, /if \(tenantErr\) \{[\s\S]{0,200}status: 500/)
  assert.ok(src.indexOf('if (tenantErr)') < src.indexOf("'Subcuenta no encontrada'"), 'el 500 va antes del 404')
})
