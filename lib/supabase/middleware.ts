import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { CABECERA_REQUEST_ID, CABECERA_RUTA, normalizarRuta, nuevoRequestId } from '@/lib/observability/peticion'
import { MENSAJE_SESION_CONSERVADA, MENSAJE_SESION_NO_DISPONIBLE, esperarSesion } from '@/lib/auth/sesion-plazo'

type CambioCookie = { name: string; value: string; options?: CookieOptions }

// Respuesta cuando Auth no responde a tiempo o falla de forma temporal. No cierra la sesión:
// las cookies de borrado se descartan y la persona puede reintentar (API: 503 JSON; página: 503 HTML
// con un enlace que recarga la misma dirección).
function sesionNoDisponible(request: NextRequest, tenant: string) {
  const cabeceras = { 'Cache-Control': 'private, no-store, max-age=0', 'Retry-After': '5' }
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: MENSAJE_SESION_NO_DISPONIBLE, code: 'AUTH_TEMPORARILY_UNAVAILABLE' },
      { status: 503, headers: cabeceras }
    )
  }
  const login = `/${encodeURIComponent(tenant)}/login`
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vuelve a intentarlo</title><style>body{margin:0;background:#080d17;color:#f1f5f9;font:16px/1.6 system-ui,sans-serif;min-height:100vh;display:grid;place-items:center}main{max-width:32rem;margin:1.5rem;padding:2rem;border:1px solid #253044;border-radius:1rem;background:#0c111d}h1{font-size:1.5rem;line-height:1.3}p{color:#a6b2c3}a{display:inline-block;margin:.5rem .75rem 0 0;color:#7dd3fc;text-decoration:none}.retry{padding:.65rem 1.1rem;border-radius:.6rem;background:#2563eb;color:white;font-weight:600}</style></head><body><main><h1>No hemos podido comprobar tu sesión</h1><p>${MENSAJE_SESION_CONSERVADA}</p><a class="retry" href="">Volver a intentar</a><a href="${login}">Ir al inicio de sesión</a></main></body></html>`
  return new NextResponse(html, {
    status: 503,
    headers: { ...cabeceras, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

// Called by root middleware.ts for /<tenant>/* and /api/<tenant>/* paths that
// aren't in the public-suffix lists there. `tenant` is the resolved slug,
// used only to build the login redirect if there's no session.
export async function updateSession(request: NextRequest, tenant: string) {
  // CORRELACIÓN DE PETICIONES. Se inyectan aquí, en el único sitio por el que pasan TODAS las rutas con
  // sesión, para no tener que editar las 158 rutas una por una. El handler las lee con headers() y las
  // pasa a Sentry, y el mismo id vuelve en la respuesta de error para poder buscarlo después.
  // Se preserva un id que venga de fuera (proxy o cliente que ya traza) en vez de generar otro y romper
  // la traza, pero se acota a algo inofensivo: es texto que entra sin autenticar.
  const entrante = request.headers.get(CABECERA_REQUEST_ID)
  const requestId = entrante && /^[A-Za-z0-9-]{8,64}$/.test(entrante) ? entrante : nuevoRequestId()
  request.headers.set(CABECERA_REQUEST_ID, requestId)
  request.headers.set(CABECERA_RUTA, normalizarRuta(request.nextUrl.pathname))

  const response = NextResponse.next({ request })
  // También en la respuesta: sin esto, quien ve el error en el navegador no tiene el id que citar.
  response.headers.set(CABECERA_REQUEST_ID, requestId)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return response

  const controlador = new AbortController()
  const lotes: CambioCookie[][] = []
  let cerrado = false
  // Aplica las cookies que el SDK quiera escribir. Con `conservarSesion` se descartan los lotes que
  // borran cookies de sesión: un fallo temporal de Auth no puede cerrar la sesión de nadie.
  const aplicarCookies = (destino: NextResponse, conservarSesion: boolean) => {
    for (const lote of lotes) {
      if (conservarSesion && lote.some((c) => !c.value || c.options?.maxAge === 0)) continue
      for (const c of lote) destino.cookies.set(c.name, c.value, c.options)
    }
    return destino
  }

  const supabase = createServerClient(url, key, {
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: controlador.signal }),
    },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        if (cerrado) return
        lotes.push(cookiesToSet)
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
      },
    },
  })

  const { estado, resultado } = await esperarSesion(supabase.auth.getUser())
  if (estado === 'no_disponible') {
    cerrado = true
    controlador.abort()
    console.warn('[auth-middleware] Session check unavailable', {
      status: (resultado?.error as { status?: number } | null | undefined)?.status,
    })
    const caida = sesionNoDisponible(request, tenant)
    caida.headers.set(CABECERA_REQUEST_ID, requestId)
    return aplicarCookies(caida, true)
  }

  const user = resultado?.data.user ?? null
  cerrado = true
  controlador.abort()
  if (!user) {
    // BUGFIX: las rutas de API no redirigen al HTML del login. Un fetch sigue el redirect y
    // recibe el HTML de /login donde esperaba JSON, así que el cliente no distingue
    // "sin sesión" de "respuesta corrupta" y las pantallas muestran errores absurdos.
    // Para APIs: 401 JSON explícito (requireTenant volverá a comprobar y ya decide 401/403).
    if (request.nextUrl.pathname.startsWith('/api/')) {
      const sinSesion = NextResponse.json({ error: 'No autenticado' }, { status: 401 })
      sinSesion.headers.set(CABECERA_REQUEST_ID, requestId)
      return sinSesion
    }
    const login = request.nextUrl.clone()
    login.pathname = `/${tenant}/login`
    login.search = ''
    return NextResponse.redirect(login)
  }
  const salida = NextResponse.next({ request })
  salida.headers.set(CABECERA_REQUEST_ID, requestId)
  return aplicarCookies(salida, false)
}
