// Revisión y pago de la factura de comisiones (CC-5). Sin dependencias de servidor: lo usan la
// ruta API (validación), el panel (etiquetas y botones) y los tests. La RPC de Postgres vuelve a
// validar la transición: aquí no se confía en el cliente.

export const ESTADOS_FACTURA = ['recibida', 'aprobada', 'rechazada', 'pagada'] as const
export type EstadoFacturaComision = (typeof ESTADOS_FACTURA)[number]
export type AccionRevisionFactura = 'aprobar' | 'rechazar' | 'pagar'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Id UUID válido (se usa para el id de la factura en la ruta de revisión). */
export function esUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** Acción de revisión aceptada por la API, o null si no es válida. */
export function accionRevisionValida(value: unknown): AccionRevisionFactura | null {
  if (value === 'aprobar' || value === 'rechazar' || value === 'pagar') return value
  return null
}

/** Motivo de revisión: obligatorio al rechazar; opcional en aprobar/pagar; máximo 2000 caracteres. */
export function notaRevisionValida(
  accion: AccionRevisionFactura,
  value: unknown
): { ok: true; nota: string | null } | { ok: false; error: string } {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    return { ok: false, error: 'El motivo no es válido' }
  }
  const nota = typeof value === 'string' ? value.trim() : ''
  if (nota.length > 2000) return { ok: false, error: 'El motivo no puede superar 2000 caracteres' }
  if (accion === 'rechazar' && nota.length === 0) return { ok: false, error: 'Indica el motivo del rechazo' }
  return { ok: true, nota: nota.length > 0 ? nota : null }
}

/**
 * Transición de estado permitida. Devuelve el estado nuevo, o null si la acción no aplica.
 * Repetir la acción sobre el estado ya alcanzado es idempotente en la RPC; aquí se indica null.
 */
export function estadoTrasAccion(actual: string, accion: AccionRevisionFactura): EstadoFacturaComision | null {
  if (accion === 'aprobar') return actual === 'recibida' ? 'aprobada' : null
  if (accion === 'rechazar') return actual === 'recibida' || actual === 'aprobada' ? 'rechazada' : null
  return actual === 'aprobada' ? 'pagada' : null
}

/** Etiqueta legible del estado de la factura (incluye estados antiguos o desconocidos sin romper). */
export function etiquetaEstadoFactura(status: string): string {
  if (status === 'recibida') return 'Recibida'
  if (status === 'aprobada') return 'Aprobada'
  if (status === 'rechazada') return 'Rechazada'
  if (status === 'pagada') return 'Pagada'
  return status || 'Desconocido'
}
