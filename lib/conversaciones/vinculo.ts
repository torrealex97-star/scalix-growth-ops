import type { SupabaseClient } from '@supabase/supabase-js'
import { escaparLike } from '@/lib/search/like'
import { equipoDeConversaciones } from './equipo'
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

/** La conversación pasa a llevarla la setter de la agenda, solo si no la lleva nadie. Nunca lanza. */
export async function asignarSetterDeLaAgenda(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  setterId: string | null
): Promise<void> {
  if (!setterId) return
  try {
    if (!(await equipoDeConversaciones(sb, tenantId)).some((m) => m.id === setterId)) return
    const { error } = await sb
      .from('conversations')
      .update({ assignee_id: setterId, updated_at: new Date().toISOString() })
      .eq('tenant_id', tenantId)
      .eq('id', conversationId)
      .is('assignee_id', null)
    if (error) throw new Error(error.message)
  } catch (e) {
    console.warn('[conversaciones] unida, pero sin asignar a su setter:', e instanceof Error ? e.message : e)
  }
}

/**
 * Al entrar una agenda: busca su correo y su teléfono en los chats de la subcuenta. Hace falta porque lo normal es dar el
 * correo ANTES de reservar, cuando la ficha de la agenda aún no existe. Nunca lanza: no puede tumbar un webhook.
 */
export async function unirChatDeLaAgenda(sb: SupabaseClient, tenantId: string, contactId: string): Promise<void> {
  try {
    const { data: ficha, error } = await sb
      .from('contacts')
      .select('email_normalized,phone_normalized')
      .eq('tenant_id', tenantId)
      .eq('id', contactId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    const f = ficha as { email_normalized: string | null; phone_normalized: string | null } | null
    const digitos = f?.phone_normalized?.replace(/\D/g, '') ?? ''
    // El patrón solo encuentra candidatas (el teléfono puede llevar espacios); quien decide es `vincularPorDatoEscrito`.
    const patrones = [
      f?.email_normalized ? `%${escaparLike(f.email_normalized)}%` : null,
      digitos.length >= 9 ? `%${[...digitos].join('%')}%` : null,
    ].filter((p): p is string => !!p)
    const halladas = await Promise.all(
      patrones.map((p) =>
        sb
          .from('conversation_messages')
          .select('conversation_id')
          .eq('tenant_id', tenantId)
          .eq('direction', 'entrante')
          .ilike('body', p)
          .limit(20)
      )
    )
    const ids = new Set<string>()
    for (const r of halladas) {
      if (r.error) throw new Error(r.error.message)
      for (const m of (r.data ?? []) as { conversation_id: string }[]) ids.add(m.conversation_id)
    }
    for (const id of ids) {
      const { data: mensajes, error: errMensajes } = await sb
        .from('conversation_messages')
        .select('body')
        .eq('tenant_id', tenantId)
        .eq('conversation_id', id)
        .eq('direction', 'entrante')
        .limit(1000)
      if (errMensajes) throw new Error(errMensajes.message)
      const textos = ((mensajes ?? []) as { body: string }[]).map((m) => m.body)
      if ((await vincularPorDatoEscrito(sb, tenantId, id, textos)) !== contactId) continue
      const { data: citas } = await sb
        .from('appointments')
        .select('setter_id')
        .eq('tenant_id', tenantId)
        .eq('contact_id', contactId)
        .order('appointment_datetime', { ascending: false })
        .limit(20)
      const setter = ((citas ?? []) as { setter_id: string | null }[]).find((c) => c.setter_id)?.setter_id ?? null
      await asignarSetterDeLaAgenda(sb, tenantId, id, setter)
    }
  } catch (e) {
    console.warn('[conversaciones] no se pudo buscar el chat de la agenda:', e instanceof Error ? e.message : e)
  }
}

const primerNombre = (n: string | null) =>
  (n ?? '')
    .trim()
    .split(/\s+/)[0]
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export type AgendaCandidata = { id: string; contactId: string; nombre: string; fecha: string | null; pista: boolean }

/**
 * PURO: una agenda por persona (la más reciente), con las que se llaman igual delante. El nombre solo ORDENA la lista:
 * unir lo decide una persona.
 */
export function candidatasDeAgenda(
  citas: readonly { id: string; contact_id: string; appointment_datetime: string | null; nombre: string | null }[],
  nombreDelChat: string | null
): AgendaCandidata[] {
  const chat = primerNombre(nombreDelChat)
  const porPersona = new Map<string, AgendaCandidata>()
  for (const c of [...citas].sort((a, b) =>
    (b.appointment_datetime ?? '').localeCompare(a.appointment_datetime ?? '')
  )) {
    if (porPersona.has(c.contact_id)) continue
    porPersona.set(c.contact_id, {
      id: c.id,
      contactId: c.contact_id,
      nombre: c.nombre?.trim() || 'Sin nombre',
      fecha: c.appointment_datetime,
      pista: chat.length > 2 && primerNombre(c.nombre) === chat,
    })
  }
  return [...porPersona.values()].sort((a, b) => Number(b.pista) - Number(a.pista))
}
