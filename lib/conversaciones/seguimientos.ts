// COLA DE SEGUIMIENTOS PROGRAMADOS (puro): cuándo se puede programar y cuándo no.
//
// Reglas duras:
//   · Solo después de un mensaje del lead: sin entrante no hay ventana y nunca se escribe en frío.
//   · La espera dura entre 1 y 23 h y el envío debe caer dentro de la ventana de 24 h del último entrante.
//   · Si el seguimiento se retrasa (pasada diaria, corte, reintento) y la ventana ya se cerró, no se envía.

export const MIN_SEGUIMIENTO_MIN = 60
export const MAX_SEGUIMIENTO_MIN = 23 * 60
export const VENTANA_SEGUIMIENTO_MS = 24 * 60 * 60 * 1000
export const MAX_SEGUIMIENTOS_PENDIENTES_TENANT = 200
export const MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT = 200
export const MAX_SEGUIMIENTOS_PENDIENTES_POR_CONVERSACION = 1
export const MAX_CLAIM_SEGUIMIENTO_MS = 5 * 60_000

export type MotivoSeguimiento = 'sin_entrante' | 'espera_invalida' | 'ventana_cerrada' | 'fuera_de_ventana'

export type ResultadoProgramar =
  { ok: true; dueAt: string; ventanaExpiraAt: string; baseInboundAt: string } | { ok: false; motivo: MotivoSeguimiento }

/**
 * Programa un seguimiento como `ahora + offsetMin`, siempre dentro de la ventana de 24 h del último entrante.
 * Si no hay entrante válido o la ventana ya está cerrada, devuelve el motivo para omitir la ejecución.
 */
export function programarSeguimiento(input: {
  baseInboundAt: string | null | undefined
  ahora: Date
  offsetMin: number
}): ResultadoProgramar {
  const baseMs = input.baseInboundAt ? Date.parse(input.baseInboundAt) : NaN
  if (!Number.isFinite(baseMs)) return { ok: false, motivo: 'sin_entrante' }
  if (
    !Number.isFinite(input.offsetMin) ||
    input.offsetMin < MIN_SEGUIMIENTO_MIN ||
    input.offsetMin > MAX_SEGUIMIENTO_MIN
  )
    return { ok: false, motivo: 'espera_invalida' }
  const ahoraMs = input.ahora.getTime()
  const expiraMs = baseMs + VENTANA_SEGUIMIENTO_MS
  if (ahoraMs >= expiraMs) return { ok: false, motivo: 'ventana_cerrada' }
  const dueMs = ahoraMs + input.offsetMin * 60_000
  if (dueMs >= expiraMs) return { ok: false, motivo: 'fuera_de_ventana' }
  return {
    ok: true,
    dueAt: new Date(dueMs).toISOString(),
    ventanaExpiraAt: new Date(expiraMs).toISOString(),
    baseInboundAt: new Date(baseMs).toISOString(),
  }
}

/** ¿Sigue abierta la ventana de 24 h del último entrante en el momento de enviar? */
export function dentroDeVentanaSeguimiento(baseInboundAt: string | null | undefined, ahora: Date): boolean {
  const baseMs = baseInboundAt ? Date.parse(baseInboundAt) : NaN
  return Number.isFinite(baseMs) && ahora.getTime() < baseMs + VENTANA_SEGUIMIENTO_MS
}
