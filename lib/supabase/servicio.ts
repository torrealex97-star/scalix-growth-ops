import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const ESPERA_MS = 1_500

/**
 * `fetch` que repite UNA vez si la base responde 401. A las 03:00 del 26-dic una lectura de cinco simultáneas, con la
 * misma clave, recibió un 401 (PGRST303) y la tarea perdió el día entero. Un 401 se rechaza antes de ejecutar nada, así
 * que repetir es seguro también en una escritura. Los demás errores no se repiten: podrían haberse aplicado.
 */
export async function fetchConReintento(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const r = await fetch(input, init)
  if (r.status !== 401 || init?.signal?.aborted) return r
  await r.body?.cancel().catch(() => {})
  await new Promise((ok) => setTimeout(ok, ESPERA_MS))
  return fetch(input, init)
}

/** Cliente con permisos de servicio para las tareas programadas: sin sesión y con el reintento de arriba. */
export function clienteServicio(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: fetchConReintento },
  })
}
