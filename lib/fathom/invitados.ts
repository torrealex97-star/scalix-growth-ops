import type { SupabaseClient } from '@supabase/supabase-js'
import type { FathomMeeting } from '@/lib/fathom/meetings'
import { tenantUsersQuery } from '@/lib/users'

// QUIÉN ES EL INVITADO EXTERNO DE UNA REUNIÓN DE FATHOM.
//
// El sync anterior usaba `invitees.find(is_external) || invitees[0]`. Ese `|| invitees[0]` metió en la
// cola de revisión 189 reuniones internas de la empresa: no había cliente al que atribuirlas. Aquí
// la regla es una sola: sin un invitado con dominio externo, la reunión no se encola. Los dominios
// internos salen de los usuarios que pertenecen a la subcuenta, nunca de una lista escrita a mano.

export type MotivoOmisionInvitado = 'sin_invitados' | 'sin_email_externo' | 'solo_internos'

export const MOTIVO_OMISION_INVITADO: Record<MotivoOmisionInvitado, string> = {
  sin_invitados: 'la reunión no trae invitados',
  sin_email_externo: 'los invitados no traen email',
  solo_internos: 'todos los invitados son internos',
}

export type InvitadoExterno = { email: string; motivo: null } | { email: null; motivo: MotivoOmisionInvitado }

type InvitadoCrudo = Record<string, unknown>

const texto = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null)

/** Dominio normalizado de un correo. `null` si no hay correo o no tiene forma de dominio. */
export function dominioDeEmail(email: string | null | undefined): string | null {
  const normalizado = texto(email)
  if (!normalizado) return null
  const at = normalizado.lastIndexOf('@')
  if (at <= 0 || at === normalizado.length - 1) return null
  return normalizado.slice(at + 1)
}

/** Dominios de una lista de correos (usuarios de la subcuenta). Sin hardcodear empresas. */
export function dominiosDeEmails(emails: ReadonlyArray<string | null | undefined>): Set<string> {
  const dominios = new Set<string>()
  for (const email of emails) {
    const dominio = dominioDeEmail(email)
    if (dominio) dominios.add(dominio)
  }
  return dominios
}

/**
 * Carga los dominios internos de la subcuenta desde sus usuarios. Se pide una vez por sync y se
 * pasa a la ingesta para no hacer una consulta por reunión. Si la lectura falla se lanza: no se
 * asume «cero dominios internos» porque eso volvería a llenar la cola de ruido.
 */
export async function cargarDominiosInternos(sb: SupabaseClient, tenantId: string): Promise<Set<string>> {
  const { data, error } = await tenantUsersQuery(sb, tenantId, 'email')
  if (error) throw new Error(`No se pudieron leer los usuarios de la subcuenta: ${error.message}`)
  const filas = (data ?? []) as unknown as Array<{ email?: string | null }>
  return dominiosDeEmails(filas.map((fila) => fila.email))
}

/**
 * Elige el email externo que identifica a la reunión. Prefiere el marcado por Fathom como externo,
 * pero nunca acepta un dominio interno aunque la marca venga mal; si no hay marca, acepta un dominio
 * externo. Sin invitado externo devuelve `email: null` con el motivo para el contador de omitidas.
 */
export function elegirInvitadoExterno(meeting: FathomMeeting, dominiosInternos: ReadonlySet<string>): InvitadoExterno {
  const invitees = Array.isArray(meeting.calendar_invitees) ? (meeting.calendar_invitees as InvitadoCrudo[]) : []
  if (invitees.length === 0) return { email: null, motivo: 'sin_invitados' }

  const validos = invitees
    .map((invitado) => ({
      email: texto(invitado.email),
      externo: invitado.is_external === true,
    }))
    .filter((invitado): invitado is { email: string; externo: boolean } => !!dominioDeEmail(invitado.email))

  if (validos.length === 0) return { email: null, motivo: 'sin_email_externo' }

  const externos = validos.filter((invitado) => {
    const dominio = dominioDeEmail(invitado.email)
    return !!dominio && !dominiosInternos.has(dominio)
  })
  if (externos.length === 0) return { email: null, motivo: 'solo_internos' }

  const elegido = externos.find((invitado) => invitado.externo) ?? externos[0]
  return { email: elegido.email, motivo: null }
}
