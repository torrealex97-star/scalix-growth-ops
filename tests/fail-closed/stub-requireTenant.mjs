// Doble de `requireTenant` para las pruebas de ejecución: la SESIÓN ya está resuelta (es lo que
// resuelve este helper), así que el fallo que se inyecta es el de la lectura que decide la ruta.
// El helper real tiene su propia prueba en este mismo fichero (fallo al leer `tenants` → 500).
import { NextResponse } from 'next/server'

export async function requireTenant(tenantSlug) {
  const auth = globalThis.__falloLectura?.auth
  if (auth && auth.denegar) {
    return { error: NextResponse.json({ error: 'No autenticado' }, { status: 401 }) }
  }
  return {
    userId: auth?.userId ?? 'u-test',
    tenantId: auth?.tenantId ?? 't-test',
    isSuperAdmin: auth?.isSuperAdmin ?? false,
    role: auth?.role ?? 'admin',
    rolGlobal: auth?.role ?? 'admin',
    administraTenant: auth?.administraTenant ?? true,
    requestId: 'req-test',
    tenantSlug,
  }
}

export default { requireTenant }
