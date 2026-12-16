// DIAGNÓSTICO DEL WEBHOOK DE MENSAJES (puro): cuando GHL llama bien (secreto correcto) pero el cuerpo no trae lo que
// hace falta, la causa es siempre «el workflow de GHL no manda tal campo». Decirlo con el NOMBRE del campo evita
// que la persona adivine. Solo se guardan NOMBRES de campos, jamás valores: el cuerpo es de un lead.

export const CAMPOS_OBLIGATORIOS = ['messageId', 'conversationId', 'dateAdded', 'direction', 'messageType'] as const
export const CAMPOS_RECOMENDADOS = ['contactId', 'body', 'origen'] as const

export const CLAVE_DIAGNOSTICO_WEBHOOK = 'conversaciones_ghl_diagnostico'

export type DiagnosticoWebhook = {
  /** Cuándo llegó la petición (ISO). */
  en: string
  /** Campos obligatorios que no vinieron (o vinieron vacíos). */
  faltan: string[]
  /** Campos que conviene mandar (vincular el contacto, el texto). */
  recomendados: string[]
  /** Nombres de los campos que SÍ vinieron (máx. 30), para ver qué manda realmente GHL. */
  claves: string[]
}

type Json = Record<string, unknown>
const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const lleno = (v: unknown) => (typeof v === 'string' ? v.trim() !== '' : typeof v === 'number')

/** Alias que `normalizarMensajeGhl` ya acepta: no se pide `messageId` si viene `id`, ni `dateAdded` si viene `timestamp`. */
const ALIAS: Record<string, string> = { messageId: 'id', dateAdded: 'timestamp', messageType: 'type' }

function presente(p: Json, campo: string): boolean {
  return lleno(p[campo]) || (campo in ALIAS && lleno(p[ALIAS[campo]]))
}

/** `null` si el cuerpo está completo; si no, qué falta. Un cuerpo que ni es un objeto falta TODO. */
export function diagnosticarCuerpo(payload: unknown, ahora: Date = new Date()): DiagnosticoWebhook | null {
  const p = esObjeto(payload) ? payload : {}
  const faltan = CAMPOS_OBLIGATORIOS.filter((c) => !presente(p, c))
  const recomendados = CAMPOS_RECOMENDADOS.filter((c) => !presente(p, c))
  if (faltan.length === 0) return null
  return {
    en: ahora.toISOString(),
    faltan,
    recomendados,
    claves: Object.keys(p)
      .map((k) => k.slice(0, 40))
      .slice(0, 30),
  }
}

/** Lee lo guardado sin fiarse de ello. */
export function leerDiagnosticoWebhook(guardado: unknown): DiagnosticoWebhook | null {
  let j: unknown = guardado
  if (typeof guardado === 'string') {
    try {
      j = JSON.parse(guardado)
    } catch {
      return null
    }
  }
  if (!esObjeto(j) || typeof j.en !== 'string' || !Number.isFinite(Date.parse(j.en))) return null
  const lista = (v: unknown) =>
    Array.isArray(v)
      ? v
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.slice(0, 40))
          .slice(0, 30)
      : []
  return { en: j.en, faltan: lista(j.faltan), recomendados: lista(j.recomendados), claves: lista(j.claves) }
}
