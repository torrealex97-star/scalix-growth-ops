import { createClient } from '@supabase/supabase-js'
import { resolverScopeColaborador } from '@/lib/collaborators/scope'

// Acceso a la cola de llamadas sin atribuir. Es información de dirección: ni el setter ni la
// colaboradora activa entran, aunque conozcan la URL o llamen a la API a mano.
//
// Fail-closed: si no se puede comprobar el perfil de colaboradora se niega el acceso, igual que
// hace el scope de datos ante un error de lectura. Ocultar solo la pestaña no protege nada.

type SesionRevision = {
  userId: string
  tenantId: string
  role: string | null
  isSuperAdmin: boolean
}

export type AccesoRevisionFathom = 'permitido' | 'denegado' | 'error'

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export async function accesoRevisionFathom(sesion: SesionRevision): Promise<AccesoRevisionFathom> {
  if (sesion.isSuperAdmin) return 'permitido'
  if (sesion.role === 'setter') return 'denegado'
  const scope = await resolverScopeColaborador(serviceClient(), sesion.userId, sesion.tenantId)
  if (scope.tipo === 'collaborator') return 'denegado'
  if (scope.tipo === 'error') return 'error'
  return 'permitido'
}
