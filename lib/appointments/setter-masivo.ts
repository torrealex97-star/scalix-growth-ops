// Reasignación masiva de setter (Agendas). Lógica pura: la ruta y la pantalla comparten estas reglas.

// Tope por llamada: la escritura va por service role y afecta a la atribución de comisiones,
// así que se acota para que un error no toque media subcuenta.
export const MAX_REASIGNACION_MASIVA = 100

// Acepta `appointmentIds` (lote) o `appointmentId` (una sola). Devuelve ids únicos y no vacíos;
// null si el lote supera el tope (la ruta responde 400 en vez de truncar en silencio).
export function normalizarIdsReasignacion(body: {
  appointmentIds?: unknown
  appointmentId?: unknown
}): string[] | null {
  const crudos = Array.isArray(body.appointmentIds) ? body.appointmentIds : [body.appointmentId]
  const ids = Array.from(
    new Set(crudos.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()))
  )
  return ids.length > MAX_REASIGNACION_MASIVA ? null : ids
}
