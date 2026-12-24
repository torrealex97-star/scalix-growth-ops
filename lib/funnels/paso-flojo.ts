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

export type PasoFlojo = { paso: 'visitas' | 'ventas'; tasa: number; minimo: number; perdidos: number }

export function pasoFlojo(
  stages: StageResult[],
  cohorte: Cohorte | null
): { flojo: PasoFlojo | null; /** Cuántos pasos se han podido juzgar. */ juzgados: number } {
  const candidatos: PasoFlojo[] = []
  let juzgados = 0
  const valor = (id: string) => {
    const s = stages.find((x) => x.stage.id === id)
    return s && isUsable(s.count) ? s.count.value : null
  }
  const juzgar = (paso: PasoFlojo['paso'], parte: number, base: number, minimo: number) => {
    juzgados += 1
    const tasa = (parte / base) * 100
    if (tasa < minimo) candidatos.push({ paso, tasa, minimo, perdidos: base - parte })
  }

  const clics = valor('clics')
  const visitas = valor('visitas')
  if (clics !== null && visitas !== null && clics >= MUESTRA_CLICS)
    juzgar('visitas', visitas, clics, MINIMO_CARGA_PAGINA)
  // Con leads recientes las ventas aún están por llegar: juzgarlas ahora sería una falsa alarma.
  if (cohorte && !cohorte.enMaduracion && cohorte.conAsistencia >= MUESTRA_LLAMADAS)
    juzgar('ventas', cohorte.conVenta, cohorte.conAsistencia, MINIMO_CIERRE)

  candidatos.sort((a, b) => a.tasa / a.minimo - b.tasa / b.minimo)
  return { flojo: candidatos[0] ?? null, juzgados }
}

/** Etapas del tramo de tráfico (visitas y clics) que se pudieron leer, y las que no. */
export function tramoTrafico(stages: StageResult[]) {
  const trafico = stages.filter((s) => s.stage.counts === 'eventos')
  return {
    legibles: trafico.filter((s) => isUsable(s.count)),
    huecos: trafico.filter((s) => !isUsable(s.count)),
  }
}
