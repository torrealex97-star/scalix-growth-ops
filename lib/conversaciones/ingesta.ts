// INGESTA DE MENSAJES (pura): convierte lo que manda GHL (webhook o sincronización) en filas listas para guardar.
// Idempotente por `external_id`: el mismo mensaje por webhook y por sincronización es UNA fila. Patrones de
// Chatwoot (MIT): responder 200 enseguida, y los ECOS de nuestros propios envíos no se tratan como mensajes del lead.

import { nombreDeContactoGhl, type ContactoGhl } from './contacto-ghl'
import { normalizarOrigen, normalizarPublicacion, type Origen } from './origen'

export type AutorMensaje = 'lead' | 'humano' | 'ia' | 'sistema'

export type MensajeNormalizado = {
  externalId: string
  conversationExternalId: string
  contactExternalId: string | null
  canal: string
  direccion: 'entrante' | 'saliente'
  autor: AutorMensaje
  texto: string
  enviadoEn: string
  /** Origen que declaró el workflow de GHL (campo `origen`); `null` = no lo dijo. */
  origen?: Exclude<Origen, 'apertura'> | null
  /** Publicación que originó la conversación (campo opcional `publicacion` del workflow de GHL). */
  publicacion?: string | null
  /** Usuario de GHL asignado a la conversación (campo `assignedTo` o el usuario del mensaje). Ausente = no lo dijo. */
  asignadoExternoId?: string
  /** Id del usuario de GHL que escribió el mensaje saliente (`userId`); `null` si no lo informó. */
  enviadoPorExterno?: string | null
  /** Nombre/email/teléfono del contacto si el payload del webhook los trae (opcional). */
  contacto?: ContactoGhl
}

type Json = Record<string, unknown>
const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const txt = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

function canalDe(tipo: string): string {
  const t = tipo.replace(/^TYPE_/, '').toLowerCase()
  if (t === 'ig' || t === 'instagram') return 'instagram'
  if (t === 'fb' || t === 'facebook') return 'facebook'
  return t || 'chat'
}

function fechaIso(v: unknown): string | null {
  const t = typeof v === 'number' ? v : Date.parse(txt(v))
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/**
 * Webhook `InboundMessage` / `OutboundMessage` de GHL. Devuelve `null` si no es un mensaje que se pueda guardar
 * (sin id, sin conversación o sin fecha): no se inventa nada. `idsEnviadosPorLaApp` son los ids que la propia app
 * envió (agente de IA o composer): su eco se marca como `ia` / `humano` y no como entrante.
 */
export function normalizarMensajeGhl(
  payload: unknown,
  idsEnviadosPorLaApp: ReadonlyMap<string, 'ia' | 'humano'> = new Map()
): MensajeNormalizado | null {
  if (!esObjeto(payload)) return null
  const externalId = txt(payload.messageId) || txt(payload.id)
  const conversationExternalId = txt(payload.conversationId)
  const enviadoEn = fechaIso(payload.dateAdded) ?? fechaIso(payload.timestamp)
  if (!externalId || !conversationExternalId || !enviadoEn) return null

  const direccion = txt(payload.direction).toLowerCase() === 'inbound' ? 'entrante' : 'saliente'
  const propio = idsEnviadosPorLaApp.get(externalId)
  const autor: AutorMensaje = direccion === 'entrante' ? 'lead' : (propio ?? 'humano')
  const cuerpo = txt(payload.body)
  // El setter humano asignado: primero la asignación de la conversación; si no viene, el usuario del mensaje.
  const asignado =
    txt(payload.assignedTo) || txt(payload.assignedToUserId) || txt(payload.assignedUserId) || txt(payload.userId)
  const contactId = txt(payload.contactId) || null
  const contactoRaw = esObjeto(payload.contact) ? payload.contact : {}
  const nombreContacto = nombreDeContactoGhl({
    name: contactoRaw.name,
    firstName: contactoRaw.firstName ?? payload.firstName ?? payload.first_name,
    lastName: contactoRaw.lastName ?? payload.lastName ?? payload.last_name,
    fullName: contactoRaw.fullName ?? payload.fullName,
    contactName: contactoRaw.contactName ?? payload.contactName ?? payload.contact_name,
  })
  const emailContacto =
    txt(contactoRaw.email) || txt(payload.contactEmail) || txt(payload.contact_email) || txt(payload.email) || null
  const phoneContacto =
    txt(contactoRaw.phone) || txt(payload.contactPhone) || txt(payload.contact_phone) || txt(payload.phone) || null
  const contacto =
    nombreContacto || emailContacto || phoneContacto
      ? { ghlContactId: contactId, nombre: nombreContacto, email: emailContacto, phone: phoneContacto }
      : undefined
  return {
    externalId,
    conversationExternalId,
    contactExternalId: contactId,
    canal: canalDe(txt(payload.messageType) || txt(payload.type)),
    direccion,
    autor,
    texto: cuerpo || `(${txt(payload.messageType) || 'mensaje'} sin texto)`,
    enviadoEn,
    origen: normalizarOrigen(payload.origen ?? payload.origin),
    publicacion: normalizarPublicacion(payload.publicacion ?? payload.post ?? payload.postUrl ?? payload.post_url),
    ...(asignado ? { asignadoExternoId: asignado } : {}),
    // Solo en mensajes salientes de una persona: el remitente permite atribuir la agenda al setter que escribió.
    enviadoPorExterno: direccion === 'saliente' && autor === 'humano' ? txt(payload.userId) || null : null,
    ...(contacto ? { contacto } : {}),
  }
}

/** Mensajes ya guardados que no hay que volver a insertar (el eco por webhook de lo que ya trajo la sincronización). */
export function sinDuplicados<T extends { externalId: string }>(
  nuevos: readonly T[],
  yaGuardados: ReadonlySet<string>
): T[] {
  const vistos = new Set<string>()
  const salida: T[] = []
  for (const m of nuevos) {
    if (yaGuardados.has(m.externalId) || vistos.has(m.externalId)) continue
    vistos.add(m.externalId)
    salida.push(m)
  }
  return salida
}

/** Último mensaje ENTRANTE de una lista: de él depende la ventana de respuesta. */
export function ultimoEntrante(mensajes: readonly MensajeNormalizado[]): string | null {
  let mejor: string | null = null
  for (const m of mensajes) if (m.direccion === 'entrante' && (!mejor || m.enviadoEn > mejor)) mejor = m.enviadoEn
  return mejor
}
