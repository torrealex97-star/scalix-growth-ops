/**
 * Añade el motivo de descualificación a las notas de la agenda SIN borrar lo que el closer ya escribió.
 * Antes el motivo sustituía las notas enteras: el closer las guardaba y, al mover la oportunidad a
 * «descualificado», desaparecían.
 */
export function anexarMotivoDescualificacion(notasActuales: string | null | undefined, motivo: string): string {
  const m = motivo.trim()
  return anexarNota(notasActuales, m && `Descualificado: ${m}`)
}

/** Añade un texto al final de las notas; si ya está, no lo repite. */
export function anexarNota(notasActuales: string | null | undefined, texto: string): string {
  const t = texto.trim()
  const previas = (notasActuales ?? '').trim()
  // Se compara la nota entera, no un trozo: «no» no está repetida porque antes ponga «no asistió».
  if (!t || `\n\n${previas}\n\n`.includes(`\n\n${t}\n\n`)) return previas
  return previas ? `${previas}\n\n${t}` : t
}
