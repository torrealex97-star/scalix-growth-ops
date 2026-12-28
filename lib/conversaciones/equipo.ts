import type { SupabaseClient } from '@supabase/supabase-js'
import { ROLES_GESTION } from './acciones'
import type { MiembroConversaciones } from './asignacion'

export type MiembroConEmail = MiembroConversaciones & { email: string | null }

/** Personas activas de ESTA subcuenta que trabajan las conversaciones. Lanza si no se pudo leer: no es «no hay nadie». */
export async function equipoDeConversaciones(sb: SupabaseClient, tenantId: string): Promise<MiembroConEmail[]> {
  const { data: roles, error: errRoles } = await sb
    .from('roles')
    .select('id,key')
    .in('key', [...ROLES_GESTION])
  if (errRoles) throw errRoles
  const rolPorId = new Map(((roles ?? []) as { id: string; key: string }[]).map((r) => [r.id, r.key]))
  if (!rolPorId.size) return []
  const { data: miembros, error: errMiembros } = await sb
    .from('tenant_members')
    .select('user_id')
    .eq('tenant_id', tenantId)
  if (errMiembros) throw errMiembros
  const ids = ((miembros ?? []) as { user_id: string }[]).map((m) => m.user_id)
  if (!ids.length) return []
  const { data: personas, error: errPersonas } = await sb
    .from('users')
    .select('id,full_name,email,role_id')
    .in('id', ids)
    .in('role_id', [...rolPorId.keys()])
    .eq('is_active', true)
  if (errPersonas) throw errPersonas
  return ((personas ?? []) as { id: string; full_name: string | null; email: string | null; role_id: string }[])
    .map((u) => ({ id: u.id, nombre: u.full_name ?? 'Equipo', email: u.email, rol: rolPorId.get(u.role_id) ?? '' }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}
