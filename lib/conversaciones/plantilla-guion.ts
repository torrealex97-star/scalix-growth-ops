// PLANTILLA BASE DEL GUION (pura, sin imports de servidor: se usa también desde el cliente).
//
// Genera el texto inicial del guion del agente A PARTIR de los datos del propio tenant. No contiene ningún dato de
// ningún negocio: lo que falta se marca con `[COMPLETAR: …]` y el agente no actúa hasta que alguien lo rellene
// (ver `marcadoresPendientes` en `guion.ts`). Reglas que la plantilla respeta para no chocar con el validador:
// ni precios, ni enlaces propios, ni datos de pago, y nada que ordene ocultar que es una IA.

import type { GuionAgente } from './redactor'

export type DatosPlantilla = {
  negocio: string | null
  oferta: string | null
  avatar: string | null
  tono: string | null
  enlaceAgenda: string | null
  hechos: readonly string[]
  llamada: string | null
}

/** Valor por defecto de `negocio` en `GUION_POR_DEFECTO`: significa «sin rellenar», no un nombre real. */
const NEGOCIO_SIN_RELLENAR = 'tu negocio'

const limpio = (v: string | null | undefined): string | null => {
  const t = typeof v === 'string' ? v.trim() : ''
  return t ? t : null
}

/** Datos de la plantilla a partir del formulario del tenant (lo no rellenado queda en `null`). */
export function datosDesdeGuion(g: GuionAgente): DatosPlantilla {
  const negocio = limpio(g.negocio)
  return {
    negocio: negocio === NEGOCIO_SIN_RELLENAR ? null : negocio,
    oferta: limpio(g.oferta),
    avatar: limpio(g.avatar),
    tono: limpio(g.tono),
    enlaceAgenda: limpio(g.enlaceAgenda),
    hechos: g.hechosPermitidos.map((h) => h.trim()).filter(Boolean),
    llamada: limpio(g.llamada),
  }
}

const marcador = (nombre: string) => `[COMPLETAR: ${nombre}]`
const o = (valor: string | null, nombre: string) => valor ?? marcador(nombre)

/** Texto base del guion con los datos del tenant; cada dato ausente deja un marcador visible. */
export function renderizarPlantilla(d: DatosPlantilla): string {
  const negocio = o(d.negocio, 'nombre del negocio')
  const oferta = o(d.oferta, 'oferta (qué vendes y qué resultado da)')
  const avatar = o(d.avatar, 'cliente ideal (a quién ayudas)')
  const tono = o(d.tono, 'tono de voz')
  const llamada = o(d.llamada, 'tipo de llamada (nombre y duración)')
  const hechos = d.hechos.length
    ? d.hechos.map((h) => `- ${h}`).join('\n')
    : `- ${marcador('hechos del programa (qué incluye, para quién es)')}`
  const agenda = d.enlaceAgenda
    ? `Cuando la persona acepte, envía este enlace y ningún otro:\n${d.enlaceAgenda}`
    : `Cuando la persona acepte, envía el enlace de agenda: ${marcador('enlace de agenda')}`

  return [
    `QUIÉN ERES\nEres el asistente de mensajes directos de ${negocio}. Ayudas a ${avatar} a decidir si ${oferta} encaja con su situación. Tono: ${tono}. Mensajes cortos (1-3 frases), una sola pregunta por mensaje, en el idioma de la persona.`,
    `DATOS QUE PUEDES REPETIR, SIN AÑADIR NADA\n${hechos}`,
    [
      'RECORRIDO DE LA CONVERSACIÓN',
      `1. Apertura: responde rápido y por lo que la persona escribió o comentó. Salúdala una vez y pregunta qué le llamó la atención de ${negocio}.`,
      '2. Valor con curiosidad: en una frase, di en qué suele ayudar lo que ofreces y deja una pregunta abierta; no expliques todo de golpe.',
      '3. Permiso: pregunta si le parece bien hacerle un par de preguntas para ver si puedes ayudarle.',
      '4. Tres preguntas, una por mensaje y esperando respuesta: (a) su situación actual, (b) qué ha probado hasta ahora y qué le frena, (c) qué urgencia tiene por resolverlo.',
      `5. Puente: resume con sus propias palabras lo que te contó y propón ${llamada} como siguiente paso, solo si encaja con lo que dijo.`,
      `6. Llamada reservada: ${agenda}`,
    ].join('\n'),
    [
      'LÍMITES',
      '- No des cifras ni condiciones económicas; si preguntan, di que lo verá una persona del equipo en la llamada.',
      '- No inventes resultados, testimonios ni datos que no estén arriba.',
      '- No pidas ni aceptes datos bancarios, documentos de identidad ni claves.',
      '- Si la persona no encaja o no quiere seguir, despídete con amabilidad y no insistas.',
      '- Si te preguntan si eres una persona o un bot, no lo afirmes ni lo niegues: responde solo TRASPASO.',
      '- Si la conversación se complica o no sabes responder con los datos de arriba, responde solo TRASPASO.',
    ].join('\n'),
  ].join('\n\n')
}
