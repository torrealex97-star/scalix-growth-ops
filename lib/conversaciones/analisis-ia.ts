// LLAMADA A LA IA PARA EL ANÁLISIS DIARIO DE UNA CONVERSACIÓN REAL (servidor).
// Pide un JSON corto y honesto: si el perfil no encaja o la persona no agenda, lo dice con el motivo. Si no hay
// datos suficientes, devuelve null en vez de inventar.

import { completeText, type AiEnv } from '@/lib/ai/provider'
import { interpretarAnalisisIa, type AnalisisIa } from './analisis'

export type TurnoAnalizable = { autor: string; texto: string }

export type ContextoAnalisis = {
  avatar?: string | null
  oferta?: string | null
  llamada?: string | null
}

const SYSTEM = `Eres un analista de conversaciones de venta por mensaje directo (setting). Recibes una conversación REAL entre un LEAD y el SETTER (puede ser una IA o una persona del equipo). Puede estar en Instagram, TikTok u otro canal.

Devuelve SOLO un JSON válido, sin texto alrededor, con esta forma exacta:
{"es_perfil": true|false|null, "motivo_perfil": "string corto", "agendo": true|false|null, "motivo_agenda": "string corto", "fase": "string corto", "resumen": "1-2 frases", "recomendacion": "string corto"}

Reglas:
- es_perfil: true si la persona encaja con el cliente ideal del negocio (usa el contexto si lo hay); false si no encaja; null si no hay datos suficientes. En motivo_perfil di por qué en una frase.
- agendo: true si en la conversación la persona agenda, acepta la llamada o reserva (aunque sea con el enlace de agenda); false si no agenda; null si aún está por decidir o no se puede saber. En motivo_agenda di por qué sí o por qué no (interés real, falta de dinero, no responde, pide precio, no es el perfil...).
- fase: apertura, cualificacion, objecion, propuesta_llamada o cierre.
- No inventes nada que no esté en la conversación. Si es muy corta, dilo en resumen y usa null donde no haya datos.`

/** Pasa los mensajes guardados a los turnos que lee la IA. Los del sistema (automatizaciones) no cuentan. */
export function turnosParaAnalisis(
  mensajes: readonly { direction: string; author: string; body: string }[]
): TurnoAnalizable[] {
  const salida: TurnoAnalizable[] = []
  for (const m of mensajes) {
    const t = (m.body ?? '').trim()
    if (!t || m.author === 'sistema') continue
    const autor =
      m.direction === 'entrante' || m.author === 'lead' ? 'LEAD' : m.author === 'ia' ? 'AGENTE (IA)' : 'SETTER'
    salida.push({ autor, texto: t })
  }
  return salida
}

export async function analizarConversacionReal(
  turnos: readonly TurnoAnalizable[],
  contexto: ContextoAnalisis,
  env: AiEnv
): Promise<AnalisisIa | null> {
  if (!turnos.some((t) => t.autor === 'LEAD')) return null
  const ctx = [
    contexto.avatar ? `Cliente ideal: ${contexto.avatar}` : null,
    contexto.oferta ? `Oferta: ${contexto.oferta}` : null,
    contexto.llamada ? `Llamada propuesta: ${contexto.llamada}` : null,
  ]
    .filter(Boolean)
    .join('\n')
  const texto = turnos
    .slice(-80)
    .map((t) => `${t.autor}: ${t.texto}`)
    .join('\n')
    .slice(-12_000)
  const user = `${ctx ? `CONTEXTO DEL NEGOCIO:\n${ctx}\n\n` : ''}CONVERSACIÓN:\n${texto}\n\nDevuelve SOLO el JSON del análisis.`
  const res = await completeText({ system: SYSTEM, user, maxTokens: 900, smart: true }, env)
  return interpretarAnalisisIa(res.text)
}
