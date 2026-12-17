import {
  enlacesDelGuion,
  MAX_EJEMPLO_AGENTE,
  MAX_EJEMPLO_LEAD,
  MAX_EJEMPLOS_POR_FASE,
  motivoEjemploEnGuion,
  type EjemploFase,
  type FaseEjemplo,
  type GuionAgente,
} from './redactor'

// EJEMPLOS DESDE BORRADORES APROBADOS. Un borrador que una persona aprobó (o corrigió y envió) es la mejor muestra de
// «así queremos que conteste». Esta lógica pura convierte esos pares (lo que dijo el lead → lo que se envió) en
// ejemplos candidatos para el guion. Nunca se guardan solos: la persona los revisa y los añade; al guardar pasan por
// las mismas reglas duras que cualquier ejemplo.

export const MAX_SUGERENCIAS = 12

export type BorradorAprobado = {
  /** id del evento `borrador`. */
  id: string
  conversationId: string
  /** Texto propuesto por la IA. */
  texto: string
  /** external_id del mensaje del lead al que respondía. */
  mensajeId: string | null
  /** id del mensaje enviado al aprobarlo (si se aprobó con ediciones es el texto corregido). */
  respuestaId: string | null
}

export type MensajeLeido = { external_id: string; conversation_id: string; body: string | null }

export type Sugerencia = EjemploFase & {
  eventoId: string
  /** La persona corrigió el texto antes de enviarlo: es la muestra más valiosa. */
  editado: boolean
}

/**
 * Quita lo que identifica a una persona antes de enseñar el texto como ejemplo: correos, teléfonos / números largos y
 * usuarios (@…). Un ejemplo entra al prompt de TODAS las conversaciones, así que no puede arrastrar datos de un lead.
 * Los enlaces https se dejan (el de agenda es lo que se quiere ver) y los valida `motivoEjemploEnGuion`.
 */
export function anonimizar(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/(^|[^\w/])@[\w.]{2,}/g, '$1[usuario]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[número]')
    .replace(/\s+/g, ' ')
    .trim()
}

const PALABRAS_OBJECION =
  /\b(caro|car[ao]s?|precio|pensarlo|pensar|no s[eé]|dudo|tiempo|luego|m[aá]s adelante|no puedo|dinero)\b/i

/** Fase más probable de una pareja lead → agente: enlace enviado = propuesta de llamada; pega del lead = objeción. */
export function faseProbable(lead: string, agente: string, enlaces: readonly string[]): FaseEjemplo {
  if (enlaces.some((e) => agente.includes(e))) return 'propuesta_llamada'
  if (PALABRAS_OBJECION.test(lead)) return 'objecion'
  return 'cualificacion'
}

const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Candidatos a partir de borradores aprobados. Descarta lo que no sirve como ejemplo: sin texto, más largo que el
 * máximo (recortar cambiaría su sentido), que rompa una regla dura con los enlaces del guion, repetido o ya presente.
 * Primero los editados por una persona, luego el resto (más reciente primero: llegan ordenados así).
 */
export function sugerirEjemplos(
  borradores: readonly BorradorAprobado[],
  mensajes: readonly MensajeLeido[],
  guion: GuionAgente
): Sugerencia[] {
  const porExterno = new Map<string, MensajeLeido>()
  for (const m of mensajes) porExterno.set(`${m.conversation_id}:${m.external_id}`, m)
  const enlaces = enlacesDelGuion(guion)
  const vistos = new Set((guion.ejemplos ?? []).map((e) => norm(e.agente)))

  const salida: Sugerencia[] = []
  for (const b of borradores) {
    const enviado = b.respuestaId ? porExterno.get(`${b.conversationId}:${b.respuestaId}`)?.body : null
    const original = (b.texto ?? '').trim()
    // El texto enviado (con las correcciones de la persona) manda sobre el de la IA.
    const crudoAgente = (enviado ?? '').trim() || original
    const lead = b.mensajeId ? (porExterno.get(`${b.conversationId}:${b.mensajeId}`)?.body ?? '') : ''
    const agente = anonimizar(crudoAgente)
    const leadLimpio = anonimizar(lead)
    if (!agente || agente.length > MAX_EJEMPLO_AGENTE || leadLimpio.length > MAX_EJEMPLO_LEAD) continue
    if (motivoEjemploEnGuion({ agente }, guion)) continue
    const clave = norm(agente)
    if (vistos.has(clave)) continue
    vistos.add(clave)
    salida.push({
      eventoId: b.id,
      fase: faseProbable(leadLimpio, agente, enlaces),
      lead: leadLimpio,
      agente,
      editado: !!enviado && norm(enviado) !== norm(original),
    })
  }
  salida.sort((a, b) => Number(b.editado) - Number(a.editado))
  return salida.slice(0, MAX_SUGERENCIAS)
}

/** ¿Cabe otro ejemplo en esa fase? (el editor no deja pasar de `MAX_EJEMPLOS_POR_FASE`). */
export function cabeEnFase(ejemplos: readonly EjemploFase[], fase: FaseEjemplo): boolean {
  return ejemplos.filter((e) => e.fase === fase).length < MAX_EJEMPLOS_POR_FASE
}
