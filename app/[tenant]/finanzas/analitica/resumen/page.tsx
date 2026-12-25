'use client'

import { Skeleton } from '@/components/ui/skeleton'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useTenantId } from '@/lib/tenant-context'
import { leerTodas } from '@/lib/supabase/paginate'
import { createClient } from '@/lib/supabase/client'
import { anexarPrivados } from '@/lib/user-private'
import { mensajeDeCarga, primerError } from '@/lib/supabase/resultado'
import { TONO, sinDecimales } from '@/components/cobros/tabla'
import { FinanceEvolution } from '@/components/finanzas/FinanceCharts'
import { QueQueda } from '@/components/finanzas/QueQueda'
import { Plegado } from '@/components/marketing/graficas'
import { cuentaComoVenta, lastNMonths, prevMonth, monthLabel, pctDelta } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { canonicalCash, type StripePaymentRow } from '@/lib/canonical/cash'
import { computeMonthlyPnl } from '@/lib/finance/pnl'
import { clasificarCobrosPorMes, type FilaCobroParaClasificar } from '@/lib/finance/nuevo-vs-recurrente'

type SaleRow = {
  id: string
  gross_amount: number | string
  discount: number | string | null
  sale_date: string | null
  status: string
  /** Reserva: método del plan y cuándo se completó. Sin esto una reserva abierta parece venta (D8). */
  payment_plans?: unknown
  payment_plan_method?: string | null
  reservation_completed_at?: string | null
}
type CollectionRow = {
  id: string
  sale_id: string
  gross_amount: number | string
  commissionable_amount: number | string | null
  processing_fee: number | string | null
  vat: number | string | null
  collected_at: string | null
  status: string
  payment_reference: string | null
  expected_installment_id: string | null
}
type ExpenseRow = { amount: number | string; category: string; expense_date: string | null }
type RefundRow = { gross_refund_amount: number | string; refund_date: string | null }
type CommissionRow = {
  commission_amount: number | string
  direction: string
  collection_id: string | null
  liquidation_month: string | null
  status?: string | null
}
type UserRow = { id: string; base_salary?: number | string | null }

const num = (x: number | string | null | undefined) => Number(x ?? 0)
const ymOf = (d: string | null | undefined) => (d ? String(d).slice(0, 7) : '')

function nowYm() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const CATEGORY_LABELS: Record<string, string> = {
  cogs: 'COGS',
  sueldos: 'Sueldos',
  publicidad: 'Publicidad',
  herramientas: 'Herramientas',
  eventos: 'Eventos',
  otros: 'Otros',
}

/** Nombre a la izquierda, cifra a la derecha; el matiz, en gris al lado del nombre. */
function Dato({
  nombre,
  nota,
  punto,
  children,
}: {
  nombre: string
  nota?: string
  punto?: string
  children: ReactNode
}) {
  return (
    <div className="flex items-baseline gap-2">
      {punto && (
        <span className="h-2 w-2 shrink-0 self-center rounded-full" style={{ background: punto }} aria-hidden />
      )}
      <dt className="min-w-0">
        {nombre} {nota && <span className="text-xs text-muted-foreground">· {nota}</span>}
      </dt>
      <dd className="ml-auto whitespace-nowrap font-medium tabular-nums">{children}</dd>
    </div>
  )
}

export default function FinanzasPage() {
  const { tenant } = useParams<{ tenant: string }>()
  const tenantId = useTenantId()
  const [loading, setLoading] = useState(true)
  // Un fallo de lectura NO se pinta como 0 €: ver lib/supabase/resultado.ts.
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [ym, setYm] = useState(nowYm())
  const [sales, setSales] = useState<SaleRow[]>([])
  const [collections, setCollections] = useState<CollectionRow[]>([])
  const [stripePayments, setStripePayments] = useState<StripePaymentRow[]>([])
  const [expenses, setExpenses] = useState<ExpenseRow[]>([])
  const [refunds, setRefunds] = useState<RefundRow[]>([])
  const [commissions, setCommissions] = useState<CommissionRow[]>([])
  const [activeUsers, setActiveUsers] = useState<UserRow[]>([])

  const monthOptions = useMemo(() => lastNMonths(12, nowYm()).reverse(), [])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      const supabase = createClient()
      const [salesRes, collRes, expensesRes, refundsRes, commissionsRes, usersRes, stripeRes] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('sales')
            // reservation_completed_at + payment_plans(method): sin ellos una reserva abierta es
            // indistinguible de una venta y vuelve a contarse como facturación (MONEY D8, F03).
            .select('id, gross_amount, discount, sale_date, status, reservation_completed_at, payment_plans(method)')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('collections')
            .select(
              'id, sale_id, gross_amount, commissionable_amount, processing_fee, vat, collected_at, status, expected_installment_id, payment_reference'
            )
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase.from('expenses').select('amount, category, expense_date').eq('tenant_id', tenantId).order('id')
        ),
        leerTodas(() =>
          supabase.from('refunds').select('gross_refund_amount, refund_date').eq('tenant_id', tenantId).order('id')
        ),
        leerTodas(() =>
          supabase
            .from('commissions')
            .select('commission_amount, direction, collection_id, liquidation_month, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        supabase
          .from('users')
          .select('id, tenant_members!inner(tenant_id)')
          .eq('tenant_members.tenant_id', tenantId)
          .eq('is_active', true),
        leerTodas(() =>
          supabase
            .from('stripe_payments')
            .select(
              'payment_id, charge_id, amount, refunded_amount, refunded_at, currency, fx_rate_to_eur, status, paid_at, customer_email'
            )
            .eq('tenant_id', tenantId)
            .order('payment_id')
        ),
      ])
      if (!mounted) return
      const fallo = primerError(salesRes, collRes, expensesRes, refundsRes, commissionsRes, usersRes, stripeRes)
      setErrorCarga(fallo ? mensajeDeCarga('los datos de facturación', fallo) : null)
      // El embed de payment_plans llega anidado: se aplana aquí para que el predicado de venta
      // (cuentaComoVenta) pueda ver si la fila es una reserva todavía abierta.
      setSales(((salesRes.data || []) as SaleRow[]).map((v) => ({ ...v, payment_plan_method: metodoDePlan(v) })))
      setCollections(collRes.data || [])
      setStripePayments((stripeRes.data || []) as StripePaymentRow[])
      setExpenses(expensesRes.data || [])
      setRefunds(refundsRes.data || [])
      setCommissions(commissionsRes.data || [])
      // El sueldo vive en `user_private`: se anexa a las personas activas de ESTA subcuenta.
      setActiveUsers(await anexarPrivados(supabase, (usersRes.data || []) as unknown as UserRow[]))
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId])

  // --- Cálculo de resumen financiero para un mes concreto ---
  const summaryFor = useMemo(() => {
    return (targetYm: string) => {
      // Canónico (Fase 5): igual filtro que Dashboard/PNL — solo ventas activas cuentan como
      // "ventas del mes". Antes esta pantalla sumaba TODAS las ventas (incl. canceladas/
      // reembolsadas), dando una cifra distinta a la del Dashboard para el mismo periodo.
      const monthSales = sales.filter((s) => cuentaComoVenta(s) && ymOf(s.sale_date) === targetYm)
      const monthCollections = collections.filter((c) => c.status === 'collected' && ymOf(c.collected_at) === targetYm)
      const monthExpenses = expenses.filter((e) => ymOf(e.expense_date) === targetYm)
      const monthRefunds = refunds.filter((r) => ymOf(r.refund_date) === targetYm)

      // Correlación: la comisión se imputa al mes del COBRO que la generó (collected_at), no al de
      // liquidación. Antes se comparaba `liquidation_month === targetYm` (fecha 'YYYY-MM-01' vs
      // 'YYYY-MM') → nunca casaba y las comisiones no se contaban. Negativas → su mes de liquidación.
      const collMonth = new Map(collections.map((c) => [c.id, ymOf(c.collected_at)]))
      const commissionYm = (c: CommissionRow) =>
        c.direction === 'negative'
          ? ymOf(c.liquidation_month)
          : ((c.collection_id ? collMonth.get(c.collection_id) : undefined) ?? ymOf(c.liquidation_month))
      // Las canceladas (p. ej. sustituidas por un ajuste manual) no son coste.
      const monthCommissions = commissions.filter((c) => c.status !== 'cancelled' && commissionYm(c) === targetYm)

      const contractedSales = monthSales.reduce((a, s) => a + num(s.gross_amount), 0)
      const cashCollected = monthCollections.reduce((a, c) => a + num(c.gross_amount), 0)

      const totalRefunds = monthRefunds.reduce((a, r) => a + num(r.gross_refund_amount), 0)

      // Resultado neto/margen: único servicio compartido con el I&G de Dirección › Métricas
      // (lib/finance/pnl.ts) y con Gastos & Facturas › Export gestoría — no se recalcula aquí.
      const monthPnl = computeMonthlyPnl(targetYm, { sales, collections, refunds, expenses, commissions })
      const netResult = monthPnl.preTaxProfit
      const margin = monthPnl.preTaxMargin === null ? null : monthPnl.preTaxMargin * 100

      const categories = [
        { category: 'cogs', label: 'Costes directos', amount: monthPnl.cogs },
        { category: 'comisiones', label: 'Comisiones', amount: monthPnl.comisiones },
        { category: 'sueldos', label: 'Sueldos', amount: monthPnl.salarios },
        { category: 'publicidad', label: 'Publicidad', amount: monthPnl.adspend },
        { category: 'herramientas', label: 'Herramientas', amount: monthPnl.software },
        { category: 'pasarela', label: 'Pasarela', amount: monthPnl.platformFees },
        { category: 'otros', label: 'Otros', amount: monthPnl.otros },
      ].sort((a, b) => b.amount - a.amount)

      return {
        contractedSales,
        cashCollected,
        totalExpenses: monthPnl.cogs + monthPnl.totalOpex,
        totalRefunds,
        totalDiscounts: monthPnl.totalDiscounts,
        netResult,
        margin,
        categories,
      }
    }
  }, [sales, collections, expenses, refunds, commissions])

  const cur = useMemo(() => summaryFor(ym), [summaryFor, ym])
  // Mismo consolidado que Unit Economics; el libro interno sigue sustentando el P&L.
  const consolidatedCash = useMemo(
    () =>
      canonicalCash(
        stripePayments.filter((p) => ymOf(p.paid_at) === ym),
        collections
          .filter((c) => ymOf(c.collected_at) === ym)
          .map((c) => ({
            ...c,
            gross_amount: num(c.gross_amount),
          })),
        [],
        // Devoluciones que OCURRIERON este mes (MONEY D5), aunque su cobro sea de otro mes.
        stripePayments.filter((p) => !!p.refunded_at && ymOf(p.refunded_at) === ym)
      ),
    [stripePayments, collections, ym]
  )

  const prev = useMemo(() => summaryFor(prevMonth(ym)), [summaryFor, ym])

  // --- Salarios del equipo ---
  const salariesSummary = useMemo(() => {
    const committed = activeUsers.reduce((a, u) => a + num(u.base_salary), 0)
    const booked = cur.categories.find((c) => c.category === 'sueldos')?.amount || 0
    const diff = committed - booked
    const pctBooked = committed > 0 ? (booked / committed) * 100 : null
    return { committed, booked, diff, pctBooked }
  }, [activeUsers, cur.categories])

  // --- Métricas de pagos ("Company") para el mes seleccionado ---
  const paymentsSummary = useMemo(() => {
    const targetYm = ym
    const monthCollections = collections.filter((c) => c.status === 'collected' && ymOf(c.collected_at) === targetYm)
    const monthSales = sales.filter((s) => cuentaComoVenta(s) && ymOf(s.sale_date) === targetYm)
    const monthExpenses = expenses.filter((e) => ymOf(e.expense_date) === targetYm)
    const monthRefunds = refunds.filter((r) => ymOf(r.refund_date) === targetYm)

    // Total payments
    const totalPayments = monthCollections.length

    // Avg GR/payment
    const grossSum = monthCollections.reduce((a, c) => a + num(c.gross_amount), 0)
    const avgGrPerPayment = totalPayments > 0 ? grossSum / totalPayments : null

    // %Refund
    const totalRefundsAmount = monthRefunds.reduce((a, r) => a + num(r.gross_refund_amount), 0)
    const pctRefund = grossSum > 0 ? (totalRefundsAmount / grossSum) * 100 : null

    // %New GR vs %Followup GR
    // %New GR vs %Followup GR — AHORA vía la definición canónica compartida
    // (lib/finance/nuevo-vs-recurrente): primer cobro de la venta = nuevo; el resto =
    // recurrente (cuotas de ventas pasadas). Misma clasificación que el dashboard y los
    // gráficos, para que todos los paneles digan lo mismo.
    const reparto = clasificarCobrosPorMes(collections as FilaCobroParaClasificar[], targetYm)
    const newGr = reparto.nuevo.importe
    const followupGr = reparto.recurrente.importe
    const pctNewGr = grossSum > 0 ? (newGr / grossSum) * 100 : null
    const pctFollowupGr = grossSum > 0 ? (followupGr / grossSum) * 100 : null

    // %Avg Discount
    const salesWithDiscount = monthSales.filter((s) => num(s.discount) > 0)
    const discountPcts = monthSales
      .map((s) => {
        const discount = num(s.discount)
        const base = num(s.gross_amount) + discount
        return base > 0 ? (discount / base) * 100 : null
      })
      .filter((v): v is number => v !== null)
    const avgDiscountPct =
      discountPcts.length > 0 ? discountPcts.reduce((a, v) => a + v, 0) / discountPcts.length : null
    const totalDiscountAmount = monthSales.reduce((a, s) => a + num(s.discount), 0)

    // Taxes + %Tax
    const taxExpenses = monthExpenses.filter((e) => e.category === 'impuestos').reduce((a, e) => a + num(e.amount), 0)
    const vatCollected = monthCollections.reduce((a, c) => a + num(c.vat), 0)
    const taxesTotal = taxExpenses + vatCollected
    const netRevenueForTax = grossSum - totalRefundsAmount - totalDiscountAmount
    const pctTax = netRevenueForTax > 0 ? (taxesTotal / netRevenueForTax) * 100 : null

    // Processing fees
    const processingFees = monthCollections.reduce((a, c) => a + num(c.processing_fee), 0)

    return {
      totalPayments,
      avgGrPerPayment,
      pctRefund,
      newGr,
      followupGr,
      pctNewGr,
      pctFollowupGr,
      avgDiscountPct,
      totalDiscountAmount,
      salesWithDiscountCount: salesWithDiscount.length,
      taxesTotal,
      pctTax,
      processingFees,
    }
  }, [collections, sales, expenses, refunds, ym])

  const months6 = useMemo(() => lastNMonths(6, ym), [ym])
  const series = useMemo(
    () =>
      months6.map((m) => {
        const s = summaryFor(m)
        return {
          ym: m,
          label: monthLabel(m),
          cash: s.cashCollected,
          expenses: s.totalExpenses,
          net: s.netResult,
          // Facturación contratada superpuesta a los cobros: la brecha vendido-vs-cobrado
          // del mes se lee en la propia gráfica (data-viz-pro, misma unidad y eje).
          facturacion: s.contractedSales,
        }
      }),
    [months6, summaryFor]
  )
  const variacion = (c: number, p: number) => {
    const d = pctDelta(c, p)
    return d === null || Math.round(d) === 0
      ? undefined
      : `${d > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(d)))} % que el mes anterior`
  }
  const cobrosMes = paymentsSummary.newGr + paymentsSummary.followupGr
  const descuadre = consolidatedCash.gross - cur.cashCollected
  const fmt = (n: number) => formatCurrency(n)
  const pct = (v: number | null) => (v === null || !isFinite(v) ? '—' : formatPercent(v, 1))
  const fmtOrDash = (n: number | null) => (n === null || !isFinite(n) ? '—' : fmt(n))

  return (
    <div className="dashboard-surface space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Resumen financiero</h1>
          <p className="text-muted-foreground text-sm mt-1">Cuánto entra, en qué se va y qué queda cada mes</p>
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

      {errorCarga ? (
        <div className="dashboard-card border-destructive/40 p-6">
          <p className="text-foreground text-sm font-medium">No se pudo cargar el resumen</p>
          <p className="text-muted-foreground mt-1 text-sm">{errorCarga}</p>
          <button
            onClick={() => window.location.reload()}
            className="text-brand-400 mt-3 text-sm hover:underline"
            type="button"
          >
            Reintentar
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="dashboard-card p-6 space-y-2">
                <Skeleton className="h-4 w-24 bg-muted rounded" />
                <Skeleton className="h-8 w-32 bg-muted rounded" />
              </div>
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <QueQueda
                mes={monthLabel(ym)}
                entra={cur.cashCollected}
                restas={[
                  { label: 'Devoluciones', amount: cur.totalRefunds },
                  { label: 'Descuentos', amount: cur.totalDiscounts },
                  ...cur.categories,
                ]}
                queda={cur.netResult}
                margen={cur.margin}
                pie={
                  <>
                    Cuenta con los cobros apuntados en la app.{' '}
                    <Link href={`/${tenant}/finanzas/analitica/pnl`} className="text-brand-400 hover:underline">
                      Ver la cuenta línea a línea
                    </Link>
                  </>
                }
              />
            </div>
            <section className="dashboard-card min-w-0 p-5 lg:col-span-2" aria-label="Dinero que ha entrado">
              <h2 className="text-sm font-semibold">Dinero que ha entrado</h2>
              <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
                {sinDecimales(consolidatedCash.net)}
              </p>
              <p className="text-xs text-muted-foreground">Stripe y otros medios, ya sin las devoluciones</p>
              {cobrosMes > 0 && (
                <>
                  <div className="mt-5 flex h-2.5 gap-1 overflow-hidden rounded-full" aria-hidden>
                    <span style={{ width: `${(paymentsSummary.newGr / cobrosMes) * 100}%`, background: TONO.marca }} />
                    <span className="flex-1" style={{ background: TONO.tenue }} />
                  </div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <Dato punto={TONO.marca} nombre="Ventas nuevas" nota={pct(paymentsSummary.pctNewGr)}>
                      {fmt(paymentsSummary.newGr)}
                    </Dato>
                    <Dato
                      punto={TONO.tenue}
                      nombre="Cuotas de ventas anteriores"
                      nota={pct(paymentsSummary.pctFollowupGr)}
                    >
                      {fmt(paymentsSummary.followupGr)}
                    </Dato>
                  </dl>
                </>
              )}
              <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                <Dato nombre="Vendido este mes" nota={variacion(cur.contractedSales, prev.contractedSales)}>
                  {fmt(cur.contractedSales)}
                </Dato>
                <Dato nombre="Gastado este mes" nota={variacion(cur.totalExpenses, prev.totalExpenses)}>
                  {fmt(cur.totalExpenses)}
                </Dato>
              </dl>
              {Math.abs(descuadre) >= 1 && (
                <p className="mt-4 rounded-lg border border-border px-3 py-2.5 text-xs text-muted-foreground">
                  <span
                    className="mr-2 inline-block h-2 w-2 rounded-full"
                    style={{ background: TONO.ambar }}
                    aria-hidden
                  />
                  {descuadre > 0
                    ? `Han entrado ${fmt(descuadre)} que no están apuntados en la app: «Qué queda» no los cuenta.`
                    : `Hay ${fmt(-descuadre)} apuntados en la app que no aparecen en el consolidado.`}{' '}
                  <Link href={`/${tenant}/finanzas/cobros/conciliacion`} className="text-brand-400 hover:underline">
                    Conciliar
                  </Link>
                </p>
              )}
            </section>
          </div>

          <FinanceEvolution data={series} />

          <div className="space-y-3">
            <Plegado
              titulo="Detalle de los cobros"
              resumen={`${formatNumber(paymentsSummary.totalPayments)} cobros · ${fmtOrDash(paymentsSummary.avgGrPerPayment)} de media`}
            >
              <dl className="grid gap-x-10 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2">
                <Dato nombre="Número de cobros">{formatNumber(paymentsSummary.totalPayments)}</Dato>
                <Dato nombre="Importe medio por cobro">{fmtOrDash(paymentsSummary.avgGrPerPayment)}</Dato>
                <Dato nombre="Devuelto" nota="del total cobrado">
                  {pct(paymentsSummary.pctRefund)}
                </Dato>
                <Dato nombre="Descuento medio" nota={`${fmt(paymentsSummary.totalDiscountAmount)} en total`}>
                  {pct(paymentsSummary.avgDiscountPct)}
                </Dato>
                <Dato nombre="Comisión de Stripe y pasarelas">{fmt(paymentsSummary.processingFees)}</Dato>
                <Dato nombre="IVA e impuestos" nota={pct(paymentsSummary.pctTax)}>
                  {fmt(paymentsSummary.taxesTotal)}
                </Dato>
                <Dato nombre="Entrado antes de devoluciones" nota="Stripe y otros medios">
                  {fmt(consolidatedCash.gross)}
                </Dato>
                <Dato nombre="Pagos que están en Stripe y en la app">
                  {formatNumber(consolidatedCash.duplicatedPayments)}
                </Dato>
                <Dato nombre="De ellos, con importe distinto">
                  {formatNumber(consolidatedCash.amountConflicts.length)}
                </Dato>
              </dl>
            </Plegado>
            <Plegado
              titulo="Sueldos del equipo"
              resumen={
                salariesSummary.committed > 0 && salariesSummary.diff > 0.01
                  ? `faltan ${fmt(salariesSummary.diff)} por apuntar`
                  : fmt(salariesSummary.booked)
              }
            >
              <dl className="grid gap-x-10 gap-y-3 px-4 py-4 text-sm sm:grid-cols-2">
                <Dato nombre="Sueldos al mes" nota="personas activas">
                  {fmt(salariesSummary.committed)}
                </Dato>
                <Dato nombre="Apuntado como gasto este mes" nota={pct(salariesSummary.pctBooked)}>
                  {fmt(salariesSummary.booked)}
                </Dato>
              </dl>
            </Plegado>
          </div>
        </>
      )}
    </div>
  )
}
