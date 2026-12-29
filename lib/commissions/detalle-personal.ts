// DETALLE POR CLIENTE de las comisiones de UNA persona: lo generado y lo que falta por cobrar, en una sola lista.
//
// Puro. El mes es siempre el de PAGO y el tipo (nueva, recurrente, ajuste) sale de `mensual.ts`: cada mes de esta lista
// suma lo mismo que su fila en «Mes a mes».

import type { CommissionDashboardRow } from '@/lib/commissions/dashboard'
import type { FilaFutura } from '@/lib/commissions/future-response'
import { mesDePago, primerCobroPorVenta, tipoDeComision, type TipoComision } from '@/lib/commissions/mensual'

export type EstadoDetalle = 'por_aprobar' | 'por_pagar' | 'pagada' | 'futura' | 'impago' | 'descuento'

export const ESTADOS_DETALLE: Record<EstadoDetalle, string> = {
  por_aprobar: 'Por aprobar',
  por_pagar: 'Por pagar',
  pagada: 'Pagada',
  futura: 'Futura',
  impago: 'Impago',
  descuento: 'Descuento',
}

export type FilaDetalle = {
  id: string
  saleId: string | null
  cliente: string
  tipo: TipoComision
  estado: EstadoDetalle
  /** Cuándo pagó el cliente o, si aún no lo ha hecho, cuándo vence su cuota. */
  fecha: string | null
  /** Lo que paga el cliente y el porcentaje que le toca. */
  base: number
  percent: number
  /** Con signo: los descuentos restan. */
  importe: number
  /** YYYY-MM en que se le paga. `null` en un impago: no llega hasta que el cliente pague. */
  mes: string | null
  enRevision: boolean
}

const GENERADA: Record<string, EstadoDetalle> = { pending: 'por_aprobar', approved: 'por_pagar', liquidated: 'pagada' }

export function detallePersonal(
  filas: readonly CommissionDashboardRow[],
  futuras: readonly FilaFutura[]
): FilaDetalle[] {
  const primeros = primerCobroPorVenta([...filas])
  const generadas = filas.flatMap((f): FilaDetalle[] => {
    const estado = GENERADA[f.status]
    if (!estado) return []
    const negativa = f.direction === 'negative'
    return [
      {
        id: f.id,
        saleId: f.sale_id ?? null,
        cliente: f.sales?.contacts?.full_name || 'Sin contacto',
        tipo: tipoDeComision(f, primeros),
        estado: negativa ? 'descuento' : estado,
        fecha: f.collections?.collected_at ?? f.created_at ?? null,
        base: Number(f.base_amount || 0),
        percent: Number(f.percent || 0),
        importe: Number(f.commission_amount || 0) * (negativa ? -1 : 1),
        mes: String(f.liquidation_month || f.created_at || '').slice(0, 7) || null,
        enRevision: false,
      },
    ]
  })
  const previstas = futuras
    .filter((f) => !f.exento)
    .map((f): FilaDetalle => {
      const impago = f.estado === 'overdue'
      return {
        id: `${f.installmentId}-${f.participantType}`,
        saleId: f.saleId,
        cliente: f.contact || 'Sin contacto',
        tipo: f.tipo,
        estado: impago ? 'impago' : 'futura',
        fecha: f.dueDate || null,
        base: Number(f.base || 0),
        percent: Number(f.percent || 0),
        importe: Number(f.amount || 0),
        mes: impago ? null : mesDePago(f.dueDate) || null,
        enRevision: f.source === 'review',
      }
    })
  return [...generadas, ...previstas].sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))
}
