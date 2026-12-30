// QUÉ PASO DEL FUNNEL MIRAR PRIMERO. Solo se juzgan los pasos que tienen un mínimo definido en la metodología
// (skill marketing-and-copywriting §5: página cargada ≥ 80 % de los clics; cierre ≥ 25 % de las llamadas). La caída más
// grande casi siempre es impresión → clic y no dice nada: por eso se compara con su mínimo, no entre pasos.
import type { Cohorte } from '@/lib/funnels/cohorte'
import type { StageResult } from '@/lib/funnels/compute'
import { isUsable } from '@/lib/funnels/types'

export const MINIMO_CARGA_PAGINA = 80
export const MINIMO_CIERRE = 25
/** Con menos casos que estos, un porcentaje es ruido. */
const MUESTRA_CLICS = 100
const MUESTRA_LLAMADAS = 20

export type SenalPasoFlojo<P extends string = string> = {
  paso: P
  tasa: number
  minimo: number
  perdidos: number
}
export type PasoFlojo = SenalPasoFlojo<'visitas' | 'ventas'>

type Candidato<P extends string> = {
  paso: P
  parte: number
  base: number
  minimo: number
  /** Con menos base que esta, el porcentaje es ruido y el paso no se juzga. */
  muestraMinima: number
  /** El paso no se puede juzgar (dato ausente, fuente caída o cohorte aún inmadura). */
  bloqueado?: boolean
}

/** El candidato que está más lejos de su mínimo, entre los que tienen muestra suficiente. */
export function pasoMasFlojo<P extends string>(
  candidatos: Candidato<P>[]
): { flojo: SenalPasoFlojo<P> | null; juzgados: number } {
  const flojos: SenalPasoFlojo<P>[] = []
  let juzgados = 0
  for (const c of candidatos) {
    if (c.bloqueado || c.base < c.muestraMinima) continue
    juzgados += 1
    const tasa = (c.parte / c.base) * 100
    if (tasa < c.minimo) flojos.push({ paso: c.paso, tasa, minimo: c.minimo, perdidos: c.base - c.parte })
  }
  flojos.sort((a, b) => a.tasa / a.minimo - b.tasa / b.minimo)
  return { flojo: flojos[0] ?? null, juzgados }
}

export function pasoFlojo(
  stages: StageResult[],
  cohorte: Cohorte | null
): { flojo: PasoFlojo | null; juzgados: number } {
  const valor = (id: string) => {
    const s = stages.find((x) => x.stage.id === id)
    return s && isUsable(s.count) ? s.count.value : null
  }
  const clics = valor('clics')
  const visitas = valor('visitas')
  return pasoMasFlojo<'visitas' | 'ventas'>([
    {
      paso: 'visitas',
      parte: visitas ?? 0,
      base: clics ?? 0,
      minimo: MINIMO_CARGA_PAGINA,
      muestraMinima: MUESTRA_CLICS,
      bloqueado: clics === null || visitas === null,
    },
    // Con leads recientes las ventas aún están por llegar: juzgarlas ahora sería una falsa alarma.
    {
      paso: 'ventas',
      parte: cohorte?.conVenta ?? 0,
      base: cohorte?.conAsistencia ?? 0,
      minimo: MINIMO_CIERRE,
      muestraMinima: MUESTRA_LLAMADAS,
      bloqueado: !cohorte || cohorte.enMaduracion,
    },
  ])
}

/** Embudo de Ads: misma regla, con las cifras que ya calcula `computeAdFunnel`. */
export function pasoFlojoAds(f: { linkClicks: number; visitas: number; llamadas: number; cierres: number }): {
  flojo: SenalPasoFlojo<'visitas' | 'cierre'> | null
  juzgados: number
} {
  return pasoMasFlojo<'visitas' | 'cierre'>([
    {
      paso: 'visitas',
      parte: f.visitas,
      base: f.linkClicks,
      minimo: MINIMO_CARGA_PAGINA,
      muestraMinima: MUESTRA_CLICS,
    },
    { paso: 'cierre', parte: f.cierres, base: f.llamadas, minimo: MINIMO_CIERRE, muestraMinima: MUESTRA_LLAMADAS },
  ])
}

/** Embudo comercial (Agendadas → Asistencias → Cierres): el cierre frente a su mínimo. */
export function pasoFlojoComercial(e: { asistencias: number; ventas: number }): {
  flojo: SenalPasoFlojo<'cierre'> | null
  juzgados: number
} {
  return pasoMasFlojo<'cierre'>([
    { paso: 'cierre', parte: e.ventas, base: e.asistencias, minimo: MINIMO_CIERRE, muestraMinima: MUESTRA_LLAMADAS },
  ])
}

/** Etapas del tramo de tráfico (visitas y clics) que se pudieron leer, y las que no. */
export function tramoTrafico(stages: StageResult[]) {
  const trafico = stages.filter((s) => s.stage.counts === 'eventos')
  return {
    legibles: trafico.filter((s) => isUsable(s.count)),
    huecos: trafico.filter((s) => !isUsable(s.count)),
  }
}
