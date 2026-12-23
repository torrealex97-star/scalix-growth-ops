import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MENSAJE_SESION_CONSERVADA,
  PLAZO_SESION_MS,
  SesionNoDisponibleError,
  clasificarSesion,
  conPlazo,
  esSesionInvalida,
  esperarSesion,
} from '../lib/auth/sesion-plazo.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

// La sesión se valida con un plazo total de 5 s. Un fallo temporal de Auth NO es «sin sesión»:
// antes se redirigía al login (borrando la sesión); ahora se responde 503 y se conserva.

test('el plazo total de sesión es de 5 segundos', () => {
  assert.equal(PLAZO_SESION_MS, 5_000)
})

test('clasificarSesion distingue válida, sin sesión y no disponible', () => {
  assert.equal(clasificarSesion({ data: { user: { id: 'u1' } }, error: null }), 'valida')
  assert.equal(clasificarSesion({ data: { user: null }, error: null }), 'sin_sesion')
  assert.equal(clasificarSesion({ data: { user: null }, error: { name: 'AuthSessionMissingError' } }), 'sin_sesion')
  assert.equal(clasificarSesion({ data: { user: null }, error: { status: 401 } }), 'sin_sesion')
  // Fallo temporal: 500, 503, 429, timeout o resultado ausente.
  assert.equal(clasificarSesion({ data: { user: null }, error: { status: 500 } }), 'no_disponible')
  assert.equal(clasificarSesion({ data: { user: null }, error: { status: 503 } }), 'no_disponible')
  assert.equal(clasificarSesion({ data: { user: null }, error: new Error('network') }), 'no_disponible')
  assert.equal(clasificarSesion(null), 'no_disponible')
})

test('esSesionInvalida reconoce solo errores reales de sesión', () => {
  assert.equal(esSesionInvalida({ name: 'AuthSessionMissingError' }), true)
  assert.equal(esSesionInvalida({ name: 'AuthInvalidJwtError' }), true)
  assert.equal(esSesionInvalida({ status: 403 }), true)
  assert.equal(esSesionInvalida({ code: 'bad_jwt' }), true)
  assert.equal(esSesionInvalida({ code: 'session_expired' }), true)
  assert.equal(esSesionInvalida({ status: 500 }), false)
  assert.equal(esSesionInvalida({ status: 429 }), false)
  assert.equal(esSesionInvalida(new Error('timeout')), false)
  assert.equal(esSesionInvalida(null), false)
})

test('conPlazo resuelve rápido y rechaza con SesionNoDisponibleError si se agota', async () => {
  assert.equal(await conPlazo(Promise.resolve('ok'), 50), 'ok')
  await assert.rejects(
    () => conPlazo(new Promise(() => {}), 10),
    (e) => e instanceof SesionNoDisponibleError && e.name === 'SesionNoDisponibleError'
  )
})

test('esperarSesion: sin sesión inválida no lanza; fallo temporal nunca es sin_sesion', async () => {
  const valida = await esperarSesion(Promise.resolve({ data: { user: { id: 'u1' } }, error: null }), 50)
  assert.equal(valida.estado, 'valida')

  const invalida = await esperarSesion(
    Promise.resolve({ data: { user: null }, error: { name: 'AuthSessionMissingError' } }),
    50
  )
  assert.equal(invalida.estado, 'sin_sesion')

  const lenta = await esperarSesion(new Promise(() => {}), 10)
  assert.equal(lenta.estado, 'no_disponible')

  const caida = await esperarSesion(Promise.resolve({ data: { user: null }, error: { status: 503 } }), 50)
  assert.equal(caida.estado, 'no_disponible')

  const rechazada = await esperarSesion(Promise.reject(new Error('red caída')), 50)
  assert.equal(rechazada.estado, 'no_disponible')

  const rechazadaInvalida = await esperarSesion(
    Promise.reject(Object.assign(new Error('sin sesión'), { name: 'AuthSessionMissingError' })),
    50
  )
  assert.equal(rechazadaInvalida.estado, 'sin_sesion')
})

test('middleware responde 503 preservando la sesión cuando Auth no está disponible', () => {
  const codigo = leer('lib/supabase/middleware.ts')
  assert.match(codigo, /esperarSesion\(supabase\.auth\.getUser\(\)\)/)
  assert.match(codigo, /status: 503/)
  assert.match(codigo, /AUTH_TEMPORARILY_UNAVAILABLE/)
  assert.match(codigo, /Retry-After/)
  assert.match(codigo, /aplicarCookies\(caida, true\)/)
  assert.match(codigo, /conservarSesion && lote\.some/)
  // La sesión temporal se conserva también cuando el SDK intenta borrar sus cookies.
  assert.ok(codigo.includes('MENSAJE_SESION_CONSERVADA'))
})

test('requireTenant y el layout usan el mismo plazo y no mandan al login por un fallo temporal', () => {
  const requireTenant = leer('lib/auth/requireTenant.ts')
  assert.match(requireTenant, /esperarSesion\(authed\.auth\.getUser\(\)\)/)
  assert.match(requireTenant, /status: 503/)
  assert.match(requireTenant, /AUTH_TEMPORARILY_UNAVAILABLE/)

  const layout = leer('app/[tenant]/layout.tsx')
  assert.match(layout, /esperarSesion\(supabase\.auth\.getUser\(\)\)/)
  assert.match(layout, /SesionNoDisponibleError/)
  assert.ok(layout.includes('MENSAJE_SESION_CONSERVADA'))
  assert.ok(MENSAJE_SESION_CONSERVADA.includes('Tu sesión se conserva'))
})

test('el login normaliza el email (sin espacios ni mayúsculas)', () => {
  const login = leer('app/[tenant]/login/page.tsx')
  assert.match(login, /const emailLimpio = email\.trim\(\)\.toLowerCase\(\)/)
  assert.match(login, /signInWithPassword\(\{ email: emailLimpio, password \}\)/)
})
