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

// ── Cierre de W1: la misma regla en el resto de la puerta ────────────────────────────────────────
// El barrido fino encontró seis sitios más donde «no se pudo leer» se pintaba como «no existe», «no
// tienes permiso» o «no hay nada». Aquí se congela cada uno.

test('el consentimiento MCP no manda a /login: esa ruta no existe y el middleware entra en bucle', () => {
  const src = sinComentarios(leer('app/api/mcp/oauth/authorize/route.ts'))
  assert.doesNotMatch(src, /new URL\('\/login'/, 'no hay /login global: la sesión vive en /<subcuenta>/login')
  assert.match(src, /new URL\('\/', request\.nextUrl\.origin\)/, 'se manda al selector de subcuenta')
})

test('un fallo al leer el perfil no se disfraza de «sin perfil de usuario»', () => {
  const src = sinComentarios(leer('app/[tenant]/layout.tsx'))
  assert.match(src, /error\.code !== 'PGRST116'/, 'solo «sin filas» (PGRST116) es «no hay perfil»')
  assert.match(src, /throw new Error\(error\.message\)/, 'el resto va al estado de fallo, que tiene Reintentar')
  assert.doesNotMatch(src, /if \(error \|\| !data\)/)
})

test('reset-password no culpa al usuario de un fallo de lectura', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/admin/reset-password/route.ts'))
  assert.match(src, /error: membershipErr/)
  assert.ok(
    src.indexOf('if (membershipErr)') < src.indexOf("'El usuario no pertenece a esta subcuenta'"),
    'el 500 va antes del 403 de «no pertenece»'
  )
})

test('el estado de «ver como» no borra el banner (la única salida) cuando no puede leerlo', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/admin/ver-como/estado/route.ts'))
  assert.match(src, /if \('error' in auth\) return auth\.error/)
  assert.doesNotMatch(src, /activo: false, superadmin: false/)
  const banner = sinComentarios(leer('components/os/BannerVerComo.tsx'))
  assert.match(banner, /if \(!j\) return/, 'sin respuesta legible se conserva el banner anterior')
})

test('«ver como» no deja abierta una sesión que no puede auditar', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/admin/ver-como/entrar/route.ts'))
  assert.match(src, /error: tenantErr/)
  // Un único cierre para las tres salidas posteriores al OTP: objetivo dudoso o auditoría imposible.
  assert.match(src, /const cerrarSesion = async \(motivo: string\) => \{[\s\S]{0,200}signOut\(\)/)
  assert.match(src, /cerrarSesion\('ver_como_desajuste'\)/, 'si la sesión no es la del objetivo, se cierra')
  assert.match(src, /if \(tenantErr \|\| !tenantRow\) return cerrarSesion\('ver_como_sin_auditoria'\)/)
  assert.match(
    src,
    /if \(auditErr\) return cerrarSesion\('ver_como_sin_auditoria'\)/,
    'un insert de auditoría fallido no puede seguir al panel'
  )
  assert.doesNotMatch(src, /if \(auditErr\) console\.error/, 'no basta con loguear el hueco de auditoría')
  assert.doesNotMatch(src, /tenant_id: tenantRow\?\.id \?\? null/)
  assert.ok(src.indexOf('if (auditErr)') < src.lastIndexOf('dashboard'), 'la auditoría se comprueba antes de entrar')
  const login = sinComentarios(leer('app/[tenant]/login/page.tsx'))
  assert.match(login, /ver_como_sin_auditoria/, 'la pantalla tiene que explicar por qué no se abrió')
})

test('regenerar códigos con CRON_SECRET distingue el fallo de lectura del 404', () => {
  const src = sinComentarios(leer('app/api/[tenant]/evergreen/admin/regenerate-tracking-codes/route.ts'))
  assert.match(src, /error: tenantErr/)
  assert.ok(src.indexOf('if (tenantErr)') < src.indexOf("'Subcuenta no encontrada'"), 'el 500 va antes del 404')
})
