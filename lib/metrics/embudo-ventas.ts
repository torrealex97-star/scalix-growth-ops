// LOS PASOS DEL EMBUDO COMERCIAL: agendadas → asistieron → con oferta → ventas.
//
// Regla única: el porcentaje de un paso es SIEMPRE su cifra entre la del paso de arriba, las dos a la vista. Si el
// lector divide lo que ve, le sale lo que pone. La asistencia (asistidas / citas con resultado) tiene otra base: va
// aparte, con su base escrita, y nunca entre «Agendadas» y «Asistieron» (docs/METRICS.md §5 quater).

import type { ResultadoAgendas } from './resultado-agendas'

export type PasoEmbudo = {
  clave: 'agendadas' | 'asistieron' | 'ofertas' | 'ventas'
  nombre: string
  valor: number
  /** Parte de la primera etapa, 0-100: el largo de la barra, a escala. */
  largo: number
  /** Conversión desde el paso indicado en `base`. `null` si no se puede medir. */
  pct: number | null
  /** De qué es el porcentaje: «de las agendadas». */
  base: string | null
  /** Por qué falta el porcentaje. */
  motivo: string | null
}

export function pasosEmbudo(e: {
  agendas: number
  asistencias: number
  ofertas: number
  ventas: number
  /** Motivo por el que las ofertas no están bien marcadas (`medirCierre().motivoOfertas`). */
  motivoOfertas: string | null
}): PasoEmbudo[] {
  const tope = Math.max(e.agendas, e.asistencias, e.ofertas, e.ventas)
  const paso = (
    clave: PasoEmbudo['clave'],
    nombre: string,
    valor: number,
    desde?: { valor: number; base: string; motivo?: string | null }
  ): PasoEmbudo => {
    const comun = { clave, nombre, valor, largo: tope > 0 ? (valor / tope) * 100 : 0 }
    if (!desde) return { ...comun, pct: null, base: null, motivo: null }
    if (desde.motivo) return { ...comun, pct: null, base: null, motivo: desde.motivo }
    if (desde.valor === 0) return { ...comun, pct: null, base: null, motivo: null }
    // Más arriba que abajo no es una conversión del 150 %: es que falta marcar o enlazar citas.
    if (valor > desde.valor)
      return { ...comun, pct: null, base: null, motivo: 'Hay más que en el paso anterior: faltan citas por marcar.' }
    return { ...comun, pct: (valor / desde.valor) * 100, base: desde.base, motivo: null }
  }

  // Con las ofertas a medio marcar, el cierre se mide desde quien asistió.
  const previoVentas = e.motivoOfertas
    ? { valor: e.asistencias, base: 'de las que asistieron' }
    : { valor: e.ofertas, base: 'de las ofertas' }

  return [
    paso('agendadas', 'Agendadas', e.agendas),
    paso('asistieron', 'Asistencias', e.asistencias, { valor: e.agendas, base: 'de las agendadas' }),
    paso('ofertas', 'Con oferta', e.ofertas, {
      valor: e.asistencias,
      base: 'de las que asistieron',
      motivo: e.asistencias > 0 ? e.motivoOfertas : null,
    }),
    paso('ventas', 'Cierres', e.ventas, previoVentas),
  ]
}

export type Fuga = 'canceladas' | 'noPresentadas' | 'sinMarcar'

/** Dónde se quedan más agendas antes de la llamada. `null` si no se queda ninguna. */
export function mayorFuga(r: ResultadoAgendas): { clave: Fuga; n: number; pct: number } | null {
  const [clave, n] = (
    [
      ['canceladas', r.canceladas],
      ['noPresentadas', r.noPresentadas],
      ['sinMarcar', r.sinMarcar],
    ] as [Fuga, number][]
  ).reduce((max, x) => (x[1] > max[1] ? x : max))
  return n > 0 && r.agendas > 0 ? { clave, n, pct: (n / r.agendas) * 100 } : null
}
