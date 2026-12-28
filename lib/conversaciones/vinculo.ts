import type { SupabaseClient } from '@supabase/supabase-js'
import { decidirVinculo, normalizarEmailIdentidad, normalizarTelefonoIdentidad } from '@/lib/tracking/identity'

// UNIR LA CONVERSACIÓN CON SU AGENDA. El contacto de un mensaje directo llega de GHL sin correo ni teléfono, y el de la
// agenda llega con ellos: son dos fichas de la misma persona. Se unen SOLO si ella escribió en el chat su correo o su
// teléfono y ese dato es de un único contacto de la subcuenta. Nunca por nombre.

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi
const TELEFONO = /(?:\+|\b00)\d[\d\s().-]{6,18}\d/g

/** PURO: el correo y el teléfono que la persona escribió. Dos distintos del mismo tipo es ambiguo: no vale ninguno. */
export function datosEscritos(textos: readonly string[]): { email: string | null; phone: string | null } {
  const unico = (valores: (string | null)[]) => {
    const s = new Set(valores.filter((v): v is string => !!v))
    return s.size === 1 ? [...s][0] : null
  }
  return {
    email: unico(textos.flatMap((t) => t.match(EMAIL) ?? []).map(normalizarEmailIdentidad)),
    phone: unico(textos.flatMap((t) => t.match(TELEFONO) ?? []).map(normalizarTelefonoIdentidad)),
  }
}

/** Une la conversación si se puede demostrar. Nunca lanza: un fallo aquí no puede perder un mensaje. */
export async function vincularPorDatoEscrito(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  textosDelLead: readonly string[]
): Promise<string | null> {
  const { email, phone } = datosEscritos(textosDelLead)
  if (!email && !phone) return null
  try {
    const { data: conv, error } = await sb
      .from('conversations')
      .select('contact_id,contacts(email_normalized,phone_normalized)')
      .eq('tenant_id', tenantId)
      .eq('id', conversationId)
      .maybeSingle()
    if (error || !conv) return null
    type Ficha = { email_normalized: string | null; phone_normalized: string | null }
    const fila = conv as unknown as { contact_id: string | null; contacts: Ficha | Ficha[] | null }
    const ficha = Array.isArray(fila.contacts) ? fila.contacts[0] : fila.contacts
    // Si su ficha ya está identificada, lo que escriba después puede ser el dato de otra persona.
    if (ficha?.email_normalized || ficha?.phone_normalized) return null

    const buscar = async (columna: 'email_normalized' | 'phone_normalized', valor: string | null) => {
      if (!valor) return []
      const r = await sb
        .from('contacts')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq(columna, valor)
        .is('merged_into', null)
        .limit(2)
      if (r.error) throw new Error(r.error.message)
      return (r.data ?? []) as { id: string }[]
    }
    const [porEmail, porTelefono] = await Promise.all([
      buscar('email_normalized', email),
      buscar('phone_normalized', phone?.replace(/\D/g, '') ?? null),
    ])
    const d = decidirVinculo({ email, phone, contactoActualDelVisitante: null, porEmail, porTelefono })
    if (d.accion !== 'vincular' || d.contactId === fila.contact_id) return null

    const cambio = sb
      .from('conversations')
      .update({ contact_id: d.contactId, updated_at: new Date().toISOString() })
      .eq('tenant_id', tenantId)
      .eq('id', conversationId)
    // Solo si nadie la ha cambiado entre medias.
    const { data: hecho, error: errUp } = await (
      fila.contact_id ? cambio.eq('contact_id', fila.contact_id) : cambio.is('contact_id', null)
    )
      .select('id')
      .maybeSingle()
    if (errUp) throw new Error(errUp.message)
    if (!hecho) return null
    // Se guarda qué señal se usó y el contacto anterior, para poder deshacerlo; nunca el correo ni el teléfono.
    const { error: errEvento } = await sb.from('conversation_events').insert({
      tenant_id: tenantId,
      conversation_id: conversationId,
      kind: 'vinculo',
      data: { de: fila.contact_id, a: d.contactId, metodo: d.metodo },
    })
    if (errEvento) console.error('[conversaciones] vínculo sin evento de bitácora:', errEvento.message)
    return d.contactId
  } catch (e) {
    console.warn('[conversaciones] no se pudo unir la conversación:', e instanceof Error ? e.message : e)
    return null
  }
}
