// P8 — Reglas puras del outbox de accesos: cada fallo al avisar a la plataforma de formación
// (contrato firmado, conceder o revocar acceso) se reintenta con espera creciente y, si se agota,
// queda como fallido para que un responsable lo vea y lo arregle a mano.

export const EVENTOS_ACCESO_OUTBOX = ['contract.signed', 'course_access.grant', 'course_access.revoke'] as const
export type EventoAccesoOutbox = (typeof EVENTOS_ACCESO_OUTBOX)[number]

export type EstadoAccesoOutbox = 'pending' | 'sent' | 'failed'

/** Espera antes de cada reintento (minutos). Tras el último fallo la fila queda en `failed`. */
export const ESPERAS_REINTENTO_MINUTOS = [5, 30, 120, 480] as const
export const MAX_INTENTOS_ACCESO = ESPERAS_REINTENTO_MINUTOS.length + 1

export function esEventoAccesoOutbox(valor: unknown): valor is EventoAccesoOutbox {
  return typeof valor === 'string' && (EVENTOS_ACCESO_OUTBOX as readonly string[]).includes(valor)
}

export function etiquetaEventoAcceso(event: EventoAccesoOutbox): string {
  if (event === 'contract.signed') return 'Contrato firmado (accesos)'
  return event === 'course_access.grant' ? 'Conceder acceso' : 'Revocar acceso'
}

/**
 * Decide el estado tras un fallo. `attempts` es el número de intentos ya hechos (incluido el último).
 * Devuelve `failed` cuando ya no quedan reintentos.
 */
export function trasFalloAcceso(
  attempts: number,
  ahora: Date
): { status: 'pending' | 'failed'; nextRetryAt: Date | null } {
  const espera = ESPERAS_REINTENTO_MINUTOS[attempts - 1]
  if (espera === undefined) return { status: 'failed', nextRetryAt: null }
  return { status: 'pending', nextRetryAt: new Date(ahora.getTime() + espera * 60_000) }
}

/** Resumen corto para el aviso rojo de responsables. */
export function textoAvisoAccesos(total: number, fallidos: number): string {
  const pendientes = total - fallidos
  const partes: string[] = []
  if (fallidos > 0) partes.push(`${fallidos} ${fallidos === 1 ? 'acceso fallido' : 'accesos fallidos'}`)
  if (pendientes > 0) partes.push(`${pendientes} ${pendientes === 1 ? 'acceso en reintento' : 'accesos en reintento'}`)
  return `${partes.join(' y ')}: hay clientes sin confirmar en su plataforma de formación.`
}
