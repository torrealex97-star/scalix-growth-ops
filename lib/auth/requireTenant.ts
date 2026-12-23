import { cookies, headers } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { CABECERA_REQUEST_ID, CABECERA_RUTA } from '@/lib/observability/peticion'
import { tagRequestScope } from '@/lib/observability/sentry'
import { leerRolMembresia, resolverRol } from './rol-efectivo'
import { evaluarLecturaAcceso, MENSAJE_FALLO_DE_LECTURA } from './lectura-acceso'
import { MENSAJE_SESION_NO_DISPONIBLE, esperarSesion } from './sesion-plazo'
import type { AppRole } from './permissions'

/**
 * Server-side tenant resolution + membership check for API routes under
 * app/api/[tenant]/evergreen/**. Resolves the tenant slug to its id, verifies
 * the caller is authenticated and either a member of that tenant or a
 * platform super_admin, and returns the tenantId to filter every query by.
 * RLS is the real backstop (many of these routes use the service-role client,
 * which bypasses RLS entirely), so tenantId must be applied explicitly to
 * every read/write in the route body — never trust a client-supplied tenant_id.
 */
export async function requireTenant(tenantSlug: string): Promise<
  | {
      userId: string
      tenantId: string
      isSuperAdmin: boolean
      /**
       * El rol con el que se decide, YA ACOTADO a esta subcuenta (ver lib/auth/rol-efectivo.ts).
       * Un rol de administración que se tiene en la subcuenta propia no se ejerce en la de otro
       * cliente al que solo se ha dado acceso de miembro.
       */
      role: string | null
      /** El rol funcional global, sin acotar. Para diagnóstico y para explicar un 403, nunca para decidir. */
      rolGlobal: string | null
      /** ¿Administra ESTA subcuenta? (tenant_members.role en admin/super_admin, o super_admin de plataforma) */
      administraTenant: boolean
      /**
       * Id de esta petición, puesto por el middleware. Va también en Sentry y en la cabecera de
       * respuesta: es lo que permite atar el error que ve la persona con el que hay que arreglar.
       */
      requestId: string
    }
  | { error: NextResponse }
> {
  const cookieStore = await cookies()
  const authed = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll() {},
    },
  })
  // La sesión se valida con un plazo total de 5 s. Si Auth no responde a tiempo (o devuelve un error
  // temporal), NO es «sin sesión»: 503 con reintento para no mandar a la persona al login.
  const { estado, resultado } = await esperarSesion(authed.auth.getUser())
  if (estado === 'no_disponible') {
    return {
      error: NextResponse.json(
        { error: MENSAJE_SESION_NO_DISPONIBLE, code: 'AUTH_TEMPORARILY_UNAVAILABLE' },
        { status: 503, headers: { 'Retry-After': '5', 'Cache-Control': 'private, no-store, max-age=0' } }
      ),
    }
  }
  const user = resultado?.data.user ?? null
  if (!user) {
    return { error: NextResponse.json({ error: 'No autenticado' }, { status: 401 }) }
  }

  // Las tres lecturas son independientes entre sí: en paralelo se paga UN viaje a la BD en vez de tres
  // seguidos (esto corre en cada una de las ~158 rutas API).
  const [
    { data: tenantRow, error: tenantError },
    { data: isSuperAdminData, error: superAdminError },
    { data: callerRow, error: callerError },
  ] = await Promise.all([
    authed.from('tenants').select('id, status').eq('slug', tenantSlug).maybeSingle(),
    authed.rpc('is_super_admin'),
    authed.from('users').select('roles(key)').eq('id', user.id).maybeSingle(),
  ])
  // Un fallo de lectura no es «esta subcuenta no existe»: se distingue con 500 en vez de mentir con 404.
  const lecturaTenant = evaluarLecturaAcceso(
    { data: tenantRow, error: tenantError },
    { status: 404, mensaje: 'Subcuenta no encontrada' }
  )
  if (!lecturaTenant.ok) {
    return { error: NextResponse.json({ error: lecturaTenant.mensaje }, { status: lecturaTenant.status }) }
  }
  // `is_super_admin` y el rol son parte de la autorización: si no se pudieron leer, no se decide a ciegas.
  if (superAdminError || callerError) {
    return { error: NextResponse.json({ error: MENSAJE_FALLO_DE_LECTURA }, { status: 500 }) }
  }
  if (lecturaTenant.data.status !== 'active') {
    return { error: NextResponse.json({ error: 'Subcuenta no encontrada' }, { status: 404 }) }
  }
  const tenant = lecturaTenant.data
  const isSuperAdmin = !!isSuperAdminData

  // El rol de tenencia EN ESTA SUBCUENTA se lee aquí, junto con la membresía: es lo que pone el techo
  // al rol funcional (que es global y por tanto el mismo en todas las subcuentas).
  let rolMembresia: ReturnType<typeof leerRolMembresia> = null
  if (!isSuperAdmin) {
    const { data: membership, error: membershipError } = await authed
      .from('tenant_members')
      .select('id, role')
      .eq('tenant_id', tenant.id)
      .eq('user_id', user.id)
      .maybeSingle()
    const lecturaMembresia = evaluarLecturaAcceso(
      { data: membership, error: membershipError },
      { status: 403, mensaje: 'No tienes acceso a esta subcuenta' }
    )
    if (!lecturaMembresia.ok) {
      return { error: NextResponse.json({ error: lecturaMembresia.mensaje }, { status: lecturaMembresia.status }) }
    }
    rolMembresia = leerRolMembresia((lecturaMembresia.data as { role?: unknown }).role)
  }

  // Resuelto aquí una sola vez para que las ~40 rutas que necesitan el rol del caller
  // (para decidir admin/director/manager-only) no repitan el mismo lookup a `users` por su cuenta.
  // OBSERVABILIDAD, en el único embudo por el que pasan las 158 rutas. Sentry estaba configurado pero
  // `tagRequestScope` no lo llamaba nadie: los errores llegaban sin saber de qué subcuenta ni de qué ruta.
  // Solo se etiquetan tenant_id (UUID interno, no identifica a una persona), la ruta ya normalizada y el
  // id de petición. Ni tokens, ni cookies, ni cuerpos, ni PII.
  const cabeceras = await headers()
  const requestId = tagRequestScope({
    tenantId: tenant.id,
    route: cabeceras.get(CABECERA_RUTA) || 'desconocida',
    requestId: cabeceras.get(CABECERA_REQUEST_ID) || undefined,
  })

  const rolGlobal = ((callerRow?.roles as { key?: string } | null)?.key ?? null) as AppRole | null

  // AQUÍ SE CIERRA LA ESCALADA. `role` sale ya acotado, así que las ~11 rutas que comprueban
  // `['admin','director'].includes(auth.role)` se aprietan solas sin tocarlas una por una: el fallo por
  // defecto pasa a ser denegar. `rolGlobal` queda disponible para poder explicar el motivo.
  const resuelto = resolverRol({ rolGlobal, rolMembresia, esSuperAdmin: isSuperAdmin })

  return {
    userId: user.id,
    tenantId: tenant.id,
    isSuperAdmin,
    role: resuelto.rol,
    rolGlobal: resuelto.rolGlobal,
    administraTenant: resuelto.administraTenant,
    requestId,
  }
}
