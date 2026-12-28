'use client'

import { KPICard } from '@/components/os/DashboardKPICard'
import { Skeleton } from '@/components/ui/skeleton'

import { fetchAllRows } from '@/lib/supabase/paginate'

import { ConnectedFunnel } from '@/components/os/ConnectedFunnel'
import { QualificationInsights } from '@/components/os/QualificationInsights'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { BarChart3 } from 'lucide-react'
import { cuentaComoVenta, leadDate } from '@/lib/analytics'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { TrendChart } from '@/components/os/TrendChart'
import {
  DEFAULT_PERIOD,
  getPeriodRange,
  getPreviousPeriodRange,
  inPeriod,
  toDateInputValue,
  type PeriodPreset,
} from '@/lib/filters/period'
import { medirKpisVenta, OBJETIVOS_SOP, variacionPorcentual, type KpisVenta } from '@/lib/metrics/kpis-venta'
import {
  eligeTarget,
  evaluaTarget,
  valorTarget,
  type DireccionObjetivo,
  type TargetComparable,
} from '@/lib/targets/vs-actual'
import { originLabel } from '@/lib/ads/funnel'
import { isAttended } from '@/lib/appointments/status'
import { CitasSinMarcar } from '@/components/metrics/CitasSinMarcar'
import { COLOR_TASA, compararTasa, estadoAsistencia, pagosDePlan, type DireccionTasa } from '@/lib/metrics/tasas-ventas'
import { OBJETIVO_ASISTENCIA } from '@/lib/metrics/tipo-negocio'
import { useTipoNegocio } from '@/lib/hooks/useTipoNegocio'
import { countryISOForPhone, regionForISO } from '@/lib/phone'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { canonicalizeAppointments } from '@/lib/canonical/dedup'
import { buildPeriodFunnel } from '@/lib/metrics/period-funnel'
import { useSesion, useTenantId, useTenant } from '@/lib/tenant-context'
import EmbudoColaboradora from '@/components/analitica/EmbudoColaboradora'
import { AnotacionesInspector } from '@/components/metrics/AnotacionesInspector'
import type { TrendAnnotation } from '@/components/os/TrendChart'
import type { Annotation } from '@/app/api/[tenant]/evergreen/anotaciones/route'

type MetricsAppointmentRow = {
  id: string
  status: string
  event_type: 'demo' | 'sales_call' | 'follow_up_call' | null
  offered: boolean | null
  result: string | null
  pipe_value: number | null
  appointment_datetime: string
  setter_id: string | null
  closer_id: string | null
  needs_followup: boolean | null
  utm_source: string | null
  utm_term: string | null
  contact_id: string | null
}

type MetricsSaleRow = {
  id: string
  gross_amount: number
  status: string
  sale_date: string
  closer_id: string | null
  setter_id: string | null
  appointment_id: string | null
  contact_id: string | null
  payment_plan_method?: string | null
  payment_plan_payments?: number | null
  reservation_completed_at: string | null
}

type MetricsContactRow = {
  id: string
  phone: string | null
  created_at: string | null
  first_seen_at: string | null
  first_contact_at: string | null
  lead_status: string | null
}

type MetricsCollectionRow = {
  sale_id: string
  status: string
  gross_amount: number
  commissionable_amount: number
  collected_at: string
}

type PersonRow = {
  id: string
  full_name: string
  roles?: { key?: string } | null
}

function num(x: number | string | null | undefined) {
  return Number(x ?? 0)
}

const tasa = (v: number | null) => (v === null ? '—' : formatPercent(v, 1))

function pct(curr: number, base: number): string {
  if (!base) return '—'
  return formatPercent((curr / base) * 100, 1)
}

/** Props de comparación para KPICard: solo pinta variación si hay periodo anterior con dato. */
function propsComparacion(actual: number | null, previo: number | null | undefined, direccion: DireccionTasa) {
  const c = compararTasa(actual, previo, direccion)
  if (!c) return {}
  return {
    delta: c.delta ?? undefined,
    deltaType: c.delta === null ? undefined : c.deltaType,
    deltaSentiment: c.delta === null ? undefined : c.deltaSentiment,
    compareLabel: `periodo anterior: ${tasa(c.previo)}`,
  }
}

type KpiVentaFormato = 'percent' | 'money' | 'min'

const KPI_VENTA_META: readonly {
  key: keyof KpisVenta
  title: string
  ayuda: string
  formato: KpiVentaFormato
  direccion: DireccionObjetivo
}[] = [
  {
    key: 'offers_made_pct',
    title: 'Offers Made %',
    ayuda: 'Ofertas presentadas / llamadas asistidas con la oferta marcada × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'pif_rate',
    title: 'PIF (pago único)',
    ayuda: 'Ventas con plan de pago único / ventas con plan de pago conocido × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'cash_collection_ratio',
    title: 'Cash Collected Ratio',
    ayuda: 'Cobrado en el periodo / facturación contratada del periodo × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'aov',
    title: 'Ticket medio',
    ayuda: 'Facturación contratada / ventas activas del periodo',
    formato: 'money',
    direccion: 'mayor_mejor',
  },
  {
    key: 'contact_rate',
    title: 'Tasa de contacto',
    ayuda: 'Leads contactados / leads del periodo × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'speed_to_lead',
    title: 'Speed to Lead',
    ayuda: 'Mediana de minutos desde la llegada del lead hasta el primer contacto',
    formato: 'min',
    direccion: 'menor_mejor',
  },
  {
    key: 'booking_rate',
    title: 'Tasa de agenda',
    ayuda: 'Agendas del periodo / leads del periodo × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
]

function formatearKpiVenta(formato: KpiVentaFormato, valor: number): string {
  if (formato === 'percent') return formatPercent(valor, 1)
  if (formato === 'money') return formatCurrency(valor)
  return `${formatNumber(valor, { maximumFractionDigits: 1 })} min`
}

function formatearBrecha(formato: KpiVentaFormato, gap: number): string {
  const signo = gap > 0 ? '+' : ''
  if (formato === 'percent') return `${signo}${formatNumber(gap, { maximumFractionDigits: 1 })} pts`
  if (formato === 'money') return `${signo}${formatCurrency(Math.abs(gap))}`
  return `${signo}${formatNumber(gap, { maximumFractionDigits: 1 })} min`
}

const ACTIVE_APPT_STATUSES = ['scheduled', 'confirmed', 'show', 'completed', 'rescheduled']
// Agendadas: citas que todavía faltan por hacerse (no confundir con el status
// 'reserva', que significa que el lead ya pagó la reserva/depósito).
const PROGRAMADA_APPT_STATUSES = ['scheduled', 'confirmed', 'rescheduled', 'seguimiento']
const REFUND_SALE_STATUSES = ['refunded', 'partial_refund', 'chargeback']

function VentasMetricasCompleta() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const sesion = useSesion()
  const [loading, setLoading] = useState(true)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [appointments, setAppointments] = useState<MetricsAppointmentRow[]>([])
  const [sales, setSales] = useState<MetricsSaleRow[]>([])
  const [collections, setCollections] = useState<MetricsCollectionRow[]>([])
  const [people, setPeople] = useState<PersonRow[]>([])
  const [contacts, setContacts] = useState<MetricsContactRow[]>([])
  const [targets, setTargets] = useState<TargetComparable[]>([])
  const [personId, setPersonId] = useState<string>('all')
  const [myRole, setMyRole] = useState<string | null>(null)
  const [regionByContact, setRegionByContact] = useState<Map<string, string>>(new Map())

  // --- Filtro unificado de periodo (barra superior) ---
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      setLoadError(false)
      const supabase = createClient()
      const [apptRes, salesRes, collRes, usersRes, contactsRes, targetsRes] = await Promise.all([
        fetchAllRows(() =>
          supabase
            .from('appointments')
            .select(
              'id, status, event_type, offered, result, pipe_value, appointment_datetime, setter_id, closer_id, needs_followup, utm_source, utm_term, contact_id',
              { count: 'exact' }
            )
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          supabase
            .from('sales')
            .select(
              'id, gross_amount, status, sale_date, closer_id, setter_id, appointment_id, contact_id, reservation_completed_at, payment_plans(method, number_of_payments)',
              { count: 'exact' }
            )
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          supabase
            .from('collections')
            .select('sale_id, status, gross_amount, commissionable_amount, collected_at', { count: 'exact' })
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          supabase
            .from('users')
            .select('id, full_name, roles(key), tenant_members!inner(tenant_id)', { count: 'exact' })
            .eq('tenant_members.tenant_id', tenantId)
            .eq('is_active', true)
            .order('id')
        ),
        fetchAllRows(() =>
          supabase
            .from('contacts')
            .select('id, phone, created_at, first_seen_at, first_contact_at, lead_status', { count: 'exact' })
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        supabase
          .from('targets')
          .select('metric_key, scope_type, period_start, period_end, target_value, is_active')
          .eq('tenant_id', tenantId)
          .eq('scope_type', 'company')
          .eq('is_active', true),
      ])
      if (!mounted) return
      if ([apptRes, salesRes, collRes, usersRes, contactsRes].some((r) => r.error || r.truncated) || targetsRes.error) {
        setLoadError(true)
        setLoading(false)
        return
      }
      const rawAppointments = (apptRes.rows ?? []) as MetricsAppointmentRow[]
      const byId = new Map(rawAppointments.map((a) => [a.id, a]))
      setAppointments(
        canonicalizeAppointments(
          rawAppointments.map((a) => ({
            ...a,
            scheduled_at: a.appointment_datetime,
            calendly_event_id: null,
            calendar_event_id: null,
          }))
        ).appointments.map((a) => byId.get(a.appointmentId)!)
      )
      setSales(
        (salesRes.rows ?? []).map((s) => ({
          ...s,
          payment_plan_method: metodoDePlan(s),
          payment_plan_payments: pagosDePlan(s),
        }))
      )
      setContacts((contactsRes.rows as MetricsContactRow[] | null) || [])
      setTargets((targetsRes.data as TargetComparable[] | null) || [])
      setCollections((collRes.rows as MetricsCollectionRow[] | null) || [])
      // Solo roles que realmente aparecen como closer_id/setter_id en agendas/ventas:
      // el selector mezclaba a TODO el equipo (csm, editor, manager...) con los cierres/agendas
      // reales, lo que ensuciaba el desglose por persona (bug: "en closer solo debe estar los
      // registrados como closer no más nadie").
      const SALES_ROLES = new Set(['closer', 'setter', 'cold_caller', 'admin'])
      setPeople(((usersRes.rows as PersonRow[] | null) || []).filter((p) => SALES_ROLES.has(p.roles?.key ?? '')))
      // Región por contacto (LATAM/USA-Canadá/España/Europa) a partir del prefijo del teléfono,
      // para el desglose "agendas por región" que solo ve el director.
      const rMap = new Map<string, string>()
      for (const c of (contactsRes.rows as MetricsContactRow[] | null) || []) {
        rMap.set(c.id, regionForISO(countryISOForPhone(c.phone)))
      }
      setRegionByContact(rMap)
      setMyRole(sesion?.rol ?? null)
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [sesion, tenantId, retry])

  const range = useMemo(() => getPeriodRange(periodPreset, customFrom, customTo), [periodPreset, customFrom, customTo])
  const desdeISO = range.from ? range.from.toISOString().slice(0, 10) : null
  const hastaISO = range.to ? range.to.toISOString().slice(0, 10) : null

  // Anotaciones del equipo dentro del periodo, para marcarlas en las gráficas de Evolución.
  useEffect(() => {
    if (!desdeISO || !hastaISO) {
      setAnnotations([])
      return
    }
    let mounted = true
    fetch(`/api/${tenant}/evergreen/anotaciones?desde=${desdeISO}&hasta=${hastaISO}`)
      .then((r) => r.json())
      .then((j) => {
        if (mounted) setAnnotations(j.annotations || [])
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [tenant, desdeISO, hastaISO])

  const marcasEvolucion: TrendAnnotation[] = useMemo(
    () => annotations.map((a) => ({ date: a.date, title: a.title })),
    [annotations]
  )

  const personAppointments = useMemo(
    () =>
      personId === 'all'
        ? appointments
        : appointments.filter((a) => a.setter_id === personId || a.closer_id === personId),
    [appointments, personId]
  )
  const personSales = useMemo(
    () => (personId === 'all' ? sales : sales.filter((s) => s.closer_id === personId || s.setter_id === personId)),
    [sales, personId]
  )
  // El contacto no guarda persona: pertenece al equipo si alguna de sus agendas o ventas
  // (en cualquier fecha) tiene a esa persona como setter o closer, igual que en el ranking.
  const personContacts = useMemo(() => {
    if (personId === 'all') return contacts
    const ids = new Set<string>()
    for (const a of appointments) {
      if ((a.setter_id === personId || a.closer_id === personId) && a.contact_id) ids.add(a.contact_id)
    }
    for (const s of sales) {
      if ((s.closer_id === personId || s.setter_id === personId) && s.contact_id) ids.add(s.contact_id)
    }
    return contacts.filter((c) => ids.has(c.id))
  }, [contacts, appointments, sales, personId])

  // El selector de Mes (ym) y el filtro de Periodo (Hoy/Semana/Trimestre/Custom...) se
  // aplicaban ambos con AND: si el mes elegido no coincide con "hoy" (el preset de periodo
  // siempre se calcula sobre la fecha actual, ver getPeriodRange), la intersección quedaba
  // vacía en silencio, sin avisar. Con un preset de periodo activo, este manda solo; el
  // selector de Mes solo actúa cuando el periodo está en "Todo".
  const monthAppointments = useMemo(
    () => personAppointments.filter((a) => inPeriod(a.appointment_datetime, range)),
    [personAppointments, range]
  )
  const monthSales = useMemo(() => personSales.filter((s) => inPeriod(s.sale_date, range)), [personSales, range])
  const monthCollections = useMemo(
    () =>
      collections.filter(
        (c) =>
          c.status === 'collected' &&
          (personId === 'all' || personSales.some((s) => s.id === c.sale_id)) &&
          inPeriod(c.collected_at, range)
      ),
    [collections, personId, personSales, range]
  )

  const eventTypeCoverage = useMemo(() => {
    if (monthAppointments.length === 0) return 0
    const withType = monthAppointments.filter((a) => !!a.event_type).length
    return (withType / monthAppointments.length) * 100
  }, [monthAppointments])

  const metrics = useMemo(() => {
    const salesCalls = monthAppointments
    const period = buildPeriodFunnel([], salesCalls, monthSales, false, range)

    const activeAppts = monthAppointments.filter((a) => ACTIVE_APPT_STATUSES.includes(a.status))
    const pipeValue = activeAppts.reduce((acc, a) => acc + num(a.pipe_value), 0)

    const bookedSalesCalls = period.agendas
    const liveSalesCalls = period.asistencias

    // Ofertas con el resolver canónico del negocio (declarado > derivado > asumido): la cláusula
    // muerta result='offer_made' solo sumaba 0 — el vocabulario cerrado de `result` la eliminó.
    const offers = period.offersDeclaradas
    const deposits = monthAppointments.filter((a) => a.result === 'deposit').length

    const closedSales = monthSales.filter(cuentaComoVenta)
    const closes = closedSales.length
    const closedValue = closedSales.reduce((acc, s) => acc + num(s.gross_amount), 0)

    // Renombrado a "Cobros comisionables" en la UI (Fase 5): esto NO es lo mismo que "Net Revenue"
    // de Finanzas/P&L (lib/finance/pnl.ts: Gross Revenue − Refunds − Discounts). Aquí es cash
    // collected del periodo sobre base comisionable (neto de fees/impuestos de la pasarela, no de
    // devoluciones — Refunds se muestra aparte como conteo, no se resta de esta cifra). Dos
    // pantallas llamando "Net Revenue" a números distintos era exactamente la confusión que esta
    // fase corrige — se mantiene el cálculo (es un dato de calidad de lead válido), se corrige el
    // nombre. Ver docs/METRICS.md.
    const netRevenue = monthCollections.reduce((acc, c) => acc + num(c.commissionable_amount ?? c.gross_amount), 0)

    const refunds = personSales.filter(
      (s) => inPeriod(s.sale_date, range) && REFUND_SALE_STATUSES.includes(s.status)
    ).length

    const programadas = monthAppointments.filter((a) => PROGRAMADA_APPT_STATUSES.includes(a.status)).length
    const seguimientos = monthAppointments.filter((a) => a.needs_followup).length

    return {
      pipeValue,
      asistencia: period.asistencia,
      cierre: period.cierre,
      bookedSalesCalls,
      liveSalesCalls,
      resultado: period.resultado,
      offers,
      deposits,
      closes,
      closedValue,
      netRevenue,
      refunds,
      programadas,
      seguimientos,
    }
  }, [monthAppointments, monthSales, monthCollections, personSales, range])

  // Tasas del periodo inmediatamente anterior, con la misma persona y la misma regla única
  // (buildPeriodFunnel). "Todo" no tiene periodo anterior: no se compara contra nada.
  const prevRange = useMemo(() => getPreviousPeriodRange(range), [range])
  const hayPeriodoAnterior = prevRange.from !== null && prevRange.to !== null
  const prevAppointments = useMemo(
    () => (hayPeriodoAnterior ? personAppointments.filter((a) => inPeriod(a.appointment_datetime, prevRange)) : []),
    [personAppointments, prevRange, hayPeriodoAnterior]
  )
  const prevSales = useMemo(
    () => (hayPeriodoAnterior ? personSales.filter((s) => inPeriod(s.sale_date, prevRange)) : []),
    [personSales, prevRange, hayPeriodoAnterior]
  )
  const prevMetrics = useMemo(() => {
    if (!hayPeriodoAnterior) return null
    const period = buildPeriodFunnel([], prevAppointments, prevSales, false, prevRange)
    const activeAppts = prevAppointments.filter((a) => ACTIVE_APPT_STATUSES.includes(a.status))
    const pipeValue = activeAppts.reduce((acc, a) => acc + num(a.pipe_value), 0)
    const closedValue = prevSales.filter(cuentaComoVenta).reduce((acc, s) => acc + num(s.gross_amount), 0)
    return {
      asistencia: period.asistencia.valor,
      pctNoShow: period.resultado.pctNoShow,
      pctCancelacion: period.resultado.pctCancelacion,
      cierreAsistidas: period.cierre.sobreAsistidas,
      cierreAgendas: period.cierre.sobreAgendas,
      cierreOfertas: period.cierre.sobreOfertas,
      pipelineRate: pipeValue > 0 ? (closedValue / pipeValue) * 100 : null,
    }
  }, [hayPeriodoAnterior, prevAppointments, prevSales, prevRange])

  // Ventas por fuente (Facebook/Meta, Setting IA, orgánico...) — cruzando la venta con la agenda
  // que la originó (sales.appointment_id -> appointments.utm_source/utm_term), mismo criterio que
  // el badge "Origen" de /${tenant}/crm/agendas.
  const apptById = useMemo(() => {
    const m = new Map<string, MetricsAppointmentRow>()
    for (const a of appointments) m.set(a.id, a)
    return m
  }, [appointments])

  const salesBySource = useMemo(() => {
    const rows = new Map<string, { count: number; revenue: number }>()
    for (const s of monthSales.filter(cuentaComoVenta)) {
      const appt = s.appointment_id ? apptById.get(s.appointment_id) : null
      const label = originLabel(appt?.utm_source ?? null, appt?.utm_term ?? null)
      const prev = rows.get(label) || { count: 0, revenue: 0 }
      prev.count += 1
      prev.revenue += num(s.gross_amount)
      rows.set(label, prev)
    }
    return Array.from(rows.entries())
      .map(([label, v]) => ({ label, ...v }))
      .sort((a, b) => b.revenue - a.revenue)
  }, [monthSales, apptById])

  // Filtrado solo por periodo (sin restringir a una persona), para poder comparar a todo el
  // equipo a la vez en la tabla de abajo.
  const periodAppointments = useMemo(
    () => appointments.filter((a) => inPeriod(a.appointment_datetime, range)),
    [appointments, range]
  )
  const periodSales = useMemo(() => sales.filter((s) => inPeriod(s.sale_date, range)), [sales, range])

  // Comparativa de equipo: cada persona con los mismos pasos y el mismo periodo que el embudo.
  // Las tasas salen de buildPeriodFunnel (regla única), nunca de dividir los conteos aquí.
  const teamComparison = useMemo(() => {
    return people
      .map((p) => {
        const appts = periodAppointments.filter((a) => a.setter_id === p.id || a.closer_id === p.id)
        const pSales = periodSales.filter((s) => s.closer_id === p.id || s.setter_id === p.id)
        const funnel = buildPeriodFunnel([], appts, pSales, true, range)
        const bookedSC = funnel.agendas
        const liveSC = funnel.asistencias
        const closes = funnel.cierres
        return {
          id: p.id,
          name: p.full_name,
          bookedSC,
          liveSC,
          noShows: funnel.resultado.noPresentadas,
          asistencia: funnel.asistencia,
          closes,
          cierre: funnel.cierre,
          revenue: funnel.facturacion,
        }
      })
      .filter((r) => r.bookedSC > 0 || r.closes > 0)
      .sort((a, b) => b.revenue - a.revenue)
  }, [people, periodAppointments, periodSales, range])

  const tipoNegocio = useTipoNegocio()

  // Objetivo de asistencia: mínimo 50 % B2C o 70 % B2B (docs/METRICS.md). Sin tipo elegido no
  // hay objetivo ni color. El resto de tasas no tiene objetivo declarado y no se inventa.
  const objetivoAsistencia = tipoNegocio ? OBJETIVO_ASISTENCIA[tipoNegocio] : null
  const estadoAsist = estadoAsistencia(metrics.asistencia.valor, tipoNegocio)
  const targetAsistencia =
    objetivoAsistencia !== null && metrics.asistencia.valor !== null && estadoAsist !== 'gris'
      ? {
          status: estadoAsist === 'amarillo' ? ('ambar' as const) : estadoAsist,
          gap: `${metrics.asistencia.valor - objetivoAsistencia > 0 ? '+' : ''}${formatNumber(
            metrics.asistencia.valor - objetivoAsistencia,
            { maximumFractionDigits: 1 }
          )} pts`,
          label: `objetivo ≥ ${objetivoAsistencia} % (${tipoNegocio === 'b2c' ? 'B2C' : 'B2B'})`,
        }
      : undefined
  const cierrePipeline = metrics.pipeValue > 0 ? (metrics.closedValue / metrics.pipeValue) * 100 : null

  // Agendas por región (LATAM/USA-Canadá/España/Europa), inferida del prefijo del teléfono del
  // contacto. Solo la ve el director (petición explícita: "unicamente para verlo yo").
  const regionBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of monthAppointments) {
      const region = (a.contact_id && regionByContact.get(a.contact_id)) || 'Otro'
      map.set(region, (map.get(region) || 0) + 1)
    }
    const order = ['España', 'LATAM', 'USA/Canadá', 'Europa', 'Otro']
    return order.map((r) => ({ region: r, count: map.get(r) || 0 })).filter((r) => r.count > 0)
  }, [monthAppointments, regionByContact])

  // ── KPIs DE VENTA DEL SOP (con objetivo y periodo anterior) ──────────
  // Contacto y agenda comparan el mismo equipo en los dos periodos cuando hay persona elegida.
  const monthContacts = useMemo(
    () => personContacts.filter((c) => inPeriod(leadDate(c), range)),
    [personContacts, range]
  )
  const prevCollections = useMemo(
    () =>
      hayPeriodoAnterior
        ? collections.filter(
            (c) =>
              c.status === 'collected' &&
              (personId === 'all' || personSales.some((s) => s.id === c.sale_id)) &&
              inPeriod(c.collected_at, prevRange)
          )
        : [],
    [collections, personId, personSales, prevRange, hayPeriodoAnterior]
  )
  const prevContacts = useMemo(
    () => (hayPeriodoAnterior ? personContacts.filter((c) => inPeriod(leadDate(c), prevRange)) : []),
    [personContacts, prevRange, hayPeriodoAnterior]
  )
  const kpisVenta = useMemo(
    () =>
      medirKpisVenta({
        ventas: monthSales,
        citas: monthAppointments,
        cobros: monthCollections,
        contactos: monthContacts,
      }),
    [monthSales, monthAppointments, monthCollections, monthContacts]
  )
  const kpisVentaPrevios = useMemo(
    () =>
      hayPeriodoAnterior
        ? medirKpisVenta({
            ventas: prevSales,
            citas: prevAppointments,
            cobros: prevCollections,
            contactos: prevContacts,
          })
        : null,
    [hayPeriodoAnterior, prevSales, prevAppointments, prevCollections, prevContacts]
  )
  const kpiVentaCards = useMemo(() => {
    const hoyYmd = toDateInputValue()
    return KPI_VENTA_META.map((def) => {
      const actual = kpisVenta[def.key]
      const previo = kpisVentaPrevios?.[def.key] ?? null
      const target = eligeTarget(targets, def.key, desdeISO, hastaISO, hoyYmd)
      const objetivo = valorTarget(target) ?? OBJETIVOS_SOP[def.key] ?? null
      const evaluacion = evaluaTarget(actual.valor, objetivo, def.direccion)
      const delta = variacionPorcentual(actual.valor, previo?.valor ?? null)
      const simbolo = def.direccion === 'menor_mejor' ? '≤' : '≥'
      const objetivoTexto = objetivo === null ? null : `objetivo ${simbolo} ${formatearKpiVenta(def.formato, objetivo)}`
      const targetCard =
        evaluacion.estado === 'verde' || evaluacion.estado === 'ambar' || evaluacion.estado === 'rojo'
          ? {
              status: evaluacion.estado,
              gap: formatearBrecha(def.formato, evaluacion.gap ?? 0),
              label: objetivoTexto ?? '',
            }
          : undefined
      const compareLabel =
        previo && previo.valor !== null
          ? `periodo anterior: ${formatearKpiVenta(def.formato, previo.valor)}`
          : undefined
      return {
        ...def,
        value: actual.valor === null ? null : formatearKpiVenta(def.formato, actual.valor),
        description: actual.motivo ?? (objetivoTexto && !targetCard ? objetivoTexto : undefined),
        target: targetCard,
        delta: delta ?? undefined,
        deltaType:
          delta === null
            ? undefined
            : delta > 0
              ? ('up' as const)
              : delta < 0
                ? ('down' as const)
                : ('neutral' as const),
        deltaSentiment:
          delta === null || delta === 0
            ? ('neutral' as const)
            : def.direccion === 'menor_mejor'
              ? delta < 0
                ? ('positive' as const)
                : ('negative' as const)
              : delta > 0
                ? ('positive' as const)
                : ('negative' as const),
        compareLabel,
      }
    })
  }, [kpisVenta, kpisVentaPrevios, targets, desdeISO, hastaISO])

  const hasData = appointments.length > 0 || sales.length > 0 || collections.length > 0

  // ── EVOLUCIÓN TEMPORAL (día/semana/mes) ─────────────────────────────
  // Series sobre la MISMA ventana y filtros que el resto de la página (persona + periodo, con el
  // selector de mes solo cuando el periodo está en "Todo"). TrendChart pinta la variación contra
  // el periodo anterior de igual duración y los huecos como huecos.
  const [trendMetric, setTrendMetric] = useState<'agendas' | 'asistencias' | 'cierres' | 'facturacion'>('agendas')
  const [granularidad, setGranularidad] = useState<'dia' | 'semana' | 'mes'>('dia')
  const seriesVentas = useMemo(() => {
    // Mismo criterio de cierre que metrics.closes arriba: ventas activas o con devolución parcial.

    const fin = range.to ?? new Date()
    const t1 = fin.getTime()
    const t0 = range.from ? new Date(range.from).getTime() : t1 - 90 * 86400000
    const ISO_MIN = new Date(t0).toISOString().slice(0, 10)
    const ISO_MAX = new Date(t1).toISOString().slice(0, 10)
    const porDia = new Map<string, { agendas: number; asistencias: number; cierres: number; facturacion: number }>()
    const bump = (d: string, k: 'agendas' | 'asistencias' | 'cierres' | 'facturacion', n = 1) => {
      const key = d.slice(0, 10)
      if (key < ISO_MIN || key > ISO_MAX) return
      const acc = porDia.get(key) ?? { agendas: 0, asistencias: 0, cierres: 0, facturacion: 0 }
      acc[k] += n
      porDia.set(key, acc)
    }
    for (const a of personAppointments) {
      if (!a.appointment_datetime || !monthAppointments.includes(a)) continue
      bump(a.appointment_datetime, 'agendas')
      if (isAttended(a.status) && Date.parse(a.appointment_datetime) <= Date.now())
        bump(a.appointment_datetime, 'asistencias')
    }
    for (const s of personSales) {
      if (!cuentaComoVenta(s) || !s.sale_date || !monthSales.includes(s)) continue
      bump(s.sale_date, 'cierres')
      bump(s.sale_date, 'facturacion', num(s.gross_amount))
    }
    const clave = (d: string) => {
      if (granularidad === 'dia') return d
      if (granularidad === 'semana') {
        const dt = new Date(`${d}T00:00:00Z`)
        dt.setUTCDate(dt.getUTCDate() - dt.getUTCDay())
        return dt.toISOString().slice(0, 10)
      }
      return d.slice(0, 7)
    }
    const agg = new Map<string, { agendas: number; asistencias: number; cierres: number; facturacion: number }>()
    for (const [d, v] of porDia) {
      const k = clave(d)
      const acc = agg.get(k) ?? { agendas: 0, asistencias: 0, cierres: 0, facturacion: 0 }
      acc.agendas += v.agendas
      acc.asistencias += v.asistencias
      acc.cierres += v.cierres
      acc.facturacion += v.facturacion
      agg.set(k, acc)
    }
    const fechas = [...agg.keys()].sort()
    const serie = (k: 'agendas' | 'asistencias' | 'cierres' | 'facturacion') =>
      fechas.map((f) => ({ date: f, value: agg.get(f)![k] }))
    return {
      agendas: serie('agendas'),
      asistencias: serie('asistencias'),
      cierres: serie('cierres'),
      facturacion: serie('facturacion'),
    }
  }, [personAppointments, personSales, monthAppointments, monthSales, range, granularidad])
  const etiquetaGranularidad = granularidad === 'dia' ? 'día' : granularidad === 'semana' ? 'semana' : 'mes'

  // GATE DE TRACKING: una métrica que nunca se ha registrado no se muestra — ni card ni gráfico.
  // En cuanto el equipo empieza a meter datos (un depósito, un pipe_value, un cobro, una
  // devolución), la métrica aparece sola en el dashboard, sin flags ni configuración. La
  // visibilidad se mide sobre TODO el histórico cargado (no sobre el periodo): un mes con 0
  // depósitos es información; una métrica que jamás tuvo un dato es ruido.
  const tracking = useMemo(
    () => ({
      pipe: appointments.some((a) => num(a.pipe_value) > 0),
      depositos: appointments.some((a) => a.result === 'deposit'),
      seguimientos: appointments.some((a) => a.needs_followup),
      cobros: collections.length > 0,
      refunds: sales.some((s) => REFUND_SALE_STATUSES.includes(s.status)),
    }),
    [appointments, sales, collections]
  )
  // Series de evolución: solo se pintan las que tienen algún dato real en la ventana del periodo.
  const tieneDatos = (serie: { value: number }[]) => serie.some((p) => p.value > 0)
  const hayEvolucion = {
    agendas: tieneDatos(seriesVentas.agendas),
    asistencias: tieneDatos(seriesVentas.asistencias),
    cierres: tieneDatos(seriesVentas.cierres),
    facturacion: tieneDatos(seriesVentas.facturacion),
  }
  const evolucionVisible = Object.values(hayEvolucion).some(Boolean)

  return (
    <div className="dashboard-surface space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-brand-400" />
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Métricas de ventas</h1>
          </div>
          <p className="text-muted-foreground text-sm mt-1">
            Actividad comercial del periodo. Mismas ventas activas y agendas consolidadas que el resumen del negocio.
          </p>
        </div>
      </div>

      <PeriodFilterBar
        preset={periodPreset}
        onPresetChange={setPeriodPreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        members={people}
        member={personId}
        onMemberChange={setPersonId}
        hasActiveFilters={periodPreset !== 'all' || personId !== 'all'}
        onClear={() => {
          setPeriodPreset('all')
          setPersonId('all')
          setCustomFrom('')
          setCustomTo('')
        }}
      />

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : loadError ? (
        <div role="alert" className="dashboard-card p-6">
          No se pudo cargar la fuente completa. No se muestran totales parciales.
          <button className="ml-3 underline" onClick={() => setRetry((n) => n + 1)}>
            Reintentar
          </button>
        </div>
      ) : !hasData ? (
        <div className="dashboard-card p-10 text-center text-muted-foreground">Sin datos todavía.</div>
      ) : (
        <>
          {eventTypeCoverage < 50 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 text-xs text-amber-300">
              Marca el tipo de llamada en las agendas para mejorar la atribución. Actualmente solo el{' '}
              {formatPercent(eventTypeCoverage, 0)} de las citas del periodo tienen tipo de llamada definido. Se muestra
              toda la actividad comercial; no se infiere cualificación.
            </div>
          )}

          {/* Embudo visual */}
          <section className="overflow-hidden dashboard-card bg-card/35">
            <div className="flex flex-col gap-4 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                  Embudo comercial
                </p>
                <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-foreground">
                  Actividad comercial
                </h2>
              </div>
              <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
                <div>
                  <dt className="text-2xs text-muted-foreground">Cierres</dt>
                  <dd className="mt-1 font-display text-lg font-semibold tabular-nums text-foreground">
                    {metrics.closes}
                  </dd>
                </div>
                <div>
                  <dt className="text-2xs text-muted-foreground">Facturación cerrada</dt>
                  <dd className="mt-1 font-display text-lg font-semibold tabular-nums text-foreground">
                    {formatCurrency(metrics.closedValue)}
                  </dd>
                </div>
                {tracking.pipe && (
                  <div>
                    <dt className="text-2xs text-muted-foreground">Pipe activo</dt>
                    <dd className="mt-1 font-display text-lg font-semibold tabular-nums text-foreground">
                      {formatCurrency(metrics.pipeValue)}
                    </dd>
                  </div>
                )}
                {tracking.refunds && (
                  <div>
                    <dt className="text-2xs text-muted-foreground">Devoluciones</dt>
                    <dd className="mt-1 font-display text-lg font-semibold tabular-nums text-foreground">
                      {metrics.refunds}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
            <div className="p-4 sm:p-5">
              <ConnectedFunnel
                compact
                stages={[
                  { label: 'Agendadas', value: metrics.bookedSalesCalls, conversion: null },
                  {
                    label: 'Asistencias',
                    value: metrics.liveSalesCalls,
                    conversion: metrics.asistencia.valor,
                  },
                  {
                    label: 'Oferta',
                    value: metrics.offers,
                    conversion: metrics.liveSalesCalls > 0 ? (metrics.offers / metrics.liveSalesCalls) * 100 : null,
                  },
                  {
                    label: 'Cierre',
                    value: metrics.closes,
                    conversion: metrics.cierre.sobreOfertas,
                  },
                ]}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Todo corresponde al periodo seleccionado. Asistencia: asistidas / (asistidas + no presentadas); las
                canceladas y las que están sin marcar no cuentan.
              </p>
            </div>
          </section>

          {/* EVOLUCIÓN TEMPORAL: variación de las métricas del embudo comercial en el tiempo del
              periodo (día/semana/mes). La variación % de cada serie la pinta TrendChart contra el
              periodo anterior de igual duración — la comparación honesta. Gate de tracking: solo
              entran las series con datos; la sección entera desaparece si no hay ninguna. */}
          {evolucionVisible && (
            <section className="dashboard-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold">Evolución</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Variación{' '}
                    {etiquetaGranularidad === 'día'
                      ? 'diaria'
                      : etiquetaGranularidad === 'semana'
                        ? 'semanal'
                        : 'mensual'}{' '}
                    de agendas, asistencias y cierres en el periodo. Los totales corresponden al periodo seleccionado.
                  </p>
                </div>
                <div
                  className="bg-muted border-border flex rounded-lg border p-0.5"
                  role="tablist"
                  aria-label="Granularidad"
                >
                  {(
                    [
                      ['dia', 'Día'],
                      ['semana', 'Semana'],
                      ['mes', 'Mes'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      role="tab"
                      aria-selected={granularidad === id}
                      onClick={() => setGranularidad(id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        granularidad === id
                          ? 'bg-brand-500 text-zinc-950'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Métrica de evolución comercial">
                {(
                  [
                    ['agendas', 'Agendas'],
                    ['asistencias', 'Asistencias'],
                    ['cierres', 'Cierres'],
                    ['facturacion', 'Facturación'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    aria-pressed={trendMetric === id}
                    onClick={() => setTrendMetric(id)}
                    className={`min-h-9 rounded-full px-3 text-sm ${trendMetric === id ? 'bg-brand-500 text-white' : 'bg-muted text-muted-foreground'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <TrendChart
                title={`${{ agendas: 'Agendas', asistencias: 'Asistencias', cierres: 'Cierres', facturacion: 'Facturación' }[trendMetric]} por ${etiquetaGranularidad}`}
                data={seriesVentas[trendMetric]}
                format={trendMetric === 'facturacion' ? formatCurrency : undefined}
                annotations={marcasEvolucion}
              />
              {desdeISO && hastaISO && (
                <AnotacionesInspector
                  desde={desdeISO}
                  hasta={hastaISO}
                  userId={sesion?.userId}
                  puedeGestionarTodas={myRole === 'admin' || myRole === 'director'}
                />
              )}
            </section>
          )}

          {/* Volúmenes */}
          <div>
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
              Volúmenes — periodo seleccionado
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {tracking.pipe && (
                <KPICard
                  title="Pipe Value"
                  value={formatCurrency(metrics.pipeValue)}
                  description="valor en citas activas"
                />
              )}
              <KPICard
                title="Pendientes de resolver"
                value={String(metrics.programadas)}
                description="citas agendadas sin resolver"
              />
              {tracking.seguimientos && (
                <KPICard
                  title="Seguimientos"
                  value={String(metrics.seguimientos)}
                  description="agendas marcadas en seguimiento"
                />
              )}
              {tracking.depositos && (
                <KPICard title="Depósitos" value={String(metrics.deposits)} description="Resultado: depósito" />
              )}
              {tracking.refunds && <KPICard title="Refunds" value={String(metrics.refunds)} />}
            </div>
          </div>

          {/* Tasas */}
          <div>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xs uppercase tracking-wider text-muted-foreground">Tasas de conversión</h2>
              <CitasSinMarcar n={metrics.asistencia.sinMarcar} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KPICard
                title="Asistencia"
                value={tasa(metrics.asistencia.valor)}
                description={`${metrics.asistencia.asistidas} de ${metrics.asistencia.resueltas} con resultado`}
                target={targetAsistencia}
                {...propsComparacion(metrics.asistencia.valor, prevMetrics?.asistencia, 'mayor_mejor')}
              />
              <KPICard
                title="No-show"
                value={tasa(metrics.resultado.pctNoShow)}
                description={`${metrics.resultado.noPresentadas} de ${metrics.resultado.resueltas} con resultado`}
                {...propsComparacion(metrics.resultado.pctNoShow, prevMetrics?.pctNoShow, 'menor_mejor')}
              />
              <KPICard
                title="Cancelación"
                value={tasa(metrics.resultado.pctCancelacion)}
                description={`${metrics.resultado.canceladas} de ${metrics.resultado.agendas} agendas`}
                {...propsComparacion(metrics.resultado.pctCancelacion, prevMetrics?.pctCancelacion, 'menor_mejor')}
              />
              <KPICard
                title="Cierre sobre asistidas"
                value={tasa(metrics.cierre.sobreAsistidas)}
                description={`${metrics.cierre.ventas} ventas de ${metrics.cierre.asistidas} asistidas`}
                {...propsComparacion(metrics.cierre.sobreAsistidas, prevMetrics?.cierreAsistidas, 'mayor_mejor')}
              />
              <KPICard
                title="Cierre sobre agendas"
                value={tasa(metrics.cierre.sobreAgendas)}
                description={`${metrics.cierre.ventas} ventas de ${metrics.cierre.agendasTotales} agendas ya pasadas, canceladas incluidas`}
                {...propsComparacion(metrics.cierre.sobreAgendas, prevMetrics?.cierreAgendas, 'mayor_mejor')}
              />
              <KPICard
                title="Cierre sobre ofertas"
                value={tasa(metrics.cierre.sobreOfertas)}
                description={
                  metrics.cierre.motivoOfertas ?? `${metrics.cierre.ventas} ventas de ${metrics.cierre.ofertas} ofertas`
                }
                {...propsComparacion(metrics.cierre.sobreOfertas, prevMetrics?.cierreOfertas, 'mayor_mejor')}
              />
              <KPICard
                title="% del pipeline cerrado"
                value={pct(metrics.closedValue, metrics.pipeValue)}
                description="valor cerrado / Pipe Value"
                {...propsComparacion(cierrePipeline, prevMetrics?.pipelineRate, 'mayor_mejor')}
              />
            </div>
          </div>

          {/* KPIs de venta: objetivo (targets del tenant o SOP) y comparación con el periodo anterior */}
          <div>
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
              KPIs de venta — periodo seleccionado
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {kpiVentaCards.map((c) => (
                <KPICard
                  key={c.key}
                  title={c.title}
                  value={c.value}
                  sinDato="Sin datos"
                  ayuda={c.ayuda}
                  description={c.description}
                  target={c.target}
                  delta={c.delta}
                  deltaType={c.deltaType}
                  deltaSentiment={c.deltaSentiment}
                  compareLabel={c.compareLabel}
                />
              ))}
            </div>
            {!kpisVentaPrevios && (
              <p className="text-xs text-muted-foreground mt-2">
                Sin periodo anterior comparable para la ventana elegida: la comparación solo aparece cuando el periodo
                tiene fechas de inicio y fin.
              </p>
            )}
          </div>

          {/* Ventas por fuente */}
          <div>
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
              Ventas por fuente — periodo seleccionado
            </h2>
            {salesBySource.length === 0 ? (
              <div className="dashboard-card p-6 text-center text-sm text-muted-foreground">
                Sin ventas en este periodo.
              </div>
            ) : (
              <div className="dashboard-card overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="text-left px-4 py-2 font-medium">Fuente</th>
                      <th className="text-right px-4 py-2 font-medium">Ventas</th>
                      <th className="text-right px-4 py-2 font-medium">Facturación</th>
                      <th className="text-right px-4 py-2 font-medium">% del total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesBySource.map((r) => (
                      <tr key={r.label} className="border-b border-border/60 last:border-0">
                        <td className="px-4 py-2 text-foreground">{r.label}</td>
                        <td className="px-4 py-2 text-right text-foreground">{r.count}</td>
                        <td className="px-4 py-2 text-right text-foreground">{formatCurrency(r.revenue)}</td>
                        <td className="px-4 py-2 text-right text-muted-foreground">
                          {pct(r.revenue, metrics.closedValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-2">
              Fuente = utm_source/utm_term de la agenda que originó la venta. Ventas sin agenda enlazada o sin UTM
              cuentan como &quot;Directo/Sin UTM&quot;.
            </p>
          </div>

          {/* Comparativa de equipo: varias personas a la vez, mismo periodo */}
          {teamComparison.length > 0 && (
            <div>
              <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
                Comparativa de equipo — periodo seleccionado
              </h2>
              <div className="dashboard-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="text-left px-4 py-2 font-medium">Persona</th>
                      <th className="text-right px-4 py-2 font-medium">Llamadas agendadas</th>
                      <th className="text-right px-4 py-2 font-medium">Asistencias</th>
                      <th className="text-right px-4 py-2 font-medium">No shows</th>
                      <th className="text-right px-4 py-2 font-medium">Tasa de asistencia</th>
                      <th className="text-right px-4 py-2 font-medium">Cierres</th>
                      <th className="text-right px-4 py-2 font-medium">Tasa de cierre</th>
                      <th className="text-right px-4 py-2 font-medium">Facturación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamComparison.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 last:border-0">
                        <td className="px-4 py-2 text-foreground font-medium">{r.name}</td>
                        <td className="px-4 py-2 text-right text-foreground">{r.bookedSC}</td>
                        <td className="px-4 py-2 text-right text-foreground">{r.liveSC}</td>
                        <td className="px-4 py-2 text-right text-foreground">{r.noShows}</td>
                        <td className="px-4 py-2 text-right text-muted-foreground">
                          <div className={COLOR_TASA[estadoAsistencia(r.asistencia.valor, tipoNegocio)]}>
                            {tasa(r.asistencia.valor)}
                          </div>
                          <div className="text-3xs text-muted-foreground/80">
                            {r.asistencia.asistidas} de {r.asistencia.resueltas} con resultado
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right text-foreground">{r.closes}</td>
                        <td className="px-4 py-2 text-right text-muted-foreground">
                          <div className="text-foreground">{tasa(r.cierre.sobreAsistidas)}</div>
                          <div className="text-3xs text-muted-foreground/80">
                            {r.cierre.ventas} de {r.cierre.asistidas} asistidas
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right text-foreground">{formatCurrency(r.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Asistencia = asistidas / (asistidas + no presentadas). Cierre = ventas con closer / asistidas.
                {metrics.cierre.ventasSinCita > 0
                  ? ` ${metrics.cierre.ventasSinCita} de ${metrics.cierre.ventas} ventas no tienen la cita enlazada.`
                  : ''}
              </p>
            </div>
          )}

          {/* Agendas por región: solo director, petición explícita de privacidad de este dato */}
          {myRole === 'director' && regionBreakdown.length > 0 && (
            <div>
              <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
                Agendas por región — periodo seleccionado{' '}
                <span className="normal-case text-muted-foreground/70">(solo visible para ti)</span>
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {regionBreakdown.map((r) => (
                  <KPICard key={r.region} title={r.region} value={String(r.count)} />
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Región inferida del prefijo internacional del teléfono del contacto (no es 100% exacta: números sin
                prefijo o con prefijo compartido cuentan como &quot;Otro&quot;).
              </p>
            </div>
          )}
        </>
      )}

      {/* Qué responde la gente (respuestas del formulario de cualificación de leads):
          movida aquí desde el dashboard principal — es lectura de cierre de venta, no vista
          general del negocio (§ jerarquía de lectura del dashboard). */}
      <QualificationInsights
        desde={range.from ? range.from.toISOString() : null}
        hasta={range.to ? range.to.toISOString() : null}
        personId={personId === 'all' ? null : personId}
      />
    </div>
  )
}

// Las colaboradoras ven una versión sencilla (sus personas: agendaron, asistieron, cerraron); el resto,
// el embudo completo. Se decide en un envoltorio para no alterar los hooks de la pantalla completa.
export default function VentasMetricasPage() {
  const sesion = useSesion()
  const tenantId = useTenantId()
  if (sesion?.rol === 'affiliate') return <EmbudoColaboradora tenantId={tenantId} userId={sesion.userId} />
  return <VentasMetricasCompleta />
}
