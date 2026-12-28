// INICIO DE LA SETTER: qué ha pasado con cada una de SUS agendas y qué ha ganado.
//
// Puro, para poder probarlo. No define ninguna métrica: asistencia, cierre y compra salen de las funciones canónicas
// (docs/METRICS.md §5 ter) y qué cuenta como venta, de `cuentaComoVenta` (docs/MONEY.md D8).

import { isAttended, isCancelled, isNoShow, isRescheduled } from '@/lib/appointments/status'
import { agendasUnicas, citasConCompra } from '@/lib/metrics/resultado-agendas'

export type CitaSetter = {
  id: string
  contact_id: string | null
  status: string
  appointment_datetime: string | null
  result?: string | null
  notes?: string | null
  closer_id?: string | null
  contacto: string | null
}
export type VentaSetter = {
  id: string
  contact_id: string | null
  appointment_id: string | null
  sale_date: string | null
  gross_amount: number
  /** Ya pasada por `cuentaComoVenta`. */
  cuenta: boolean
  cobros: { gross_amount: number; collected_at: string | null }[]
}
export type EstadoAgenda = 'cierre' | 'asistio' | 'no_show' | 'cancelada' | 'sin_marcar' | 'por_celebrar'
export type FilaAgenda = CitaSetter & { estado: EstadoAgenda; cobrado: number; vendido: number }

export const ESTADOS_AGENDA: Record<EstadoAgenda, string> = {
  cierre: 'Cierre',
  asistio: 'Asistió',
  no_show: 'No se presentó',
  cancelada: 'Cancelada',
  sin_marcar: 'Sin marcar',
  por_celebrar: 'Por celebrar',
}

/** Las agendas del periodo, una por persona y hora. La reprogramada cuenta en su nueva fecha, no aquí. */
export const agendasDelPeriodo = (citas: readonly CitaSetter[]) =>
  agendasUnicas(citas).filter((c) => !isRescheduled(c.status))

/** Cada agenda con lo que pasó en ella y lo que se ha cobrado de su venta hasta hoy. De la más reciente a la más antigua. */
export function filasDeAgendas(
  citas: readonly CitaSetter[],
  ventas: readonly VentaSetter[],
  ahora: Date = new Date()
): FilaAgenda[] {
  const dinero = new Map<string, { cobrado: number; vendido: number }>()
  for (const v of ventas) {
    if (!v.cuenta) continue
    for (const id of citasConCompra(citas, [v])) {
      const d = dinero.get(id) ?? { cobrado: 0, vendido: 0 }
      d.vendido += v.gross_amount
      d.cobrado += v.cobros.reduce((s, c) => s + c.gross_amount, 0)
      dinero.set(id, d)
    }
  }
  const estado = (c: CitaSetter): EstadoAgenda => {
    if (dinero.has(c.id)) return 'cierre'
    if (isAttended(c.status)) return 'asistio'
    if (isNoShow(c.status)) return 'no_show'
    if (isCancelled(c.status)) return 'cancelada'
    return c.appointment_datetime && Date.parse(c.appointment_datetime) <= ahora.getTime()
      ? 'sin_marcar'
      : 'por_celebrar'
  }
  return citas
    .map((c) => ({ ...c, estado: estado(c), ...(dinero.get(c.id) ?? { cobrado: 0, vendido: 0 }) }))
    .sort((a, b) => (b.appointment_datetime ?? '').localeCompare(a.appointment_datetime ?? ''))
}

export type ComisionSetter = { commission_amount: number | string | null; direction: string | null; status: string }

/** Lo generado, repartido en pagado, por pagar y por aprobar. Las anuladas no cuentan y las negativas restan. */
export function comisionPorEstado(filas: readonly ComisionSetter[]) {
  const suma = (estado: string) =>
    filas
      .filter((f) => f.status === estado)
      .reduce((s, f) => s + Number(f.commission_amount || 0) * (f.direction === 'negative' ? -1 : 1), 0)
  const pagada = suma('liquidated')
  const porPagar = suma('approved')
  const porAprobar = suma('pending')
  return { pagada, porPagar, porAprobar, total: pagada + porPagar + porAprobar }
}
