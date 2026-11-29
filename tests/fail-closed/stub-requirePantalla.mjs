// Doble de `requirePantalla` para las pruebas de ejecución: la sesión y el permiso de pantalla ya
// están resueltos; lo que se inyecta es el fallo de la lectura que la ruta usa para decidir.
import { NextResponse } from 'next/server'

export async function requirePantalla(tenantSlug, _ruta) {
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

export default { requirePantalla }
