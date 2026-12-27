// Próximo paso del cliente en su hub y eventos de avance (P7).
//
// Módulo puro: lo comparten la ruta del hub, el endpoint de progreso, la pantalla pública y los
// tests. Regla de honestidad: un hito solo se completa con una acción real o una marca guardada;
// si no hay recursos ni clases, el siguiente paso no inventa un enlace.

import type { ClaveHito, HitoGuardado } from './seguimiento'

export const EVENTOS_PROGRESO = ['recurso_abierto', 'clase_abierta'] as const
export type EventoProgreso = (typeof EVENTOS_PROGRESO)[number]

/** Hito automático que completa cada evento del hub. */
export const HITO_POR_EVENTO: Record<EventoProgreso, ClaveHito> = {
  recurso_abierto: 'primer_modulo',
  clase_abierta: 'clase_asistida',
}

export function esEventoProgreso(valor: unknown): valor is EventoProgreso {
  return typeof valor === 'string' && (EVENTOS_PROGRESO as readonly string[]).includes(valor)
}

export type HitoHub = {
  clave: ClaveHito
  etiqueta: string
  completado: boolean
  achievedAt: string | null
}

export type RecursoHubParaPaso = {
  id: string
  titulo: string
  url: string
}

export type ClaseHubParaPaso = {
  id: string
  titulo: string
  url: string | null
}

export type SiguientePaso =
  | {
      tipo: 'recurso'
      clave: 'primer_modulo'
      titulo: string
      url: string
      id: string
      evento: 'recurso_abierto'
    }
  | {
      tipo: 'clase'
      clave: 'clase_asistida'
      titulo: string
      url: string
      id: string
      evento: 'clase_abierta'
    }
  | {
      tipo: 'resultado'
      clave: 'primer_resultado'
      titulo: string
      url: null
      id: null
      evento: null
    }

/**
 * Siguiente paso recomendado: primer recurso, primera clase con enlace o el primer resultado.
 * El orden es el mismo de los hitos de éxito. Si ya está todo completado devuelve `null`.
 */
export function siguientePasoHub(
  hitos: readonly Pick<HitoHub, 'clave' | 'completado'>[],
  recursos: readonly RecursoHubParaPaso[],
  clases: readonly ClaseHubParaPaso[]
): SiguientePaso | null {
  const completados = new Set<string>()
  for (const h of hitos) if (h.completado) completados.add(h.clave)

  if (!completados.has('primer_modulo') && recursos.length > 0) {
    const r = recursos[0]
    return {
      tipo: 'recurso',
      clave: 'primer_modulo',
      titulo: r.titulo,
      url: r.url,
      id: r.id,
      evento: 'recurso_abierto',
    }
  }
  if (!completados.has('clase_asistida')) {
    const c = clases.find((x) => x.url)
    if (c && c.url) {
      return {
        tipo: 'clase',
        clave: 'clase_asistida',
        titulo: c.titulo,
        url: c.url,
        id: c.id,
        evento: 'clase_abierta',
      }
    }
  }
  if (!completados.has('primer_resultado')) {
    return {
      tipo: 'resultado',
      clave: 'primer_resultado',
      titulo: 'Tu primer resultado',
      url: null,
      id: null,
      evento: null,
    }
  }
  return null
}

/** Normaliza la lectura de hitos guardados para no exponer filas de base en la respuesta pública. */
export function hitosGuardadosDeFilas(filas: readonly { milestone: string; achieved_at: string }[]): HitoGuardado[] {
  return filas
    .filter((f) => typeof f.milestone === 'string' && f.milestone.trim() !== '' && typeof f.achieved_at === 'string')
    .map((f) => ({ milestone: f.milestone, achieved_at: f.achieved_at }))
}
