// COMISIONES POR PERSONA Y MES — una fila por (persona, mes de pago) en vez de una por venta/cobro.
//
// Antes la lista enseñaba cada comisión suelta: un setter con 9 ventas ocupaba 9 filas repartidas por
// meses, y su factura mensual (que es lo que se aprueba y se paga) vivía en otra tabla. Aquí se juntan:
//  · la fila es la persona de ese mes, con el TOTAL del mes y el estado;
//  · la FACTURA de ese mes (si la hay) va al lado;
//  · el desglose por venta queda dentro, desplegable.
//
// Lógica PURA (sin Supabase ni React) para poder congelarla con un test.
//
// Mes de la factura: se factura el mes en que se GENERA y se paga el siguiente (calculator.getLiquidationMonth),
// así que la factura de una fila con mes de pago `2026-12` es la de `2026-11` (`period_month` de la factura).
import { sumarMeses } from '@/lib/commissions/meses'

export type FilaComision = {
  id: string
  user_id: string
  participant_type: string
  commission_amount: number | string | null
  direction?: string | null
  status: string
  liquidation_month?: string | null
  created_at: string
  users?: { full_name?: string | null } | null
}

export type FacturaMes = { status: string; amount: number | null; invoice_url?: string | null }

export type EstadoGrupo = 'pending' | 'approved' | 'liquidated' | 'cancelled' | 'mixto'

export type GrupoPersonaMes<T extends FilaComision = FilaComision> = {
  key: string
  userId: string
  nombre: string
  /** Mes de pago (liquidación), YYYY-MM. '' si la fila no trae fecha legible. */
  mes: string
  /** Mes en que se generó (el que cubre la factura): el anterior al de pago. */
  mesGenerado: string
  tipos: string[]
  /** Suma con signo: las devoluciones (negativas) restan. */
  total: number
  lineas: T[]
  estado: EstadoGrupo
  /** Comisiones que se pueden APROBAR (pendientes). */
  aprobables: string[]
  /** Comisiones que se pueden LIQUIDAR (aprobadas). */
  liquidables: string[]
}

export const claveFactura = (userId: string, mesGenerado: string) => `${userId}|${mesGenerado.slice(0, 7)}`

const firmado = (f: FilaComision) => Number(f.commission_amount || 0) * (f.direction === 'negative' ? -1 : 1)

/** Mes de pago de una comisión: `liquidation_month`, o el de creación si falta. */
export function mesDePagoDeFila(f: Pick<FilaComision, 'liquidation_month' | 'created_at'>): string {
  const mes = String(f.liquidation_month || f.created_at || '').slice(0, 7)
  return /^\d{4}-\d{2}$/.test(mes) ? mes : ''
}

export function agruparPorPersonaYMes<T extends FilaComision>(filas: T[]): GrupoPersonaMes<T>[] {
  const grupos = new Map<string, GrupoPersonaMes<T>>()
  for (const f of filas) {
    const mes = mesDePagoDeFila(f)
    const key = `${f.user_id}|${mes}`
    let g = grupos.get(key)
    if (!g) {
      g = {
        key,
        userId: f.user_id,
        nombre: f.users?.full_name || 'Sin nombre',
        mes,
        mesGenerado: mes ? sumarMeses(mes, -1) : '',
        tipos: [],
        total: 0,
        lineas: [],
        estado: f.status as EstadoGrupo,
        aprobables: [],
        liquidables: [],
      }
      grupos.set(key, g)
    }
    g.lineas.push(f)
    g.total += firmado(f)
    if (!g.tipos.includes(f.participant_type)) g.tipos.push(f.participant_type)
    if (g.estado !== f.status) g.estado = 'mixto'
    if (f.status === 'pending') g.aprobables.push(f.id)
    if (f.status === 'approved') g.liquidables.push(f.id)
  }
  const out = [...grupos.values()]
  for (const g of out) {
    g.total = Math.round(g.total * 100) / 100
    // Desglose: lo más grande primero, estable ante empates.
    g.lineas.sort((a, b) => Math.abs(firmado(b)) - Math.abs(firmado(a)) || a.id.localeCompare(b.id))
  }
  // Mes más reciente primero; dentro del mes, quien más cobra primero.
  return out.sort(
    (a, b) => b.mes.localeCompare(a.mes) || Math.abs(b.total) - Math.abs(a.total) || a.nombre.localeCompare(b.nombre)
  )
}

/** Indexa las facturas por persona + mes generado. Si hay varias del mismo mes gana la última recibida. */
export function indexarFacturas(
  facturas: {
    user_id: string
    period_month: string
    status: string
    amount: number | null
    invoice_url?: string | null
    created_at?: string
  }[]
): Map<string, FacturaMes> {
  const ordenadas = [...facturas].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))
  const out = new Map<string, FacturaMes>()
  for (const f of ordenadas) {
    out.set(claveFactura(f.user_id, f.period_month), {
      status: f.status,
      amount: f.amount,
      invoice_url: f.invoice_url ?? null,
    })
  }
  return out
}
