export type RadarParado = { motivo: 'limite' | 'proveedor'; ultimaLectura: string | null }

/** El radar está parado si su última lectura automática falló. No expone el texto del proveedor. */
export function radarParado(
  automatico: boolean,
  ultima: { status: string | null; error_message?: string | null } | null,
  ultimaCorrecta: string | null
): RadarParado | null {
  if (!automatico || (ultima?.status !== 'error' && ultima?.status !== 'timeout')) return null
  return {
    motivo: /limit|quota/i.test(ultima.error_message || '') ? 'limite' : 'proveedor',
    ultimaLectura: ultimaCorrecta,
  }
}

/** 48 horas, 7, 30 y 90 días. */
export const HORAS = [48, 7 * 24, 30 * 24, 90 * 24]
/** Un múltiplo de 2 es la misma marca «outlier» de la pantalla. */
const DESTACA = 2
const SUFICIENTES = 5

/**
 * Qué se enseña: lo que hizo al menos el doble de lo normal de su creador. Sin periodo elegido, el más corto que tenga
 * suficientes. Si nada destaca se enseña todo lo que hay en el periodo, para no dejar la pantalla vacía.
 */
export function elegirVentana<T extends { published_at: string | null; outlier_score: number | null }>(
  posts: T[],
  ahora: Date,
  pedidas?: number
): { horas: number; posts: T[] } {
  const en = (h: number) =>
    posts.filter((p) => p.published_at && Date.parse(p.published_at) >= ahora.getTime() - h * 3_600_000)
  const destacan = (lista: T[]) => lista.filter((p) => (p.outlier_score ?? 0) >= DESTACA)
  const horas =
    HORAS.find((h) => h === pedidas) ??
    HORAS.find((h) => destacan(en(h)).length >= SUFICIENTES) ??
    HORAS[HORAS.length - 1]
  const lista = en(horas)
  const mejores = destacan(lista)
  return { horas, posts: mejores.length ? mejores : lista }
}
