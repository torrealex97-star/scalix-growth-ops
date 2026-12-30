// COMPARACIÓN DE CADA ETAPA CON EL PERIODO ANTERIOR.
// La regla de siempre: sin base suficiente no hay porcentaje. Un «+0 %» o «−100 %» calculado sobre
// 4 clics es ruido y se lee como una caída real. Por eso hay tres estados explícitos y solo uno
// pinta variación.
import type { StageResult } from '@/lib/funnels/compute'
import { isUsable } from '@/lib/funnels/types'

/** Con menos valor que esto en el periodo anterior, la variación no se muestra. */
export const MUESTRA_MINIMA_COMPARACION = 30

export type ComparacionEtapa =
  | { estado: 'ok'; previo: number; deltaPct: number }
  | { estado: 'sin_datos'; previo: number | null }
  | { estado: 'muestra_corta'; previo: number }

/** Variación de cada etapa del periodo actual frente a la misma etapa del periodo anterior. */
export function compararEtapas(actual: StageResult[], previo: StageResult[]): Record<string, ComparacionEtapa> {
  const out: Record<string, ComparacionEtapa> = {}
  for (const a of actual) {
    const p = previo.find((x) => x.stage.id === a.stage.id)
    const av = isUsable(a.count) ? a.count.value : null
    const pv = p && isUsable(p.count) ? p.count.value : null
    if (av === null || pv === null) {
      out[a.stage.id] = { estado: 'sin_datos', previo: pv }
    } else if (pv < MUESTRA_MINIMA_COMPARACION) {
      out[a.stage.id] = { estado: 'muestra_corta', previo: pv }
    } else {
      out[a.stage.id] = { estado: 'ok', previo: pv, deltaPct: ((av - pv) / pv) * 100 }
    }
  }
  return out
}
