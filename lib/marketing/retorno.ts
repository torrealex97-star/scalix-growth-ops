import type { RevenueAttributionRow } from '@/lib/meta/revenue-attribution'
import type { Campaign } from '@/lib/types/database'

// Une cada campaña con lo que trajo (Atribución) en el mismo periodo. No define métricas: agendas, asistencias,
// ventas, cobrado y facturado llegan ya calculados de lib/meta/revenue-attribution. El retorno es cobrado / gasto y
// el retorno facturado, importe contratado / gasto (docs/METRICS.md §8).

export type ResultadoCampana = Pick<
  RevenueAttributionRow,
  | 'campaignId'
  | 'booked'
  | 'shows'
  | 'noShows'
  | 'sales'
  | 'bookedRevenue'
  | 'cashCollected'
  | 'peopleBooked'
  | 'peopleShows'
  | 'peopleSales'
>

export type FilaCampana = {
  campana: Campaign
  esMeta: boolean
  gasto: number
  leads: number
  /** `null`: no se puede saber (campaña que no es de Meta, o Atribución sin leer). No es un cero. */
  resultado: Omit<ResultadoCampana, 'campaignId'> | null
  porAsistida: number | null
  /** Lo cobrado / gasto. El objetivo de ROAS se compara con este. */
  retorno: number | null
  /** Lo facturado (importe contratado de las ventas) / gasto. */
  retornoFacturado: number | null
}

const SIN_RESULTADO = {
  booked: 0,
  shows: 0,
  noShows: 0,
  sales: 0,
  bookedRevenue: 0,
  cashCollected: 0,
  peopleBooked: 0,
  peopleShows: 0,
  peopleSales: 0,
}
const entre = (a: number, b: number) => (b > 0 ? a / b : null)

/**
 * `visibles`: las campañas del periodo, con sus métricas ya recortadas a él. `resto`: las demás del ámbito; entran
 * con gasto cero si trajeron agendas en el periodo, para que la suma de la tabla sea el total cobrado.
 */
export function filasCampanas(
  visibles: Campaign[],
  resto: Campaign[],
  resultados: ResultadoCampana[] | null
): FilaCampana[] {
  const porId = new Map((resultados ?? []).filter((r) => r.campaignId).map((r) => [r.campaignId as string, r]))
  const vistas = new Set(visibles.map((c) => c.id))
  const sinGasto = resto
    .filter((c) => !vistas.has(c.id) && porId.has(c.id))
    .map((c) => ({
      ...c,
      adspend: 0,
      impressions: 0,
      clicks: 0,
      meta_leads: 0,
      leads_generated: 0,
      reach: 0,
      link_clicks: 0,
      landing_views: 0,
      followers: 0,
    }))
  return [...visibles, ...sinGasto]
    .map((campana) => {
      const esMeta = campana.provider === 'meta'
      const gasto = Number(campana.adspend) || 0
      const r = esMeta && resultados ? (porId.get(campana.id) ?? SIN_RESULTADO) : null
      return {
        campana,
        esMeta,
        gasto,
        leads: Number(esMeta ? campana.meta_leads : campana.leads_generated) || 0,
        resultado: r && {
          booked: r.booked,
          shows: r.shows,
          noShows: r.noShows,
          sales: r.sales,
          bookedRevenue: r.bookedRevenue ?? 0,
          cashCollected: r.cashCollected,
          peopleBooked: r.peopleBooked ?? r.booked,
          peopleShows: r.peopleShows ?? r.shows,
          peopleSales: r.peopleSales ?? r.sales,
        },
        porAsistida: r && gasto > 0 ? entre(gasto, r.shows) : null,
        retorno: r && entre(r.cashCollected, gasto),
        retornoFacturado: r && entre(r.bookedRevenue ?? 0, gasto),
      }
    })
    .sort((a, b) => b.gasto - a.gasto || (b.resultado?.cashCollected ?? 0) - (a.resultado?.cashCollected ?? 0))
}

/** Solo Meta: es lo único cuyo gasto, llamadas y cobros se pueden poner en la misma cuenta. */
export function totalesMeta(filas: FilaCampana[]) {
  const t = { gasto: 0, leads: 0, agendas: 0, asistieron: 0, noShows: 0, ventas: 0, cobrado: 0, facturado: 0 }
  for (const f of filas) {
    if (!f.esMeta) continue
    t.gasto += f.gasto
    t.leads += f.leads
    t.agendas += f.resultado?.booked ?? 0
    t.asistieron += f.resultado?.shows ?? 0
    t.noShows += f.resultado?.noShows ?? 0
    t.ventas += f.resultado?.sales ?? 0
    t.cobrado += f.resultado?.cashCollected ?? 0
    t.facturado += f.resultado?.bookedRevenue ?? 0
  }
  return t
}

/** Verde desde 2 € por euro (o desde el objetivo de ROAS que hayan puesto), ámbar si al menos se recupera. */
export function tonoRetorno(retorno: number, objetivo: number | null = null): 'verde' | 'ambar' | 'rojo' {
  // Se compara lo que se lee en pantalla (un decimal): «2,0 €» no puede salir en ámbar.
  const visto = Math.round(retorno * 10) / 10
  if (visto >= (objetivo && objetivo > 0 ? objetivo : 2)) return 'verde'
  return visto >= 1 ? 'ambar' : 'rojo'
}

/**
 * Parte de cada etapa respecto a la anterior. Las etapas son actividad del periodo, no la misma gente seguida: si hay
 * más que en la anterior, vienen de antes y un porcentaje de más del 100 % no diría nada.
 */
export function pasoEtapa(n: number, anterior: number, de: string, pct: (v: number) => string): string {
  if (anterior <= 0) return n > 0 ? 'vienen de antes' : '—'
  return n > anterior ? 'algunas vienen de antes' : `${pct((n / anterior) * 100)} ${de}`
}

/** Lo cobrado de una persona, partido en su comisión y el resto. La comisión puede pasar de lo cobrado (cuotas de ventas anteriores). */
export function repartoCobrado(cobrado: number, comision: number) {
  const suya = Math.max(0, comision)
  return { sinComision: Math.max(0, cobrado - suya), comision: suya }
}
