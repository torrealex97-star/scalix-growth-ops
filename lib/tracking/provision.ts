import type { SupabaseClient } from '@supabase/supabase-js'
import { necesitaTrackingCode } from '@/lib/auth/role-presets'
import { generateUniqueTrackingCode } from '@/lib/tracking'

/**
 * Garantiza que una persona con rol de atribución (setter, closer, cold caller, colaborador) TIENE
 * `users.tracking_code`: sin él no hay enlace personal, no hay atribución de agendas/ventas y el panel
 * de comisiones la muestra sin enlaces.
 *
 * Reglas:
 *  - Solo actúa sobre roles de `TRACKING_ROLES` (un `admin` no recibe código).
 *  - NUNCA sustituye un código existente: cambiarlo rompe los enlaces que la persona ya compartió.
 *  - Es seguro ante carreras: la escritura es condicional (`tracking_code` vacío) y, si otra petición
 *    se adelantó, se devuelve el código que ganó en vez de pisarlo.
 */
export type CodigoTrackingResultado =
  { ok: true; codigo: string | null; creado: boolean } | { ok: false; error: string }

const SIN_CODIGO = 'tracking_code.is.null,tracking_code.eq.'

export async function asegurarCodigoTracking(
  sb: SupabaseClient,
  args: { userId: string; roleKey: string | null | undefined; codigoActual?: string | null },
  generarCodigo: (sb: SupabaseClient, excludeUserId?: string) => Promise<string> = generateUniqueTrackingCode
): Promise<CodigoTrackingResultado> {
  const actual = (args.codigoActual ?? '').trim()
  if (actual) return { ok: true, codigo: actual, creado: false }
  if (!necesitaTrackingCode(args.roleKey)) return { ok: true, codigo: null, creado: false }

  const nuevo = await generarCodigo(sb, args.userId)
  const { data: escrito, error } = await sb
    .from('users')
    .update({ tracking_code: nuevo })
    .eq('id', args.userId)
    .or(SIN_CODIGO)
    .select('tracking_code')
  if (error) return { ok: false, error: error.message }
  const fila = (escrito as { tracking_code: string | null }[] | null)?.[0]
  if (fila?.tracking_code) return { ok: true, codigo: fila.tracking_code, creado: true }

  // Nadie escribió: otra petición asignó el código antes. Se lee el ganador.
  const { data: ganador, error: lecturaError } = await sb
    .from('users')
    .select('tracking_code')
    .eq('id', args.userId)
    .maybeSingle()
  if (lecturaError) return { ok: false, error: lecturaError.message }
  const codigo = (ganador as { tracking_code: string | null } | null)?.tracking_code ?? null
  return { ok: true, codigo, creado: false }
}
