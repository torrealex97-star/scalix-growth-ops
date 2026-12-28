// EVOLUCIÓN DE CUALQUIER MÉTRICA DE VENTAS. Cada punto se mide con la misma función que la cifra del periodo
// (`buildPeriodFunnel`, `medirKpisVenta`): aquí solo se reparten las filas por fechas, no se define ninguna fórmula.

import { leadDate } from '@/lib/analytics'
import { addDaysYmd } from '@/lib/dates/business'
import { toDateInputValue } from '@/lib/filters/period'
import { medirKpisVenta, type CitaKpi, type CobroKpi, type ContactoKpi, type VentaKpi } from './kpis-venta'
import { buildPeriodFunnel } from './period-funnel'

export type FormatoSerie = 'numero' | 'dinero' | 'tasa' | 'minutos'

export const METRICAS_EVOLUCION = {
  agendas: { nombre: 'Agendas', formato: 'numero' },
  asistencias: { nombre: 'Asistencias', formato: 'numero' },
  ventas: { nombre: 'Cierres', formato: 'numero' },
  facturacion: { nombre: 'Facturación', formato: 'dinero' },
  cash: { nombre: 'Cash Collected', formato: 'dinero' },
  asistencia: { nombre: 'Asistencia', formato: 'tasa' },
  noShow: { nombre: 'No-show', formato: 'tasa' },
  cancelacion: { nombre: 'Cancelación', formato: 'tasa' },
  ofertas: { nombre: 'Ofertas presentadas', formato: 'tasa' },
  cierreAsistidas: { nombre: 'Cierre sobre asistidas', formato: 'tasa' },
  cierreAgendas: { nombre: 'Cierre sobre agendas', formato: 'tasa' },
  cierreOfertas: { nombre: 'Cierre sobre ofertas', formato: 'tasa' },
  contacto: { nombre: 'Tasa de contacto', formato: 'tasa' },
  agenda: { nombre: 'Tasa de agenda', formato: 'tasa' },
  primerContacto: { nombre: 'Primer contacto', formato: 'minutos' },
  ticket: { nombre: 'Ticket medio', formato: 'dinero' },
  pagoUnico: { nombre: 'Pago único', formato: 'tasa' },
  cashRatio: { nombre: 'Cash Collected sobre facturado', formato: 'tasa' },
} as const satisfies Record<string, { nombre: string; formato: FormatoSerie }>

export type MetricaEvolucion = keyof typeof METRICAS_EVOLUCION
/** Se suman día a día; las demás son proporciones o medias. */
export const VOLUMENES = ['agendas', 'asistencias', 'ventas', 'facturacion', 'cash'] as const
export const TASAS_EVOLUCION = (Object.keys(METRICAS_EVOLUCION) as MetricaEvolucion[]).filter(
  (m) => !(VOLUMENES as readonly string[]).includes(m)
)

export type FilasVentas = {
  citas: readonly (CitaKpi & {
    id: string
    contact_id: string | null
    status: string
    appointment_datetime: string
    result?: string | null
  })[]
  ventas: readonly (VentaKpi & { id: string; contact_id: string | null; sale_date: string })[]
  cobros: readonly (CobroKpi & { collected_at: string })[]
  contactos: readonly ContactoKpi[]
}

const SIN_RANGO = { from: null, to: null }

/** Todas las métricas de un conjunto de filas ya filtrado. `null`: no se puede medir. */
export function medirTodo(f: FilasVentas, ahora = new Date()): Record<MetricaEvolucion, number | null> {
  const e = buildPeriodFunnel([], [...f.citas], [...f.ventas] as never, false, SIN_RANGO, ahora)
  const k = medirKpisVenta(f)
  return {
    agendas: e.agendas,
    asistencias: e.asistencias,
    ventas: e.cierres,
    facturacion: e.facturacion,
    cash: f.cobros.reduce((n, c) => n + Number(c.gross_amount ?? 0), 0),
    asistencia: e.asistencia.valor,
    noShow: e.resultado.pctNoShow,
    cancelacion: e.resultado.pctCancelacion,
    ofertas: k.offers_made_pct.valor,
    cierreAsistidas: e.cierre.sobreAsistidas,
    cierreAgendas: e.cierre.sobreAgendas,
    cierreOfertas: e.cierre.sobreOfertas,
    contacto: k.contact_rate.valor,
    agenda: k.booking_rate.valor,
    primerContacto: k.speed_to_lead.valor,
    ticket: k.aov.valor,
    pagoUnico: k.pif_rate.valor,
    cashRatio: k.cash_collection_ratio.valor,
  }
}

export type Agrupacion = 'día' | 'semana' | 'mes'

/** La decide el periodo, no otro filtro. Una tasa con dos citas al día es ruido: nunca baja de semana. */
export function agrupacionDe(dias: number, esTasa: boolean): Agrupacion {
  if (dias > 184) return 'mes'
  return dias > 62 || (esTasa && dias > 7) ? 'semana' : 'día'
}

const diaDe = (v: string) => (v.length > 10 ? toDateInputValue(new Date(v)) : v)
function clave(dia: string, agrupacion: Agrupacion): string {
  if (agrupacion === 'día') return dia
  if (agrupacion === 'mes') return `${dia.slice(0, 7)}-01`
  return addDaysYmd(dia, -((new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7)) // la semana empieza en lunes
}

export function serieEvolucion(
  f: FilasVentas,
  metrica: MetricaEvolucion,
  limites: { desde: string | null; hasta: string | null },
  ahora = new Date()
): { agrupacion: Agrupacion; puntos: { date: string; value: number | null }[] } {
  const esTasa = !(VOLUMENES as readonly string[]).includes(metrica)
  const hoy = toDateInputValue(ahora)
  const fechas = [
    ...f.citas.map((c) => diaDe(c.appointment_datetime)),
    ...f.ventas.map((v) => diaDe(v.sale_date)),
    ...f.cobros.map((c) => diaDe(c.collected_at)),
    ...f.contactos.map((c) => leadDate(c as never)).flatMap((d) => (d ? [diaDe(d)] : [])),
  ].sort()
  if (fechas.length === 0) return { agrupacion: 'día', puntos: [] }

  const desde = limites.desde ?? fechas[0]
  // Lo que aún no ha podido ocurrir no es un cero: solo las agendas llegan más allá de hoy.
  const ultima = fechas[fechas.length - 1]
  const tope = metrica === 'agendas' && ultima > hoy ? ultima : hoy
  const hasta = limites.hasta && limites.hasta < tope ? limites.hasta : tope
  const dias = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1
  const agrupacion = agrupacionDe(dias, esTasa)

  type Grupo = { [K in keyof FilasVentas]: FilasVentas[K][number][] }
  const grupos = new Map<string, Grupo>()
  // Un día sin agendas ni ventas es un cero de verdad: sin él, la curva une dos días sueltos e inventa los de en medio.
  for (let d = desde; d <= hasta; d = addDaysYmd(d, 1)) {
    const k = clave(d, agrupacion)
    if (!grupos.has(k)) grupos.set(k, { citas: [], ventas: [], cobros: [], contactos: [] })
  }
  const grupo = (v: string | null | undefined) => (v ? grupos.get(clave(diaDe(v), agrupacion)) : undefined)
  for (const c of f.citas) grupo(c.appointment_datetime)?.citas.push(c)
  for (const v of f.ventas) grupo(v.sale_date)?.ventas.push(v)
  for (const c of f.cobros) grupo(c.collected_at)?.cobros.push(c)
  for (const c of f.contactos) grupo(leadDate(c as never))?.contactos.push(c)

  return { agrupacion, puntos: [...grupos].map(([date, g]) => ({ date, value: medirTodo(g, ahora)[metrica] })) }
}
