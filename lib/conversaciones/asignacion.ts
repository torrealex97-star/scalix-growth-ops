// DE QUIÉN ES CADA CONVERSACIÓN (puro). `assignee_id` es la persona de la app; lo que manda GHL vive en
// `assignee_external_id`. Una asignación hecha a mano no la pisa nunca un proceso automático.

const LIDERAZGO = new Set(['admin', 'director', 'manager', 'marketing'])

export const esLiderazgo = (rol: string) => LIDERAZGO.has(rol)

/** Liderazgo asigna a cualquiera. El resto solo coge una libre o suelta la suya: no se quita trabajo a nadie. */
export function puedeAsignar(p: { rol: string; userId: string; actual: string | null; nueva: string | null }): boolean {
  if (esLiderazgo(p.rol)) return true
  if (p.nueva === p.userId) return p.actual === null || p.actual === p.userId
  return p.nueva === null && p.actual === p.userId
}

export type MiembroConversaciones = { id: string; nombre: string; rol: string }

/**
 * A quién puede dar de golpe todas las libres: liderazgo, a cualquiera; una setter, a sí misma y solo si es la única
 * setter (con dos, quedárselas todas sería quitárselas a la otra).
 */
export function puedeAsignarLibres(p: {
  rol: string
  userId: string
  destino: string
  equipo: readonly MiembroConversaciones[]
}): boolean {
  if (!p.equipo.some((m) => m.id === p.destino)) return false
  if (esLiderazgo(p.rol)) return true
  const setters = p.equipo.filter((m) => m.rol === 'setter')
  return p.destino === p.userId && setters.length === 1 && setters[0].id === p.userId
}

/**
 * Conversaciones que cuentan en el inicio de una persona. En cuanto tiene alguna asignada se enseñan solo las suyas;
 * mientras no tenga ninguna, las de la cuenta, y la pantalla lo dice.
 */
export function ambitoDe<T extends { assignee_id?: string | null }>(
  filas: readonly T[],
  userId: string
): { ambito: 'mias' | 'cuenta'; filas: T[]; sinAsignar: number } {
  const mias = filas.filter((f) => f.assignee_id === userId)
  return {
    ambito: mias.length > 0 ? 'mias' : 'cuenta',
    filas: mias.length > 0 ? mias : [...filas],
    sinAsignar: filas.filter((f) => !f.assignee_id).length,
  }
}
