// TIPO DE NEGOCIO → OBJETIVO DE ASISTENCIA.
//
// Decidido por el dueño: 50 % en B2C y 70 % en B2B, como MÍNIMO (llegar a más nunca es malo). Sin tipo
// de negocio elegido no hay objetivo, y sin objetivo no hay color.

import type { DefinicionMetrica } from './modelo'

export type TipoNegocio = 'b2c' | 'b2b'

export const OBJETIVO_ASISTENCIA: Record<TipoNegocio, number> = { b2c: 50, b2b: 70 }
export const ETIQUETA_TIPO_NEGOCIO: Record<TipoNegocio, string> = {
  b2c: 'B2C (vendes a particulares)',
  b2b: 'B2B (vendes a empresas)',
}

/**
 * Lee el tipo guardado. El campo fue texto libre, así que admite «formación B2C». Si el texto nombra los
 * dos, o ninguno, no se adivina: `null` y la pantalla pide elegir.
 */
export function leerTipoNegocio(texto: string | null | undefined): TipoNegocio | null {
  const t = (texto ?? '').toLowerCase()
  const b2c = /\bb2c\b/.test(t)
  const b2b = /\bb2b\b/.test(t)
  if (b2c === b2b) return null
  return b2c ? 'b2c' : 'b2b'
}

/** La definición con el objetivo que corresponde a este negocio. Solo cambia la asistencia. */
export function conObjetivoDelNegocio<T extends DefinicionMetrica>(def: T, tipo: TipoNegocio | null | undefined): T {
  if (def.key !== 'show_rate' || !tipo) return def
  return { ...def, targetType: 'minimo', target: OBJETIVO_ASISTENCIA[tipo] }
}
