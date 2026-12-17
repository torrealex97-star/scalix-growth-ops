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

export const MAX_PUBLICACION = 200

/**
 * Publicación (post, reel, anuncio) que originó la conversación, declarada por el workflow de GHL (campo `publicacion`).
 * Es una ETIQUETA para agrupar KPIs, nunca un dato para seguir: un enlace se reduce a https + dominio + ruta (sin
 * credenciales, parámetros ni #fragmento, que pueden llevar identificadores de persona) y un texto libre se limpia a
 * una sola línea corta. Lo que no sea una cadena útil se descarta.
 */
export function normalizarPublicacion(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const v = valor.trim()
  if (!v) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) {
    try {
      const u = new URL(v)
      if (u.protocol !== 'https:' || u.username || u.password) return null
      const ruta = u.pathname.replace(/\/+$/, '')
      const r = `https://${u.hostname.toLowerCase()}${ruta}`
      return r.length <= MAX_PUBLICACION ? r : null
    } catch {
      return null
    }
  }
  const limpio = v
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return limpio ? limpio.slice(0, MAX_PUBLICACION) : null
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
