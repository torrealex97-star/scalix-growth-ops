// ASISTENCIA Y CIERRE: LA ÚNICA CUENTA DE LA APP.
//
// Cualquier pantalla que enseñe una de estas tasas la pide aquí. Si la calcula por su cuenta, dos
// pantallas acaban dando cifras distintas del mismo equipo. `tests/metrics/cuadre-tasas.test.mjs` lo vigila.
//
// ASISTENCIA = asistidas / (asistidas + no presentadas). Canceladas, reprogramadas y sin marcar, fuera.
// CIERRE, en este orden: sobre asistidas, sobre agendas totales y sobre ofertas.

import { isAttended, isRescheduled, summarizeAttendance } from '@/lib/appointments/status'
import { calcularEstado, calcularVariacion, type EstadoSemaforo } from './modelo'
import { OBJETIVO_ASISTENCIA, type TipoNegocio } from './tipo-negocio'

export type CitaTasa = { status?: string | null; appointment_datetime?: string | null; offered?: boolean | null }
export type VentaTasa = { closer_id?: string | null; appointment_id?: string | null }

/** Con menos ofertas marcadas que esto, el cierre sobre ofertas mediría quién marca, no quién cierra. */
export const COBERTURA_MINIMA_OFERTA = 0.8

const tasa = (n: number, d: number): number | null => (d > 0 ? (n / d) * 100 : null)
const yaPaso = (c: CitaTasa, ahora: Date) =>
  !!c.appointment_datetime && Date.parse(c.appointment_datetime) <= ahora.getTime()

export type Asistencia = {
  valor: number | null
  asistidas: number
  noPresentadas: number
  resueltas: number
  /** Ya pasaron y nadie ha dicho si la persona apareció. */
  sinMarcar: number
}

export function medirAsistencia(citas: readonly CitaTasa[], ahora: Date = new Date()): Asistencia {
  const r = summarizeAttendance(citas)
  return {
    valor: r.showRate,
    asistidas: r.attended,
    noPresentadas: r.noShows,
    resueltas: r.resolved,
    sinMarcar: summarizeAttendance(citas.filter((c) => yaPaso(c, ahora))).unresolved,
  }
}

export type Cierre = {
  sobreAsistidas: number | null
  sobreAgendas: number | null
  sobreOfertas: number | null
  /** Por qué falta el cierre sobre ofertas. `null` cuando sí se puede medir. */
  motivoOfertas: string | null
  ventas: number
  /** Ventas que cuentan pero no están enlazadas a su cita. */
  ventasSinCita: number
  asistidas: number
  agendasTotales: number
  ofertas: number
}

/**
 * `ventas` son las ACTIVAS del periodo (sin canceladas ni reservas abiertas): quien llama ya las filtra
 * con `cuentaComoVenta`. Aquí solo cuentan las que tienen closer: sin closer no hay cierre que medir.
 */
export function medirCierre(
  citas: readonly CitaTasa[],
  ventas: readonly VentaTasa[],
  ahora: Date = new Date()
): Cierre {
  const deCloser = ventas.filter((v) => v.closer_id)
  const asistidas = citas.filter((c) => isAttended(c.status))
  // La reprogramada ya cuenta en su nueva fecha; la cancelada sí entra: se agendó y no acabó en venta.
  const agendasTotales = citas.filter((c) => !isRescheduled(c.status) && (yaPaso(c, ahora) || isAttended(c.status)))
  const marcadas = asistidas.filter((c) => c.offered === true || c.offered === false)
  const ofertas = asistidas.filter((c) => c.offered === true).length
  const n = deCloser.length

  let motivoOfertas: string | null = null
  if (asistidas.length === 0) motivoOfertas = 'No hay llamadas asistidas en el periodo.'
  else if (marcadas.length / asistidas.length < COBERTURA_MINIMA_OFERTA)
    motivoOfertas = `Solo ${marcadas.length} de ${asistidas.length} asistidas tienen marcado si hubo oferta. Hace falta el 80 %.`
  else if (ofertas === 0) motivoOfertas = 'No hay ofertas marcadas en el periodo.'

  return {
    sobreAsistidas: tasa(n, asistidas.length),
    sobreAgendas: tasa(n, agendasTotales.length),
    sobreOfertas: motivoOfertas ? null : tasa(n, ofertas),
    motivoOfertas,
    ventas: n,
    ventasSinCita: deCloser.filter((v) => !v.appointment_id).length,
    asistidas: asistidas.length,
    agendasTotales: agendasTotales.length,
    ofertas,
  }
}

/** Semáforo de asistencia. Sin dato o sin tipo de negocio, gris: nadie ha declarado un listón. */
export function estadoAsistencia(valor: number | null, tipo: TipoNegocio | null): EstadoSemaforo {
  return calcularEstado(
    {
      higherIsBetter: true,
      targetType: tipo ? 'minimo' : 'ninguno',
      target: tipo ? OBJETIVO_ASISTENCIA[tipo] : undefined,
    },
    valor
  )
}

export const COLOR_TASA: Record<EstadoSemaforo, string> = {
  verde: 'text-emerald-400',
  amarillo: 'text-amber-400',
  rojo: 'text-red-400',
  gris: 'text-foreground',
}

export type DireccionTasa = 'mayor_mejor' | 'menor_mejor'

export type ComparacionTasa = {
  /** Valor del periodo anterior, para poder decir contra qué se compara. */
  previo: number
  /** Variación porcentual; null si el periodo anterior era 0 (no se divide por 0). */
  delta: number | null
  deltaType?: 'up' | 'down' | 'neutral'
  deltaSentiment?: 'positive' | 'negative' | 'neutral'
}

/**
 * Compara una tasa con la del periodo anterior. Sin una de las dos cifras no hay comparación;
 * con anterior 0 se muestra el valor anterior pero no un porcentaje inventado.
 */
export function compararTasa(
  actual: number | null | undefined,
  previo: number | null | undefined,
  direccion: DireccionTasa = 'mayor_mejor'
): ComparacionTasa | null {
  if (actual === null || actual === undefined || previo === null || previo === undefined) return null
  if (!Number.isFinite(actual) || !Number.isFinite(previo)) return null
  const { percentageChange } = calcularVariacion(actual, previo)
  if (percentageChange === null || !Number.isFinite(percentageChange)) return { previo, delta: null }
  const delta = Math.round(percentageChange * 10) / 10
  const deltaType = delta > 0 ? 'up' : delta < 0 ? 'down' : 'neutral'
  const deltaSentiment =
    delta === 0
      ? 'neutral'
      : direccion === 'menor_mejor'
        ? delta < 0
          ? 'positive'
          : 'negative'
        : delta > 0
          ? 'positive'
          : 'negative'
  return { previo, delta, deltaType, deltaSentiment }
}

/**
 * Número de pagos del plan de una venta, leído del embed crudo de PostgREST o de la columna
 * ya normalizada. `null` = la venta no trae plan legible (no es 0 pagos).
 */
export function pagosDePlan(v: { payment_plan_payments?: number | null; payment_plans?: unknown }): number | null {
  if (typeof v.payment_plan_payments === 'number' && Number.isFinite(v.payment_plan_payments)) {
    return v.payment_plan_payments > 0 ? v.payment_plan_payments : null
  }
  const raw = Array.isArray(v.payment_plans) ? v.payment_plans[0] : v.payment_plans
  if (!raw || typeof raw !== 'object') return null
  const n = Number((raw as { number_of_payments?: unknown }).number_of_payments)
  return Number.isFinite(n) && n > 0 ? n : null
}
