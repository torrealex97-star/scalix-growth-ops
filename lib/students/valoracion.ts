// Lo que se apunta de un alumno en su contacto: implicación, NPS, promesa y primer resultado (TTFV).
import type { Resultado } from './seguimiento'

export type Valoracion = {
  engagement_score?: 'bajo' | 'medio' | 'alto' | null
  promise_fulfilled?: 'si' | 'no' | 'en_proceso' | null
  nps?: number | null
  ttfv_date?: string | null
}

const esFecha = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(v)
}

const REGLAS: Record<keyof Valoracion, { vale: (v: unknown) => boolean; error: string }> = {
  engagement_score: {
    vale: (v) => ['bajo', 'medio', 'alto'].includes(v as string),
    error: 'El engagement debe ser bajo, medio o alto',
  },
  promise_fulfilled: {
    vale: (v) => ['si', 'no', 'en_proceso'].includes(v as string),
    error: 'La promesa debe ser sí, no o en proceso',
  },
  nps: { vale: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10, error: 'El NPS va de 0 a 10' },
  ttfv_date: { vale: esFecha, error: 'La fecha del primer resultado no es válida' },
}

/** Solo pasan los campos conocidos y enviados; `null` borra el dato. */
export function validarValoracion(input: unknown): Resultado<Valoracion> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  const data: Record<string, unknown> = {}
  for (const campo of Object.keys(REGLAS) as (keyof Valoracion)[]) {
    if (!Object.prototype.hasOwnProperty.call(raw, campo)) continue
    if (raw[campo] !== null && !REGLAS[campo].vale(raw[campo])) return { ok: false, error: REGLAS[campo].error }
    data[campo] = raw[campo]
  }
  if (!Object.keys(data).length) return { ok: false, error: 'No hay nada que guardar' }
  return { ok: true, data: data as Valoracion }
}
