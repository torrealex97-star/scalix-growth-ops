import type { SupabaseClient } from '@supabase/supabase-js'
import { asignarRoundRobin } from './asignar'
import { decidirAgente, esperaAntesDeEnviar, type MensajeHistorial } from './agente'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from './config'
import { esEstado } from './estados'
import { marcadoresPendientes } from './guion'
import { leerGuionActivo } from './guion-bd'
import { memoriaParaPrompt } from './memoria-bd'
import { registrarMensaje } from './persistir'
import { construirPrompt, guionParaConversacion, ORIGENES_GUION, validarBorrador } from './redactor'
import { evaluarTraspaso, exigeNoContactar, type MotivoTraspaso } from './traspaso'

// ORQUESTADOR DEL AGENTE DE SETTING: lo que ocurre DESPUÉS de guardar un mensaje entrante.
//
// Orden fijo, de lo más barato y seguro a lo más caro: (1) ¿puede actuar? (2) ¿ya se procesó este mensaje?
// (3) ¿hay señales de traspaso? (4) redactar con la IA (5) validar (6) borrador o envío. La IA solo se llama en
// el paso 4, y solo si los anteriores lo permiten. Todo efecto deja una fila en `conversation_events`.
//
// Las dependencias externas (IA y envío) se inyectan: así se prueba el flujo entero sin red.

export type DepsOrquestador = {
  ia: (req: {
    system: string
    messages: { role: 'user' | 'assistant'; content: string }[]
    maxTokens: number
    temperature?: number
  }) => Promise<{ text: string; engine?: string; model?: string }>
  enviar: (p: {
    conversationExternalId: string
    contactExternalId: string
    canal: string
    texto: string
  }) => Promise<{ messageId: string | null }>
  ahora?: () => Date
  /** Pausa (retardo humano antes de enviar). Se inyecta para probar sin esperar de verdad. */
  esperar?: (ms: number) => Promise<void>
  /** Número en [0,1) para elegir el retardo dentro de su rango. */
  aleatorio?: () => number
}

export type ResultadoOrquestador =
  | { accion: 'silencio'; motivo: string }
  | { accion: 'ya_procesado' }
  | { accion: 'traspaso'; motivo: string }
  | { accion: 'borrador'; texto: string }
  | { accion: 'enviado'; texto: string }
  | { accion: 'error'; error: string }

type FilaConv = {
  id: string
  external_id: string
  channel: string
  status: string
  ai_mode: string
  contact_id: string | null
  contact_external_id: string | null
  last_inbound_at: string | null
  labels: string[]
  assignee_id: string | null
}

const evento = async (
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  kind: string,
  data: Record<string, unknown>
) => {
  const { error } = await sb
    .from('conversation_events')
    .insert({ tenant_id: tenantId, conversation_id: conversationId, kind, data })
  // La acción principal ya se ejecutó; un 500 aquí provocaría reintentos del remitente y duplicaría
  // el efecto. La pérdida se hace visible a log, que es lo único honesto que queda.
  if (error) console.error(`[conversaciones] no se pudo registrar el evento '${kind}':`, error.message)
  return !error
}

async function traspasar(
  sb: SupabaseClient,
  tenantId: string,
  c: FilaConv,
  motivo: string,
  mensajeId: string,
  noContactar = false,
  repartir = false
) {
  const etiquetas = noContactar && !c.labels.includes('no-contactar') ? [...c.labels, 'no-contactar'] : c.labels
  const { error: traspasoErr } = await sb
    .from('conversations')
    .update({ status: 'abierta', ai_mode: 'off', labels: etiquetas, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', c.id)
  // El traspaso ES el cambio de estado: si no se escribió, la IA sigue contestando y hay que verlo.
  if (traspasoErr) console.error('[conversaciones] el traspaso no cambió la conversación:', traspasoErr.message)
  await evento(sb, tenantId, c.id, 'traspaso', { motivo, mensaje_id: mensajeId, no_contactar: noContactar })
  // Quien recibe el traspaso es una persona: si nadie es responsable aún, el reparto se lo da a un setter.
  if (repartir && !c.assignee_id) await asignarRoundRobin(sb, tenantId, c.id)
}

/**
 * Tras esperar: ¿sigue teniendo sentido enviar? `true` o el motivo de no hacerlo. Ante cualquier duda (no se puede
 * leer, el último mensaje ya no es el que se contesta, una persona intervino, el agente se apagó) NO se envía: una
 * respuesta tarde es un mal menor; una respuesta cruzada con una persona o con un mensaje nuevo, no.
 */
async function sigueVigente(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  mensajeEntranteId: string
): Promise<true | 'humano_atiende' | 'mensaje_nuevo' | 'agente_apagado' | 'no_comprobable'> {
  const [conv, ult, ajuste] = await Promise.all([
    sb.from('conversations').select('ai_mode').eq('tenant_id', tenantId).eq('id', conversationId).maybeSingle(),
    sb
      .from('conversation_messages')
      .select('external_id,author')
      .eq('tenant_id', tenantId)
      .eq('conversation_id', conversationId)
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb
      .from('integration_settings')
      .select('value')
      .eq('tenant_id', tenantId)
      .eq('key', CLAVE_CONFIG_AGENTE)
      .maybeSingle(),
  ])
  if (conv.error || ult.error || ajuste.error) return 'no_comprobable'
  const modo = (conv.data as { ai_mode?: string } | null)?.ai_mode
  const cfg = leerConfigAgente((ajuste.data as { value?: string } | null)?.value ?? null).config
  if (!cfg.activo || !cfg.permitirAutonomo || modo !== 'autonomo') return 'agente_apagado'
  const ultimo = ult.data as { external_id: string; author: string } | null
  if (!ultimo) return 'no_comprobable'
  if (ultimo.author === 'humano') return 'humano_atiende'
  if (ultimo.external_id !== mensajeEntranteId) return 'mensaje_nuevo'
  return true
}

/** Origen declarado al crear la conversación (evento `origen`). Un fallo de lectura no es grave: se usa el guion general. */
async function origenDeConversacion(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string
): Promise<string | null> {
  const { data, error } = await sb
    .from('conversation_events')
    .select('data')
    .eq('tenant_id', tenantId)
    .eq('conversation_id', conversationId)
    .eq('kind', 'origen')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) return null
  const tipo = (data as { data?: { tipo?: unknown } } | null)?.data?.tipo
  return typeof tipo === 'string' ? tipo : null
}

export async function procesarMensajeEntrante(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  mensajeEntranteId: string,
  deps: DepsOrquestador
): Promise<ResultadoOrquestador> {
  const ahora = deps.ahora?.() ?? new Date()
  const t0 = Date.now()

  const { data: fila, error } = await sb
    .from('conversations')
    .select('id,external_id,channel,status,ai_mode,contact_id,contact_external_id,last_inbound_at,labels,assignee_id')
    .eq('tenant_id', tenantId)
    .eq('id', conversationId)
    .maybeSingle()
  if (error || !fila) return { accion: 'error', error: 'conversación no encontrada' }
  const c = fila as FilaConv

  const { data: ajuste, error: ajusteErr } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  // Sin la configuración real no se sabe si el agente puede hablar: no se responde por defecto.
  if (ajusteErr) return { accion: 'error', error: 'no se pudo leer la configuración del agente' }
  const { config, guion } = leerConfigAgente((ajuste as { value?: string } | null)?.value ?? null)
  const repartir = config.repartoAutomatico

  // Barato primero: IA apagada en la conversación → la atiende una persona; solo se le busca responsable.
  if (c.ai_mode === 'off') {
    // Solo si nadie es responsable: así los mensajes siguientes de una conversación ya asignada no repiten 5 consultas.
    if (repartir && !c.assignee_id) await asignarRoundRobin(sb, tenantId, c.id)
    return { accion: 'silencio', motivo: 'conversacion_apagada' }
  }
  if (!config.activo) return { accion: 'silencio', motivo: 'agente_apagado' }

  const { data: filasMsg, error: filasMsgErr } = await sb
    .from('conversation_messages')
    .select('external_id,author,body,sent_at')
    .eq('tenant_id', tenantId)
    .eq('conversation_id', c.id)
    .order('sent_at', { ascending: false })
    .limit(30)
  // Sin historial la IA respondería a ciegas (o repetiría lo ya contestado).
  if (filasMsgErr) return { accion: 'error', error: 'no se pudo leer el historial de la conversación' }
  const mensajes = (
    (filasMsg ?? []) as { external_id: string; author: MensajeHistorial['autor']; body: string; sent_at: string }[]
  ).reverse()
  const historial: MensajeHistorial[] = mensajes.map((m) => ({ autor: m.author, texto: m.body, enviadoEn: m.sent_at }))

  const inicioDia = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())).toISOString()
  // Tope diario de INTERACCIONES del agente (cada mensaje procesado que llega a la IA, sea borrador o envío): contar
  // solo `ia_envio` dejaba sin tope el modo borrador, donde cada DM de un lead provocaba una llamada al modelo.
  const { count: enviosHoy, error: enviosErr } = await sb
    .from('conversation_events')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('kind', 'agente')
    .gte('created_at', inicioDia)
  // Un count ilegible no es 0: sin tope diario no se llama al modelo.
  if (enviosErr) return { accion: 'error', error: 'no se pudo comprobar el tope diario del agente' }

  const decision = decidirAgente(
    config,
    {
      canal: c.channel,
      estado: esEstado(c.status) ? c.status : 'abierta',
      aiMode: c.ai_mode === 'autonomo' ? 'autonomo' : c.ai_mode === 'borrador' ? 'borrador' : 'off',
      ultimoEntrante: c.last_inbound_at,
      historial,
      enviosHoyDelAgente: enviosHoy ?? 0,
    },
    ahora
  )
  if (!decision.actua) return { accion: 'silencio', motivo: decision.motivo }

  // Guion propio del tenant (solo para los mensajes que llegarían al modelo). Sin poder leerlo no se responde a ciegas;
  // con marcadores `[COMPLETAR: …]` sin resolver el agente calla: el guion está a medias.
  const guionActivo = await leerGuionActivo(sb, tenantId)
  if (!guionActivo.ok) return { accion: 'error', error: guionActivo.error }
  const guionTexto = guionActivo.texto
  if (guionTexto && marcadoresPendientes(guionTexto).length > 0)
    return { accion: 'silencio', motivo: 'guion_incompleto' }

  // Idempotencia: un mensaje se procesa UNA vez (el webhook se reintenta y la sincronización lo repite).
  const { data: previo, error: previoErr } = await sb
    .from('conversation_events')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('conversation_id', c.id)
    .eq('kind', 'agente')
    .eq('data->>mensaje_id', mensajeEntranteId)
    .limit(1)
    .maybeSingle()
  // Sin poder comprobar si ya se procesó, un reintento del webhook podría contestar dos veces.
  if (previoErr) return { accion: 'error', error: 'no se pudo comprobar la idempotencia del agente' }
  if (previo) return { accion: 'ya_procesado' }
  // El marcador `agente` ES la idempotencia: si no se guarda, un reintento del webhook volvería a procesar el mensaje y
  // podría contestar dos veces. Por eso este evento, a diferencia de los de bitácora, no se da por perdido: se corta.
  const marcado = await evento(sb, tenantId, c.id, 'agente', { mensaje_id: mensajeEntranteId, modo: decision.modo })
  if (!marcado) return { accion: 'error', error: 'no se pudo registrar el marcador de idempotencia del agente' }

  const ultimoLead = [...historial].reverse().find((m) => m.autor === 'lead')
  const traspaso = evaluarTraspaso(ultimoLead?.texto ?? '')
  if (traspaso.traspasar) {
    await traspasar(
      sb,
      tenantId,
      c,
      traspaso.motivo as MotivoTraspaso,
      mensajeEntranteId,
      exigeNoContactar(traspaso.motivo),
      repartir
    )
    return { accion: 'traspaso', motivo: traspaso.motivo ?? 'señal' }
  }

  // Datos que ya se conocen del lead: no se vuelven a preguntar.
  const conocidos = new Set<string>()
  if (c.contact_id) {
    const { data: contacto, error: contactoErr } = await sb
      .from('contacts')
      .select('qualification')
      .eq('tenant_id', tenantId)
      .eq('id', c.contact_id)
      .maybeSingle()
    // Sin la cualificación se volverían a preguntar datos que el lead ya dio.
    if (contactoErr) return { accion: 'error', error: 'no se pudo leer la cualificación del contacto' }
    const q = (contacto as { qualification?: Record<string, unknown> } | null)?.qualification
    for (const [k, v] of Object.entries(q ?? {})) if (k !== 'respuestas' && v !== null && v !== '') conocidos.add(k)
  }

  // Memoria: lo hablado fuera de la ventana del prompt y lo de otras conversaciones de la misma persona.
  const memoria = await memoriaParaPrompt(sb, tenantId, c, deps.ia)

  // Guion de ESTA conversación: su canal y, si hay ajustes por origen, cómo llegó la persona (el workflow de GHL lo
  // declara con el campo `origen`). El origen solo se consulta si hay algo que elegir con él.
  const origen = ORIGENES_GUION.some((o) => guion.origenes?.[o]) ? await origenDeConversacion(sb, tenantId, c.id) : null
  const guionConv = guionParaConversacion(guion, c.channel, origen)

  let texto: string
  try {
    const prompt = construirPrompt(
      guionConv,
      conocidos,
      historial.map((m) => ({ autor: m.autor === 'sistema' ? 'humano' : m.autor, texto: m.texto })),
      memoria,
      guionTexto
    )
    const r = await deps.ia({ system: prompt.system, messages: prompt.messages, maxTokens: 300, temperature: 0.4 })
    const v = validarBorrador(r.text, guionConv.enlaceAgenda, guionConv.temasProhibidos)
    if (!v.ok) {
      await traspasar(sb, tenantId, c, `validacion: ${v.motivo}`, mensajeEntranteId, false, repartir)
      return { accion: 'traspaso', motivo: `validacion: ${v.motivo}` }
    }
    texto = v.texto
  } catch (e) {
    // La IA no respondió: no se queda el lead sin atender. Pasa a una persona y se anota el motivo.
    const msg = e instanceof Error ? e.message : 'error de la IA'
    await traspasar(sb, tenantId, c, `ia_error: ${msg}`.slice(0, 200), mensajeEntranteId, false, repartir)
    return { accion: 'error', error: msg }
  }

  if (decision.modo === 'borrador') {
    await evento(sb, tenantId, c.id, 'borrador', { texto, mensaje_id: mensajeEntranteId, estado: 'pendiente' })
    return { accion: 'borrador', texto }
  }

  // Autónomo: se envía y se guarda como mensaje de la IA. Un fallo de envío traspasa; nunca reintenta a ciegas.
  if (!c.contact_external_id) {
    await traspasar(sb, tenantId, c, 'sin_contacto_ghl', mensajeEntranteId, false, repartir)
    return { accion: 'traspaso', motivo: 'sin_contacto_ghl' }
  }

  // Retardo «humano»: la espera cuenta desde que llegó el mensaje (se descuenta lo que tardó la IA). Mientras se espera
  // el mundo puede cambiar: si una persona contesta, llega otro mensaje del lead o se apaga el agente, NO se envía.
  const espera = esperaAntesDeEnviar(config, Date.now() - t0, deps.aleatorio)
  if (espera > 0) {
    await (deps.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(espera)
    const vigente = await sigueVigente(sb, tenantId, c.id, mensajeEntranteId)
    if (vigente !== true) {
      await evento(sb, tenantId, c.id, 'ia_descartada', { mensaje_id: mensajeEntranteId, motivo: vigente })
      return { accion: 'silencio', motivo: vigente }
    }
  }
  try {
    // Se anota ANTES de enviar: el eco que devuelve GHL se reconoce por este texto (lib/conversaciones/eco.ts).
    await evento(sb, tenantId, c.id, 'ia_intento', { texto, mensaje_id: mensajeEntranteId })
    const { messageId } = await deps.enviar({
      conversationExternalId: c.external_id,
      contactExternalId: c.contact_external_id,
      canal: c.channel,
      texto,
    })
    await registrarMensaje(sb, tenantId, {
      externalId: messageId ?? `ia-${mensajeEntranteId}`,
      conversationExternalId: c.external_id,
      contactExternalId: c.contact_external_id,
      canal: c.channel,
      direccion: 'saliente',
      autor: 'ia',
      texto,
      enviadoEn: ahora.toISOString(),
    })
    await evento(sb, tenantId, c.id, 'ia_envio', { mensaje_id: mensajeEntranteId, respuesta_id: messageId })
    return { accion: 'enviado', texto }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'error de envío'
    await traspasar(sb, tenantId, c, `envio_error: ${msg}`.slice(0, 200), mensajeEntranteId, false, repartir)
    return { accion: 'error', error: msg }
  }
}
