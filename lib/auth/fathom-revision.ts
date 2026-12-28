import { clienteServicio } from '@/lib/supabase/servicio'

// Acceso a la cola de llamadas sin atribuir. Ni el setter ni la colaboradora entran, aunque
// conozcan la URL o llamen a la API a mano. Se bloquea cualquier ficha de colaboradora del tenant
// (también suspendida o inactiva), no solo la activa: igualmente expone nombres, correos y
// grabaciones. Fail-closed: si no se puede comprobar la ficha, se niega el acceso.

type SesionRevision = {
  userId: string
  tenantId: string
  role: string | null
  isSuperAdmin: boolean
}

type AccesoRevisionFathom = 'permitido' | 'denegado' | 'error'

export async function accesoRevisionFathom(sesion: SesionRevision): Promise<AccesoRevisionFathom> {
  if (sesion.isSuperAdmin) return 'permitido'
  if (sesion.role === 'setter' || sesion.role === 'affiliate') return 'denegado'
  const { data, error } = await clienteServicio()
    .from('collaborator_profiles')
    .select('id')
    .eq('tenant_id', sesion.tenantId)
    .eq('user_id', sesion.userId)
    .maybeSingle()
  if (error) return 'error'
  return data ? 'denegado' : 'permitido'
}
