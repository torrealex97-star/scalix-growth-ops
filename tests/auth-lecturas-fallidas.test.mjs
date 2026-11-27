import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { evaluarLecturaAcceso, MENSAJE_FALLO_DE_LECTURA } from '../lib/auth/lectura-acceso.ts'

// W1 — LA PUERTA DE ENTRADA TAMBIÉN DISTINGUE UN HUECO DE UN CERO.
//
// `requireTenant` leía la subcuenta, la membresía y el rol sin mirar `{ error }`. Un fallo de red o
// de permisos salía como «Subcuenta no encontrada» (404) o «No tienes acceso» (403): se culpaba a los
// permisos de la persona. Peor: en `requirePantalla`, si los overrides no se podían leer se caía al
// rol por defecto, que puede ser MÁS ancho que lo que configuró un admin. Ahora un fallo de lectura es
// 500 y no se decide a ciegas.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

test('un error de lectura es 500, nunca 404 ni 403', () => {
  const r = evaluarLecturaAcceso({ data: null, error: { message: 'network' } }, { status: 404, mensaje: 'no' })
  assert.deepEqual(r, { ok: false, status: 500, mensaje: MENSAJE_FALLO_DE_LECTURA })
})

test('sin fila y sin error SÍ es el 404/403 que pida quien llama', () => {
  assert.deepEqual(
    evaluarLecturaAcceso({ data: null, error: null }, { status: 404, mensaje: 'Subcuenta no encontrada' }),
    {
      ok: false,
      status: 404,
      mensaje: 'Subcuenta no encontrada',
    }
  )
  assert.deepEqual(evaluarLecturaAcceso({ data: null, error: null }, { status: 403, mensaje: 'Sin acceso' }), {
    ok: false,
    status: 403,
    mensaje: 'Sin acceso',
  })
})

test('un error manda aunque la consulta traiga datos (nunca se decide con una lectura dudosa)', () => {
  assert.deepEqual(
    evaluarLecturaAcceso({ data: { id: 't1' }, error: { message: 'timeout' } }, { status: 403, mensaje: 'no' }),
    { ok: false, status: 500, mensaje: MENSAJE_FALLO_DE_LECTURA }
  )
})

test('con datos devuelve los datos', () => {
  const fila = { id: 't1', role: 'member' }
  assert.deepEqual(evaluarLecturaAcceso({ data: fila, error: null }, { status: 404, mensaje: 'no' }), {
    ok: true,
    data: fila,
  })
})

test('requireTenant consume los errores de las cuatro lecturas', () => {
  const src = sinComentarios(leer('lib/auth/requireTenant.ts'))
  assert.match(src, /error: tenantError/)
  assert.match(src, /error: membershipError/)
  assert.match(src, /superAdminError \|\| callerError/)
  assert.match(src, /evaluarLecturaAcceso\(/, 'la decisión tiene que pasar por el helper, no por un `!tenant`')
  assert.match(src, /MENSAJE_FALLO_DE_LECTURA/, 'el 500 de super_admin/rol usa el mismo mensaje canónico')
  assert.match(src, /status: lecturaTenant\.status/)
  assert.match(src, /status: lecturaMembresia\.status/)
})

test('requirePantalla falla cerrado si no puede leer los overrides', () => {
  const src = sinComentarios(leer('lib/auth/requirePantalla.ts'))
  assert.match(src, /const \{ data, error \} = await servicio\(\)/)
  assert.match(src, /if \(error\) \{[\s\S]{0,200}status: 500/)
  // Y no puede volver al rol por defecto sin haber comprobado los overrides.
  assert.match(src, /const overrides = \(data \?\? \{\}\) as/)
  assert.ok(src.indexOf('if (error)') < src.indexOf('const overrides'), 'el 500 va antes del fallback al rol')
})

test('el callback de email distingue el fallo de lectura y no cierra la sesión', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/auth/callback/route.ts'))
  assert.match(src, /error: tenantError/)
  assert.match(src, /if \(tenantError\)[\s\S]{0,160}access_check_failed/)
  // El signOut tiene que quedar DESPUÉS de la rama de error (solo para «sin fila / inactiva»).
  assert.ok(src.indexOf('if (tenantError)') < src.indexOf('await supabase.auth.signOut()'))
  // Y la pantalla de login tiene que enseñar ese motivo, no quedarse muda.
  const login = sinComentarios(leer('app/[tenant]/login/page.tsx'))
  assert.match(login, /access_check_failed[\s\S]{0,80}No se pudo comprobar tu acceso/)
})

test('recover no convierte un error de BD en «Subcuenta no encontrada»', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/auth/recover/route.ts'))
  assert.match(src, /error: tenantError/)
  assert.match(src, /if \(tenantError\)[\s\S]{0,160}status: 500/)
  assert.ok(src.indexOf('if (tenantError)') < src.indexOf("'Subcuenta no encontrada'"))
})

test('la ruta pública de contraseña no devuelve el mensaje de la excepción', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/auth/set-password/route.ts'))
  assert.doesNotMatch(src, /err instanceof Error \? err\.message : String\(err\)/)
  assert.match(src, /No se pudo guardar la contraseña/)
})

test('el login no cierra la sesión por un fallo al comprobar la membresía', () => {
  const src = sinComentarios(leer('app/[tenant]/login/page.tsx'))
  assert.match(src, /error: tenantError/)
  assert.match(src, /if \(tenantError\) \{[\s\S]{0,200}No se pudo comprobar tu acceso/)
  // El signOut solo puede quedar en la rama de «no hay fila / inactiva».
  const antesDelSignOut = src.slice(0, src.indexOf('await supabase.auth.signOut()'))
  assert.match(antesDelSignOut, /if \(!tenantRow \|\| tenantRow\.status !== 'active'\)/)
  assert.ok(
    antesDelSignOut.lastIndexOf('if (tenantError)') < antesDelSignOut.lastIndexOf('if (!tenantRow'),
    'la comprobación de error va antes del cierre de sesión'
  )
})
