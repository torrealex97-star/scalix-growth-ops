import { createClient } from '@supabase/supabase-js'

/** Cliente service-role de servidor para la formación. Siempre se usa con `tenant_id` explícito en cada consulta. */
export function servicioFormacion() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/** Departamento(s) que dirige una persona. `users` es global (sin `tenant_id`): se lee solo la fila de quien llama. */
export async function departamentosDe(
  userId: string
): Promise<{ ok: true; departamentos: string[] | null } | { ok: false; mensaje: string }> {
  const { data, error } = await servicioFormacion()
    .from('users')
    .select('dept_overrides')
    .eq('id', userId)
    .maybeSingle()
  if (error) return { ok: false, mensaje: error.message }
  return { ok: true, departamentos: (data as { dept_overrides?: string[] | null } | null)?.dept_overrides ?? null }
}
