'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { useTenantId } from '@/lib/tenant-context'
import { leerTodas } from '@/lib/supabase/paginate'
import { createClient } from '@/lib/supabase/client'
import { lastNMonths, monthLabel } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { cn, formatCurrency, formatPercent } from '@/lib/utils'
import { computeMonthlyPnl } from '@/lib/finance/pnl'

type SaleRow = {
  gross_amount: number | string
  discount: number | string | null
  status: string
  sale_date: string | null
  /** Reserva: método del plan y cuándo se completó. Sin esto una reserva abierta parece venta (D8). */
  payment_plans?: unknown
  payment_plan_method?: string | null
  reservation_completed_at?: string | null
}
type CollectionRow = {
  id: string
  gross_amount: number | string
  processing_fee: number | string | null
  collected_at: string | null
  status: string
}
type RefundRow = { gross_refund_amount: number | string; refund_date: string | null; status: string }
type ExpenseRow = { amount: number | string; category: string; expense_date: string | null; status: string }
type CommissionRow = {
  commission_amount: number | string
  direction: string
  collection_id: string | null
  liquidation_month: string | null
  status: string
}

function nowYm() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function Linea({
  nombre,
  nota,
  importe,
  base,
  hija,
  total,
  resultado,
}: {
  nombre: string
  nota?: string
  importe: number
  /** Ingresos netos: sin ellos (o a cero) no hay porcentaje que dar. */
  base?: number
  hija?: boolean
  total?: boolean
  resultado?: boolean
}) {
  const valor = importe || 0 // -0 se pintaría «-0,00 €»
  return (
    <tr
      className={cn(
        'border-b border-border/50 last:border-0',
        (total || resultado) && 'bg-foreground/[0.03] font-semibold'
      )}
    >
      <th scope="row" className={cn('px-5 py-2.5 text-left', !total && !resultado && 'font-normal', hija && 'pl-9')}>
        <span className={cn(hija && 'text-muted-foreground')}>{nombre}</span>
        {nota && <span className="ml-1.5 text-xs text-muted-foreground">· {nota}</span>}
      </th>
      <td
        className={cn(
          'px-3 py-2.5 text-right whitespace-nowrap tabular-nums',
          resultado && 'text-lg',
          resultado && valor < 0 && 'text-red-400',
          hija && valor === 0 && 'text-muted-foreground'
        )}
      >
        {formatCurrency(valor)}
      </td>
      <td className="px-5 py-2.5 text-right tabular-nums text-muted-foreground">
        {base && base > 0 ? formatPercent((Math.abs(valor) / base) * 100 * (valor < 0 && resultado ? -1 : 1), 1) : ''}
      </td>
    </tr>
  )
}

// NOTA CONTABLE — Devoluciones:
// - Gross Revenue = Σ collections del mes con status = 'collected' (facturación BRUTA, sin restar nada).
// - Refunds = Σ refunds.gross_refund_amount del mes (línea separada, informativa).
// - Net Revenue = Gross Revenue − Refunds − Discounts (las devoluciones se restan UNA sola vez aquí).
// - Pre-Tax Profit = Net Revenue − COGS − Total OpEx (ya parte de un revenue neto de devoluciones,
//   por lo que Refunds NO vuelve a restarse en OpEx ni en ningún otro punto de este cálculo).
export default function PnlPage() {
  const tenantId = useTenantId()
  const [loading, setLoading] = useState(true)
  const [ym, setYm] = useState(nowYm())
  const [sales, setSales] = useState<SaleRow[]>([])
  const [collections, setCollections] = useState<CollectionRow[]>([])
  const [refunds, setRefunds] = useState<RefundRow[]>([])
  const [expenses, setExpenses] = useState<ExpenseRow[]>([])
  const [commissions, setCommissions] = useState<CommissionRow[]>([])
  const [fuentesEnError, setFuentesEnError] = useState<string[]>([])

  const monthOptions = useMemo(() => lastNMonths(12, nowYm()).reverse(), [])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      const supabase = createClient()
      const [salesRes, collRes, refundsRes, expensesRes, commissionsRes] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('sales')
            // reservation_completed_at + payment_plans(method): sin ellos una reserva abierta es
            // indistinguible de una venta y vuelve a contarse como facturación (MONEY D8, F03).
            .select('gross_amount, discount, status, sale_date, reservation_completed_at, payment_plans(method)')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('collections')
            .select('id, gross_amount, processing_fee, collected_at, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('refunds')
            .select('gross_refund_amount, refund_date, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('expenses')
            .select('amount, category, expense_date, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('commissions')
            .select('commission_amount, direction, collection_id, liquidation_month, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
      ])
      if (!mounted) return
      // Un fallo aislado de lectura NO se convierte en "esa fuente está a cero": el P&L pintaría
      // ingresos/costes parciales como si fueran el mes completo. Se declara la fuente ilegible
      // y la UI avisa en vez de mostrar cifras falsas (patrón `primerError` del resumen).
      const fuentesFallidas = [
        salesRes.error && 'ventas',
        collRes.error && 'cobros',
        refundsRes.error && 'devoluciones',
        expensesRes.error && 'gastos',
        commissionsRes.error && 'comisiones',
      ].filter(Boolean) as string[]
      if (fuentesFallidas.length) {
        setFuentesEnError(fuentesFallidas)
        setSales([])
        setCollections([])
        setRefunds([])
        setExpenses([])
        setCommissions([])
        setLoading(false)
        return
      }
      setFuentesEnError([])
      // El embed de payment_plans llega anidado: se aplana aquí para que el predicado de venta
      // (cuentaComoVenta) pueda ver si la fila es una reserva todavía abierta.
      setSales(((salesRes.data || []) as SaleRow[]).map((v) => ({ ...v, payment_plan_method: metodoDePlan(v) })))
      setCollections(collRes.data || [])
      setRefunds(refundsRes.data || [])
      setExpenses(expensesRes.data || [])
      setCommissions(commissionsRes.data || [])
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId])

  // Resultado neto/margen: único servicio compartido con Finanzas › Analítica financiera y
  // Gastos & Facturas › Export gestoría (lib/finance/pnl.ts) — no se recalcula aquí.
  const pnl = useMemo(
    () => computeMonthlyPnl(ym, { sales, collections, refunds, expenses, commissions }),
    [sales, collections, refunds, expenses, commissions, ym]
  )

  const pct = (v: number | null) => (v === null || !isFinite(v) ? '—' : formatPercent(v * 100, 1))

  return (
    <div className="dashboard-surface space-y-5 max-w-4xl">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            I&amp;G — Ingresos y Gastos
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            La cuenta del mes, línea a línea, con los cobros apuntados en la app
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Mes</span>
          <select
            value={ym}
            onChange={(e) => setYm(e.target.value)}
            className="bg-card border border-border rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-brand-500"
          >
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {fuentesEnError.length > 0 && (
        <div className="dashboard-card p-4 border border-red-500/40 bg-red-500/5" role="alert">
          <p className="text-sm text-red-400">
            No se pudieron leer: {fuentesEnError.join(', ')}. Las cifras del P&amp;L NO se muestran porque estarían
            incompletas. Corrige la fuente fallida y recarga la página.
          </p>
        </div>
      )}

      {loading ? (
        <div className="dashboard-card p-6 space-y-3">
          {Array.from({ length: 14 }).map((_, i) => (
            <Skeleton key={i} className="h-5 bg-muted rounded" style={{ width: `${60 + (i % 5) * 8}%` }} />
          ))}
        </div>
      ) : fuentesEnError.length > 0 ? null : (
        <div className="dashboard-card overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Ingresos y gastos de {monthLabel(ym)}</caption>
            <thead>
              <tr className="border-b border-border text-2xs uppercase tracking-wider text-muted-foreground">
                <th scope="col" className="px-5 py-3 text-left font-medium">
                  Concepto
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Importe
                </th>
                <th
                  scope="col"
                  className="px-5 py-3 text-right font-medium"
                  title="Qué parte es de lo que entró, quitadas devoluciones y descuentos"
                >
                  % de lo que entra
                </th>
              </tr>
            </thead>
            <tbody>
              <Linea nombre="Vendido en el mes" nota="aún sin cobrar del todo" importe={pnl.contractedRevenue} />
              <Linea nombre="Cobrado" importe={pnl.grossRevenue} />
              <Linea nombre="Devoluciones" importe={-pnl.totalRefunds} hija />
              <Linea nombre="Descuentos" importe={-pnl.totalDiscounts} hija />
              <Linea nombre="Ingresos netos" importe={pnl.netRevenue} base={pnl.netRevenue} total />
              <Linea nombre="Costes directos (COGS)" importe={-pnl.cogs} base={pnl.netRevenue} hija />
              <Linea nombre="Margen bruto" importe={pnl.grossProfit} base={pnl.netRevenue} total />
              <Linea nombre="Comisiones del equipo" importe={-pnl.comisiones} base={pnl.netRevenue} hija />
              <Linea nombre="Sueldos" importe={-pnl.salarios} base={pnl.netRevenue} hija />
              <Linea nombre="Publicidad" importe={-pnl.adspend} base={pnl.netRevenue} hija />
              <Linea nombre="Herramientas" importe={-pnl.software} base={pnl.netRevenue} hija />
              <Linea nombre="Pasarelas de pago" importe={-pnl.platformFees} base={pnl.netRevenue} hija />
              <Linea nombre="Otros" nota="incluye eventos" importe={-pnl.otros} base={pnl.netRevenue} hija />
              <Linea nombre="Gastos operativos" importe={-pnl.totalOpex} base={pnl.netRevenue} total />
              <Linea nombre="Resultado antes de impuestos" importe={pnl.preTaxProfit} base={pnl.netRevenue} resultado />
            </tbody>
          </table>
          <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
            Cobrado frente a vendido: {pct(pnl.realizedCr)} (los cobros incluyen cuotas de ventas anteriores). Por cada
            euro gastado se ganan {pnl.roi === null ? '—' : formatCurrency(pnl.roi)}.
          </p>
        </div>
      )}
    </div>
  )
}
