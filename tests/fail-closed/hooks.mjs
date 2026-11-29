// Hooks de módulos SOLO para las pruebas de ejecución de «un hueco no es un cero».
//
// Redirige tres cosas a dobles controlables para poder llamar a un handler real en Node:
//   · `@supabase/supabase-js` → cliente falso (tests/fail-closed/fake-supabase.mjs)
//   · `@supabase/ssr`         → el mismo doble (los handlers que usan cookies)
//   · `next/headers`          → un almacén de cookies vacío (no hay request context en el test)
//
// La autenticación NO se simula aquí: cada test decide qué tablas fallan y el handler, con su
// sesión ya resuelta, es el que tiene que responder 500 (nunca 403/404/vacío como éxito).

import { pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const dobleSupabase = pathToFileURL(join(aqui, 'fake-supabase.mjs')).href
const dobleCookies = pathToFileURL(join(aqui, 'fake-next-headers.mjs')).href
const dobleTenant = pathToFileURL(join(aqui, 'stub-requireTenant.mjs')).href
const doblePantalla = pathToFileURL(join(aqui, 'stub-requirePantalla.mjs')).href
const dobleServer = pathToFileURL(join(aqui, 'stub-supabase-server.mjs')).href
const dobleInstagram = pathToFileURL(join(aqui, 'stub-instagram-client.mjs')).href

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@supabase/supabase-js' || specifier === '@supabase/ssr') {
    return { url: dobleSupabase, shortCircuit: true, format: 'module' }
  }
  if (specifier === 'next/headers') {
    return { url: dobleCookies, shortCircuit: true, format: 'module' }
  }
  // La sesión ya está resuelta en estas pruebas: se sustituyen los helpers que la resuelven
  // (leen cookies) para que el único fallo sea el de la lectura que decide la ruta.
  if (specifier === '@/lib/auth/requireTenant') {
    return { url: dobleTenant, shortCircuit: true, format: 'module' }
  }
  if (specifier === '@/lib/auth/requirePantalla') {
    return { url: doblePantalla, shortCircuit: true, format: 'module' }
  }
  if (specifier === '@/lib/supabase/server') {
    return { url: dobleServer, shortCircuit: true, format: 'module' }
  }
  // El cliente de Instagram usa sintaxis TS que el type-stripping no soporta (parameter
  // properties); las pruebas de ejecución solo necesitan su superficie externa.
  if (specifier === '@/lib/instagram/client') {
    return { url: dobleInstagram, shortCircuit: true, format: 'module' }
  }
  // `next/server` no expone un campo "exports" con esa ruta: en ESM hay que pedir `server.js`.
  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context)
  }
  return nextResolve(specifier, context)
}

// Si un módulo no compila (p. ej. sintaxis que el «type stripping» de Node no soporta), el error por
// sí solo no dice QUÉ fichero es. Este `load` lo deja en el mensaje.
export async function load(url, context, nextLoad) {
  try {
    return await nextLoad(url, context)
  } catch (e) {
    console.error(`[fail-closed] no compila: ${url} → ${e && e.message}`)
    throw e
  }
}
