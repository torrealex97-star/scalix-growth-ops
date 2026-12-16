// ORIGEN DE UNA CONVERSACIÓN (puro y ligero): de dónde viene la persona. Vive aparte para que la ingesta del
// webhook no arrastre el módulo del embudo.

export type Origen = 'privado' | 'comentario' | 'seguidor' | 'apertura'
export const ORIGENES: readonly Origen[] = ['privado', 'comentario', 'seguidor', 'apertura']
export const ETIQUETA_ORIGEN: Record<Origen, string> = {
  privado: 'Escribió por privado',
  comentario: 'Respondió a un comentario',
  seguidor: 'Seguidor al que se abrió',
  apertura: 'Abierta por nosotros (sin clasificar)',
}

/**
 * Origen DECLARADO por el workflow de GHL (campo `origen`): se aceptan sinónimos y se descarta lo desconocido.
 * `apertura` nunca se declara: es lo que se infiere cuando escribimos nosotros primero y nadie dijo de dónde viene.
 */
export function normalizarOrigen(valor: unknown): Exclude<Origen, 'apertura'> | null {
  if (typeof valor !== 'string') return null
  const v = valor.trim().toLowerCase()
  if (!v) return null
  if (/coment|comment/.test(v)) return 'comentario'
  if (/segui|follow/.test(v)) return 'seguidor'
  if (/priv|dm|direct|inbound|entrante|escrib/.test(v)) return 'privado'
  return null
}
