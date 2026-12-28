import type { SupabaseClient } from '@supabase/supabase-js'
import { vincularPorDatoEscrito } from './vinculo'
import { resolverContactoGhl, type ContactoGhl } from './contacto-ghl'
import { siguienteEstado, esEstado, type Estado } from './estados'
import type { MensajeNormalizado } from './ingesta'

// PERSISTENCIA DE UN MENSAJE: conversación + mensaje + auditoría, IDEMPOTENTE.
//
// El mismo mensaje llega por webhook y por la sincronización de respaldo; guardarlo dos veces duplicaría
// contadores y estados. Por eso el efecto sobre la conversación (no leídos, estado, último entrante) solo se
// aplica si el mensaje es NUEVO (el insert con `ignoreDuplicates` no devuelve fila si ya existía).

export type FilaConversacion = {
  id: string
  status: string
  snoozed_until: string | null
  last_inbound_at: string | null
  last_message_at: string | null
  first_reply_at: string | null
  unread_count: number
  /** Setter humano asignado en GHL (id externo y nombre resuelto). */
  assignee_external_id?: string | null
  assignee_name?: string | null
  contact_id?: string | null
  contact_external_id?: string | null
}

export type ParcheConversacion = {
  status: Estado
  snoozed_until: string | null
  last_inbound_at: string | null
  last_message_at: string
  first_reply_at: string | null
  unread_count: number
}

const max = (a: string | null, b: string) => (a && a > b ? a : b)

/** PURO: cómo cambia una conversación al entrar un mensaje NUEVO. */
export function parchePorMensaje(c: FilaConversacion, m: MensajeNormalizado): ParcheConversacion {
  const actual = { estado: esEstado(c.status) ? c.status : ('abierta' as Estado), aplazadaHasta: c.snoozed_until }
  const evento =
    m.autor === 'lead'
      ? ({ tipo: 'mensaje_entrante' } as const)
      : m.autor === 'ia'
        ? ({ tipo: 'respuesta_ia' } as const)
        : m.autor === 'humano'
          ? ({ tipo: 'respuesta_humana' } as const)
          : null
  const sig = evento ? siguienteEstado(actual, evento) : actual
  return {
    status: sig.estado,
    snoozed_until: sig.aplazadaHasta,
    last_inbound_at: m.direccion === 'entrante' ? max(c.last_inbound_at, m.enviadoEn) : c.last_inbound_at,
    last_message_at: max(c.last_message_at, m.enviadoEn),
    // «Primera respuesta» = primer mensaje SALIENTE de una persona o de la IA tras un entrante.
    first_reply_at:
      c.first_reply_at ??
      (m.direccion === 'saliente' && (m.autor === 'humano' || m.autor === 'ia') && c.last_inbound_at
        ? m.enviadoEn
        : null),
    unread_count: m.direccion === 'entrante' ? c.unread_count + 1 : 0,
  }
}

export type ResultadoRegistro = { ok: true; nuevo: boolean; conversationId: string } | { ok: false; error: string }

export type OpcionesRegistro = {
  /**
   * Modo con el que nace una conversación NUEVA. Se resuelve de forma perezosa: solo se consulta cuando hay que
   * crear una (un mensaje de una conversación ya existente no paga la lectura). Si falla o no se pasa, nace `off`:
   * ante la duda la IA queda apagada.
   */
  modoNuevas?: () => Promise<'off' | 'borrador' | 'autonomo'>
  /**
   * Nombre del setter de GHL para un id externo. Se llama SOLO si la conversación es nueva o cambió de asignado: así
   * un mensaje normal no paga ninguna llamada externa. Si falla o no se pasa, el id se guarda y el nombre queda null.
   */
  nombreAsignado?: (externalId: string) => Promise<string | null>
  /**
   * Ficha del contacto en GHL cuando el mensaje no trae nombre. Se llama solo si la conversación no tiene contacto
   * vinculado; un fallo devuelve null y no bloquea el mensaje.
   */
  leerContacto?: (contactExternalId: string) => Promise<ContactoGhl | null>
}

export async function registrarMensaje(
  sb: SupabaseClient,
  tenantId: string,
  m: MensajeNormalizado,
  opciones: OpcionesRegistro = {}
): Promise<ResultadoRegistro> {
  // 1) Conversación (get-or-create por clave única).
  const { data: previa, error: errBusca } = await sb
    .from('conversations')
    .select(
      'id,status,snoozed_until,last_inbound_at,last_message_at,first_reply_at,unread_count,assignee_external_id,assignee_name,contact_id,contact_external_id'
    )
    .eq('tenant_id', tenantId)
    .eq('source', 'ghl')
    .eq('external_id', m.conversationExternalId)
    .maybeSingle()
  if (errBusca) return { ok: false, error: errBusca.message }

  let conv = previa as FilaConversacion | null
  let creadaAhora = false
  // Setter que declara este mensaje (webhook): solo se toca la asignación si viene y es distinta de la guardada.
  const asignadoNuevo = m.asignadoExternoId?.trim() || null
  const nombreAsignado = async (externalId: string): Promise<string | null> => {
    try {
      const n = await opciones.nombreAsignado?.(externalId)
      return typeof n === 'string' && n.trim() ? n.trim() : null
    } catch {
      return null
    }
  }
  const contactIdPrevio = (previa as { contact_id?: string | null } | null)?.contact_id ?? null
  const contactoExternoId =
    m.contactExternalId ?? (previa as { contact_external_id?: string | null } | null)?.contact_external_id ?? null
  let contactId = contactIdPrevio
  if (!contactId) {
    let contacto = m.contacto ?? null
    if (contactoExternoId && !contacto?.nombre) {
      try {
        const leido = await opciones.leerContacto?.(contactoExternoId)
        if (leido) {
          contacto = {
            ghlContactId: leido.ghlContactId ?? contacto?.ghlContactId ?? contactoExternoId,
            nombre: leido.nombre ?? contacto?.nombre ?? null,
            email: leido.email ?? contacto?.email ?? null,
            phone: leido.phone ?? contacto?.phone ?? null,
          }
        }
      } catch {
        // Sin ficha legible se conserva lo que traiga el payload; resolverContactoGhl decidirá.
      }
    }
    let contactErr: unknown = null
    try {
      contactId = await resolverContactoGhl(sb, tenantId, contacto, contactoExternoId, m.enviadoEn)
    } catch (e) {
      contactErr = e
    }
    // Un fallo de lectura no puede crear la conversación sin contacto (perdería la atribución). En una ya
    // existente el mensaje sí se guarda: el contacto se podrá enlazar en un reintento o en la siguiente pasada.
    if (contactErr) {
      const error = contactErr instanceof Error ? contactErr.message : String(contactErr)
      if (!conv) return { ok: false, error }
      console.warn('[conversaciones] no se pudo resolver el contacto de la conversación:', error)
    }
  }
  const vincular = previa && !contactIdPrevio && contactId ? contactId : null
  if (!conv) {
    // Una conversación nueva nace pendiente de que una persona la vea y con el modo que la subcuenta haya elegido
    // para las nuevas (por defecto, IA apagada).
    let modoInicial: 'off' | 'borrador' | 'autonomo' = 'off'
    try {
      const m2 = await opciones.modoNuevas?.()
      if (m2 === 'borrador' || m2 === 'autonomo') modoInicial = m2
    } catch {
      modoInicial = 'off'
    }
    const nombreInicial = asignadoNuevo ? await nombreAsignado(asignadoNuevo) : null
    const { data: creada, error: errCrea } = await sb
      .from('conversations')
      .upsert(
        {
          tenant_id: tenantId,
          source: 'ghl',
          external_id: m.conversationExternalId,
          channel: m.canal,
          contact_id: contactId,
          contact_external_id: m.contactExternalId,
          // Con la IA encendida la conversación nace «pendiente» (la atiende la IA), igual que al encenderla a mano.
          status: modoInicial === 'off' ? 'abierta' : 'pendiente',
          ai_mode: modoInicial,
          ...(asignadoNuevo ? { assignee_external_id: asignadoNuevo, assignee_name: nombreInicial } : {}),
        },
        { onConflict: 'tenant_id,source,external_id', ignoreDuplicates: false }
      )
      .select(
        'id,status,snoozed_until,last_inbound_at,last_message_at,first_reply_at,unread_count,assignee_external_id,assignee_name'
      )
      .single()
    if (errCrea || !creada) return { ok: false, error: errCrea?.message ?? 'no se pudo crear la conversación' }
    conv = creada as FilaConversacion
    creadaAhora = true
  }
  // Origen que declaró el workflow de GHL: se guarda UNA vez, al nacer la conversación (sin migración: es un evento).
  // Si falla no se pierde el mensaje; el embudo lo clasificará por quién escribió primero.
  if (creadaAhora && (m.origen || m.publicacion)) {
    const { error: errOrigen } = await sb.from('conversation_events').insert({
      tenant_id: tenantId,
      conversation_id: conv.id,
      kind: 'origen',
      data: { tipo: m.origen ?? null, fuente: 'campo', ...(m.publicacion ? { publicacion: m.publicacion } : {}) },
    })
    if (errOrigen) console.error('[conversaciones] no se pudo registrar el origen:', errOrigen.message)
  }

  // 2) Mensaje: idempotente. Si ya existía, no se toca nada más.
  const { data: insertado, error: errMsg } = await sb
    .from('conversation_messages')
    .upsert(
      {
        tenant_id: tenantId,
        conversation_id: conv.id,
        external_id: m.externalId,
        direction: m.direccion,
        author: m.autor,
        sent_by_external_id: m.enviadoPorExterno ?? null,
        body: m.texto.slice(0, 5000),
        sent_at: m.enviadoEn,
      },
      { onConflict: 'tenant_id,external_id', ignoreDuplicates: true }
    )
    .select('id')
    .maybeSingle()
  if (errMsg) return { ok: false, error: errMsg.message }
  // El mensaje YA existía. Si es un entrante cuyo efecto sobre la conversación no llegó a aplicarse (la primera entrega
  // insertó el mensaje y falló la actualización → 500 → reintento de GHL), se aplica ahora: antes el reintento veía
  // «ya existe», no avanzaba last_inbound_at ni despertaba al agente, y el lead se quedaba sin respuesta.
  const efectoPendiente = m.direccion === 'entrante' && (conv.last_inbound_at ?? '') < m.enviadoEn
  const cambioAsignado = !!asignadoNuevo && asignadoNuevo !== (conv.assignee_external_id ?? null)
  if (!insertado && !efectoPendiente) {
    // El mensaje ya existía, pero el webhook puede traer una asignación nueva o el contacto que faltaba.
    const cambios: Record<string, unknown> = {}
    if (cambioAsignado) {
      cambios.assignee_external_id = asignadoNuevo
      cambios.assignee_name = await nombreAsignado(asignadoNuevo!)
    }
    if (vincular) cambios.contact_id = vincular
    if (Object.keys(cambios).length > 0) {
      const { error: errAsig } = await sb
        .from('conversations')
        .update({ ...cambios, updated_at: new Date().toISOString() })
        .eq('id', conv.id)
        .eq('tenant_id', tenantId)
      if (errAsig) return { ok: false, error: errAsig.message }
    }
    return { ok: true, nuevo: false, conversationId: conv.id }
  }

  // 3) Efecto sobre la conversación y auditoría (solo para mensajes nuevos).
  const estadoAnterior = conv.status
  const parche = parchePorMensaje(conv, m)
  const cambioAsignadoEnvio = cambioAsignado
    ? { assignee_external_id: asignadoNuevo, assignee_name: await nombreAsignado(asignadoNuevo!) }
    : {}
  const { error: errUp } = await sb
    .from('conversations')
    .update({
      ...parche,
      channel: m.canal,
      updated_at: new Date().toISOString(),
      ...(vincular ? { contact_id: vincular } : {}),
      ...cambioAsignadoEnvio,
    })
    .eq('id', conv.id)
    .eq('tenant_id', tenantId)
  if (errUp) return { ok: false, error: errUp.message }
  if (parche.status !== estadoAnterior) {
    const { error: errEvento } = await sb.from('conversation_events').insert({
      tenant_id: tenantId,
      conversation_id: conv.id,
      kind: 'estado',
      data: { de: estadoAnterior, a: parche.status, por: m.autor },
    })
    // El cambio de estado ya se aplicó; la pérdida del evento se ve a log.
    if (errEvento) console.error('[conversaciones] no se pudo registrar el cambio de estado:', errEvento.message)
  }
  if (m.direccion === 'entrante') await vincularPorDatoEscrito(sb, tenantId, conv.id, [m.texto])
  return { ok: true, nuevo: true, conversationId: conv.id }
}
