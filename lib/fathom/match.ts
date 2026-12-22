// Decisión de a qué cita pertenece una reunión de Fathom.
//
// Está aislada del sync a propósito: es la parte con reglas, y así se puede probar sin red ni base
// de datos. El sync solo obedece lo que esta función decide.
//
// EL PROBLEMA QUE RESUELVE. La versión anterior, cuando había varias citas candidatas en una
// ventana de ±12 h, escribía la transcripción en TODAS, con un comentario que lo presentaba como
// la opción prudente ("mejor que arriesgar una asociación incorrecta"). No lo era:
//   - La misma llamada quedaba duplicada en N citas, así que el análisis de IA y las herramientas
//     de Voice of Customer la contaban N veces.
//   - El mismo fathom_meeting_id quedaba estampado en N filas.
//   - En el re-sync siguiente, la comprobación de "ya importada" encontraba una y saltaba: parecía
//     idempotente habiendo dejado N-1 filas con una llamada que no ocurrió ahí.
// Atribuir una llamada a una cita donde no pasó no es más prudente que no atribuirla. Ante la duda,
// esto NO decide: manda el caso a una cola para que lo resuelva una persona.
//
// EVIDENCIA FUERTE PARA MARCAR ASISTENCIA (citas pasadas):
//   - identificador estable de la reunión de Fathom;
//   - email externo que ya identifica a un contacto;
//   - UNA sola cita candidata dentro de la ventana estricta de 15 minutos;
//   - ninguna otra cita del contacto dentro de la ventana amplia de 90 minutos;
//   - la cita candidata no tiene ya otra reunión importada.
// Cualquier otro caso con candidatos va a revisión humana. Sin candidatos no se toca el estado de
// ninguna cita (nunca se marca `no_show` por no encontrar una reunión).

export type Candidate = {
  id: string
  /** ISO. Hora de la cita en nuestra base. */
  appointmentDatetime: string
  /** fathom_meeting_id ya estampado en esta cita, si lo hay. */
  fathomMeetingId?: string | null
}

export type MeetingInput = {
  /** Identificador estable de la reunión en Fathom (share_url/url). */
  fathomMeetingId: string | null
  /** ISO. Inicio de la reunión según Fathom. */
  startedAt: string | null
  /** Email del invitado externo, ya normalizado a minúsculas. */
  email: string | null
}

export type MatchDecision =
  /** Emparejamiento con evidencia fuerte: se puede escribir y marcar asistencia. */
  | { kind: 'match'; appointmentId: string; via: 'fathom_id' | 'email_y_hora' }
  /** Ya importada en un sync anterior. No es un fallo ni trabajo pendiente. */
  | { kind: 'ya_importada'; appointmentId: string }
  /** Hay candidatos pero no evidencia fuerte: no se decide, va a revisión humana. */
  | { kind: 'ambigua'; candidateIds: string[]; reason: string }
  /** No hay a qué vincularla. Tampoco se inventa nada. */
  | { kind: 'sin_candidatos'; reason: string }

/**
 * Ventana amplia para recoger candidatos de un contacto alrededor de la reunión. No es la ventana
 * para emparejar automáticamente: solo sirve para saber si hay dudas que mandar a revisión.
 */
export const MATCH_WINDOW_MINUTES = 90

/**
 * Ventana estricta de evidencia fuerte. Una reunión que empieza más de 15 minutos antes o después
 * de la hora agendada no basta para marcar asistencia sin que una persona lo confirme.
 */
export const STRONG_MATCH_WINDOW_MINUTES = 15

const minutesApart = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60000

export function decideMatch(meeting: MeetingInput, candidates: Candidate[]): MatchDecision {
  // 1) Determinista: si esta reunión ya está estampada en una cita, es esa y no hay nada que hacer.
  //    Si aparece en varias (dato legado o escritura manual), no se elige una al azar: revisión.
  if (meeting.fathomMeetingId) {
    const already = candidates.filter((c) => c.fathomMeetingId === meeting.fathomMeetingId)
    if (already.length === 1) return { kind: 'ya_importada', appointmentId: already[0].id }
    if (already.length > 1) {
      return {
        kind: 'ambigua',
        candidateIds: already.map((c) => c.id),
        reason: 'El identificador de Fathom ya está estampado en varias citas. Revisión humana.',
      }
    }
  }

  // Sin identificador estable no se puede estampar de forma idempotente: no hay evidencia fuerte.
  if (!meeting.fathomMeetingId) {
    return { kind: 'sin_candidatos', reason: 'La reunión de Fathom no trae identificador estable.' }
  }
  if (!meeting.startedAt) {
    return { kind: 'sin_candidatos', reason: 'La reunión de Fathom no trae hora de inicio.' }
  }
  if (!meeting.email) {
    return { kind: 'sin_candidatos', reason: 'La reunión de Fathom no trae email del invitado externo.' }
  }
  const startedAtDate = new Date(meeting.startedAt)
  if (Number.isNaN(startedAtDate.getTime())) {
    return { kind: 'sin_candidatos', reason: 'La hora de inicio de la reunión no es válida.' }
  }
  if (candidates.length === 0) {
    return { kind: 'sin_candidatos', reason: 'No hay ninguna cita de ese contacto cerca de esa hora.' }
  }

  // 2) Candidatas dentro de la ventana amplia. La decisión de emparejar será estricta; esta lista
  //    solo separa "no hay nada" de "hay algo que una persona debe revisar".
  const inWindow = candidates
    .map((c) => ({ c, diff: minutesApart(c.appointmentDatetime, meeting.startedAt as string) }))
    .filter((x) => Number.isFinite(x.diff) && x.diff <= MATCH_WINDOW_MINUTES)
    .sort((a, b) => a.diff - b.diff)

  if (inWindow.length === 0) {
    return {
      kind: 'sin_candidatos',
      reason: `Hay citas de ese contacto, pero ninguna dentro de ${MATCH_WINDOW_MINUTES} minutos de la reunión.`,
    }
  }

  // 3) Cualquier conflicto o duda manda a revisión humana: nunca se elige "la más cercana" a ciegas.
  if (inWindow.length > 1) {
    return {
      kind: 'ambigua',
      candidateIds: inWindow.map((x) => x.c.id),
      reason:
        `Hay ${inWindow.length} citas de ese contacto dentro de ${MATCH_WINDOW_MINUTES} minutos ` +
        `(${inWindow[0].diff.toFixed(0)} y ${inWindow[1].diff.toFixed(0)} minutos). Elegir una sería adivinar: revisión humana.`,
    }
  }

  const unica = inWindow[0]
  // Si la única candidata ya tiene otra llamada importada, no se pisa: revisión humana.
  if (unica.c.fathomMeetingId && unica.c.fathomMeetingId !== meeting.fathomMeetingId) {
    return {
      kind: 'ambigua',
      candidateIds: [unica.c.id],
      reason: `La única cita cercana ya tiene otra reunión importada. No se pisa: revisión humana.`,
    }
  }

  // 4) Evidencia fuerte: única cita y dentro de la ventana estricta.
  if (unica.diff <= STRONG_MATCH_WINDOW_MINUTES) {
    return { kind: 'match', appointmentId: unica.c.id, via: 'email_y_hora' }
  }

  // 5) Única candidata pero fuera de la ventana fuerte: es dudosa, no se marca asistencia sola.
  return {
    kind: 'ambigua',
    candidateIds: [unica.c.id],
    reason:
      `Hay una única cita de ese contacto, pero está a ${unica.diff.toFixed(0)} minutos de la reunión ` +
      `(fuera de los ${STRONG_MATCH_WINDOW_MINUTES} minutos de evidencia fuerte). Revisión humana.`,
  }
}
