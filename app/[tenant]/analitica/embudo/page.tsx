'use client'

import Link from 'next/link'
import { FilaBarra, FilaTasa, GrupoTasas, Titular } from '@/components/analitica/TasasVenta'
import { EmbudoVentas } from '@/components/analitica/EmbudoVentas'
import { sinDecimales } from '@/components/cobros/tabla'
import { Skeleton } from '@/components/ui/skeleton'

import { fetchAllRows } from '@/lib/supabase/paginate'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ROLES_SOLO_LO_SUYO } from '@/lib/auth/acceso-por-propiedad'
import { filtroDeLoMio } from '@/lib/collaborators/scope'
import { cuentaComoVenta, leadDate } from '@/lib/analytics'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  medirTodo,
  METRICAS_EVOLUCION,
  serieEvolucion,
  TASAS_EVOLUCION,
  VOLUMENES,
  type FormatoSerie,
  type MetricaEvolucion,
} from '@/lib/metrics/evolucion-ventas'
import dynamic from 'next/dynamic'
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
import { isRescheduled } from '@/lib/appointments/status'
import { pasosEmbudo } from '@/lib/metrics/embudo-ventas'
import { COLOR_TASA, compararTasa, estadoAsistencia, pagosDePlan, type DireccionTasa } from '@/lib/metrics/tasas-ventas'
import { OBJETIVO_ASISTENCIA } from '@/lib/metrics/tipo-negocio'
import { useTipoNegocio } from '@/lib/hooks/useTipoNegocio'
import { countryISOForPhone, regionForISO } from '@/lib/phone'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { canonicalizeAppointments } from '@/lib/canonical/dedup'
import { canonicalCash, type StripePaymentRow } from '@/lib/canonical/cash'
import { entradasCashDelPeriodo } from '@/lib/dashboard/finanzas-periodo'
import type { CollectionRow } from '@/lib/analytics'
import { buildPeriodFunnel } from '@/lib/metrics/period-funnel'
import { useSesion, useTenantId, useTenant } from '@/lib/tenant-context'
import EmbudoColaboradora from '@/components/analitica/EmbudoColaboradora'
import { AnotacionesInspector } from '@/components/metrics/AnotacionesInspector'
import type { TrendAnnotation } from '@/components/os/TrendChart'
import type { Annotation } from '@/app/api/[tenant]/evergreen/anotaciones/route'

// Gráfica y panel de cualificación (recharts): se cargan al abrirse la sección, no en el JS
// inicial de la página. El esqueleto reserva el alto para evitar salto de diseño.
const TrendChart = dynamic(() => import('@/components/os/TrendChart').then((m) => m.TrendChart), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full" />,
})
const QualificationInsights = dynamic(
  () => import('@/components/os/QualificationInsights').then((m) => m.QualificationInsights),
  { ssr: false, loading: () => <Skeleton className="h-48 w-full" /> }
)

type MetricsAppointmentRow = {
  id: string
  status: string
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
  id: string
  sale_id: string
  status: string
  gross_amount: number
  commissionable_amount: number
  collected_at: string
  payment_reference: string | null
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

/** Props de comparación de una tasa: solo pinta variación si hay periodo anterior con dato. */
function propsComparacion(actual: number | null, previo: number | null | undefined, direccion: DireccionTasa) {
  const c = compararTasa(actual, previo, direccion)
  if (!c) return {}
  return {
    delta: c.delta ?? undefined,
    deltaType: c.delta === null ? undefined : c.deltaType,
    deltaSentiment: c.delta === null ? undefined : c.deltaSentiment,
    compareLabel: `antes ${tasa(c.previo)}`,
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
    title: 'Ofertas presentadas',
    ayuda: 'Ofertas presentadas / llamadas asistidas con la oferta marcada × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'pif_rate',
    title: 'Pago único',
    ayuda: 'Ventas con plan de pago único / ventas con plan de pago conocido × 100',
    formato: 'percent',
    direccion: 'mayor_mejor',
  },
  {
    key: 'cash_collection_ratio',
    title: 'Cash Collected sobre facturado',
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
    title: 'Primer contacto',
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
  if (formato === 'money') return sinDecimales(valor)
  return `${formatNumber(valor, { maximumFractionDigits: 1 })} min`
}

const FORMATO_SERIE: Record<FormatoSerie, ((n: number) => string) | undefined> = {
  numero: undefined,
  dinero: sinDecimales,
  tasa: (n) => formatPercent(n, 1),
  minutos: (n) => formatearKpiVenta('min', n),
}

function formatearBrecha(formato: KpiVentaFormato, gap: number): string {
  const signo = gap > 0 ? '+' : ''
  if (formato === 'percent') return `${signo}${formatNumber(gap, { maximumFractionDigits: 1 })} pts`
  if (formato === 'money') return `${signo}${formatCurrency(Math.abs(gap))}`
  return `${signo}${formatNumber(gap, { maximumFractionDigits: 1 })} min`
}

const ACTIVE_APPT_STATUSES = ['scheduled', 'confirmed', 'show', 'completed', 'rescheduled']
const REFUND_SALE_STATUSES = ['refunded', 'partial_refund', 'chargeback']

function VentasMetricasCompleta() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const sesion = useSesion()
  const soloLoSuyo = !!sesion && !sesion.isSuperAdmin && ROLES_SOLO_LO_SUYO.includes(sesion.rol ?? '')
  const [loading, setLoading] = useState(true)
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [appointments, setAppointments] = useState<MetricsAppointmentRow[]>([])
  const [sales, setSales] = useState<MetricsSaleRow[]>([])
  const [collections, setCollections] = useState<MetricsCollectionRow[]>([])
  const [stripePagos, setStripePagos] = useState<StripePaymentRow[]>([])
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
      // Setter y closer miden solo sus leads: con las citas de todos y sus ventas, las tasas saldrían falsas.
      const { esMia, atribuidos, recorta } = await filtroDeLoMio(supabase, tenantId, sesion)
      const [apptRes, salesRes, collRes, stripeRes, usersRes, contactsRes, targetsRes] = await Promise.all([
        fetchAllRows(() =>
          supabase
            .from('appointments')
            .select(
              'id, status, offered, result, pipe_value, appointment_datetime, setter_id, closer_id, needs_followup, utm_source, utm_term, contact_id',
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
            .select('id, sale_id, status, gross_amount, commissionable_amount, collected_at, payment_reference', {
              count: 'exact',
            })
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        // Fuente primaria del cash (espejo de Stripe), la misma que usan Dashboard y Unit Economics.
        fetchAllRows<StripePaymentRow>(() =>
          supabase
            .from('stripe_payments')
            .select(
              'payment_id, charge_id, amount, refunded_amount, refunded_at, currency, fx_rate_to_eur, status, paid_at, customer_email'
            )
            .eq('tenant_id', tenantId)
            .order('payment_id')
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
      if (
        [apptRes, salesRes, collRes, stripeRes, usersRes, contactsRes].some((r) => r.error || r.truncated) ||
        targetsRes.error
      ) {
        setLoadError(true)
        setLoading(false)
        return
      }
      const rawAppointments = ((apptRes.rows ?? []) as MetricsAppointmentRow[]).filter(esMia)
      const misVentas = (salesRes.rows ?? []).filter(esMia)
      const idsVentas = new Set(misVentas.map((v) => v.id))
      const idsContactos = new Set([
        ...(atribuidos ?? []),
        ...[...rawAppointments, ...misVentas].map((f) => f.contact_id),
      ])
      const misContactos = ((contactsRes.rows as MetricsContactRow[] | null) || []).filter(
        (c) => !recorta || idsContactos.has(c.id)
      )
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
        misVentas.map((s) => ({
          ...s,
          payment_plan_method: metodoDePlan(s),
          payment_plan_payments: pagosDePlan(s),
        }))
      )
      setContacts(misContactos)
      setTargets((targetsRes.data as TargetComparable[] | null) || [])
      setCollections(
        ((collRes.rows as MetricsCollectionRow[] | null) || []).filter((c) => !recorta || idsVentas.has(c.sale_id))
      )
      setStripePagos((stripeRes.rows as StripePaymentRow[] | null) || [])
      // Solo roles que realmente aparecen como closer_id/setter_id en agendas/ventas:
      // el selector mezclaba a TODO el equipo (csm, editor, manager...) con los cierres/agendas
      // reales, lo que ensuciaba el desglose por persona (bug: "en closer solo debe estar los
      // registrados como closer no más nadie").
      const SALES_ROLES = new Set(['closer', 'setter', 'cold_caller', 'admin'])
      setPeople(((usersRes.rows as PersonRow[] | null) || []).filter((p) => SALES_ROLES.has(p.roles?.key ?? '')))
      // Región por contacto (LATAM/USA-Canadá/España/Europa) a partir del prefijo del teléfono,
      // para el desglose "agendas por región" que solo ve el director.
      const rMap = new Map<string, string>()
      for (const c of misContactos) {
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
  // La reprogramada cuenta en su nueva fecha (docs/METRICS.md §5 ter): fuera aquí, para que el embudo, la gráfica y las
  // tasas partan del mismo total.
  const monthAppointments = useMemo(
    () => personAppointments.filter((a) => !isRescheduled(a.status) && inPeriod(a.appointment_datetime, range)),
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

  // Cash Collected con la MISMA fuente que Dashboard y Unit Economics (MONEY §2): espejo de Stripe
  // como primario, cobros internos sin contraparte, dedup por referencia y devoluciones restadas.
  const cashDelPeriodo = useMemo(() => {
    const inputs = entradasCashDelPeriodo({
      collections: collections as unknown as CollectionRow[],
      stripePayments: stripePagos,
      scopedSaleIds: new Set(personSales.map((s) => s.id)),
      range,
      sinFiltroPersona: personId === 'all',
    })
    return canonicalCash(inputs.stripe, inputs.internal, [], inputs.devoluciones)
  }, [collections, stripePagos, personSales, range, personId])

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

    const cobrado = cashDelPeriodo.net

    const refunds = personSales.filter(
      (s) => inPeriod(s.sale_date, range) && REFUND_SALE_STATUSES.includes(s.status)
    ).length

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
      cobrado,
      refunds,
      seguimientos,
    }
  }, [monthAppointments, monthSales, cashDelPeriodo, personSales, range])

  // Tasas del periodo inmediatamente anterior, con la misma persona y la misma regla única
  // (buildPeriodFunnel). "Todo" no tiene periodo anterior: no se compara contra nada.
  const prevRange = useMemo(() => getPreviousPeriodRange(range), [range])
  const hayPeriodoAnterior = prevRange.from !== null && prevRange.to !== null
  const prevAppointments = useMemo(
    () =>
      hayPeriodoAnterior
        ? personAppointments.filter((a) => !isRescheduled(a.status) && inPeriod(a.appointment_datetime, prevRange))
        : [],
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
  const cashPrevio = useMemo(() => {
    if (!hayPeriodoAnterior) return null
    const inputs = entradasCashDelPeriodo({
      collections: collections as unknown as CollectionRow[],
      stripePayments: stripePagos,
      scopedSaleIds: new Set(personSales.map((s) => s.id)),
      range: prevRange,
      sinFiltroPersona: personId === 'all',
    })
    return canonicalCash(inputs.stripe, inputs.internal, [], inputs.devoluciones)
  }, [hayPeriodoAnterior, collections, stripePagos, personSales, prevRange, personId])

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
        previo && previo.valor !== null ? `antes ${formatearKpiVenta(def.formato, previo.valor)}` : undefined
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

  // ── EVOLUCIÓN: cualquier métrica, con el mismo periodo y persona que el resto de la pantalla ──
  const [trendMetric, setTrendMetric] = useState<MetricaEvolucion>('agendas')
  const filasPeriodo = useMemo(
    () => ({
      citas: monthAppointments,
      ventas: monthSales.filter(cuentaComoVenta),
      cobros: monthCollections,
      contactos: monthContacts,
    }),
    [monthAppointments, monthSales, monthCollections, monthContacts]
  )
  const evolucion = useMemo(
    () =>
      serieEvolucion(filasPeriodo, trendMetric, {
        desde: range.from ? toDateInputValue(range.from) : null,
        hasta: range.to ? toDateInputValue(range.to) : null,
      }),
    [filasPeriodo, trendMetric, range]
  )
  const totales = useMemo(() => medirTodo(filasPeriodo), [filasPeriodo])
  const totalesPrevios = useMemo(
    () =>
      hayPeriodoAnterior
        ? medirTodo({
            citas: prevAppointments,
            ventas: prevSales.filter(cuentaComoVenta),
            cobros: prevCollections,
            contactos: prevContacts,
          })
        : null,
    [hayPeriodoAnterior, prevAppointments, prevSales, prevCollections, prevContacts]
  )
  const metricaEvolucion = METRICAS_EVOLUCION[trendMetric]
  const esVolumen = (VOLUMENES as readonly string[]).includes(trendMetric)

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
  const pasos = pasosEmbudo({
    agendas: metrics.bookedSalesCalls,
    asistencias: metrics.liveSalesCalls,
    ofertas: metrics.offers,
    ventas: metrics.closes,
    motivoOfertas: metrics.cierre.motivoOfertas,
  })
  const kpi = Object.fromEntries(kpiVentaCards.map((c) => [c.key, c])) as Record<
    keyof KpisVenta,
    (typeof kpiVentaCards)[number]
  >
  /** Una fila por KPI del SOP, con su objetivo y el periodo anterior. */
  const filaKpi = (key: keyof KpisVenta) => {
    const { title, value, ayuda, description, target, deltaType, deltaSentiment, compareLabel } = kpi[key]
    return (
      <FilaTasa key={key} {...{ title, value, ayuda, description, target, deltaType, deltaSentiment, compareLabel }} />
    )
  }
  const previoDe = (actual: number, previo: number | null | undefined, formato: (n: number) => string) =>
    previo == null
      ? {}
      : {
          compareLabel: `antes ${formato(previo)}`,
          deltaType: actual > previo ? ('up' as const) : actual < previo ? ('down' as const) : ('neutral' as const),
          deltaSentiment:
            actual > previo ? ('positive' as const) : actual < previo ? ('negative' as const) : ('neutral' as const),
        }
  const totalRegiones = regionBreakdown.reduce((n, r) => n + r.count, 0)
  const verRegiones = myRole === 'director' && regionBreakdown.length > 0

  return (
    <div className="dashboard-surface space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Métricas de ventas</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Dónde se pierden las ventas y qué toca arreglar?</p>
        </div>
        <PeriodFilterBar
          enLinea
          preset={periodPreset}
          onPresetChange={setPeriodPreset}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
          members={soloLoSuyo ? undefined : people}
          member={personId}
          onMemberChange={setPersonId}
          hasActiveFilters={periodPreset !== DEFAULT_PERIOD || personId !== 'all'}
          onClear={() => {
            setPeriodPreset(DEFAULT_PERIOD)
            setPersonId('all')
            setCustomFrom('')
            setCustomTo('')
          }}
        />
      </div>

      {loading ? (
        <div className="space-y-5">
          <Skeleton className="h-32" />
          <Skeleton className="h-96" />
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
        <div className="dashboard-card p-10 text-center">
          <p className="text-base font-medium text-foreground">Todavía no hay agendas ni ventas</p>
          <p className="mt-1 text-sm text-muted-foreground">
            El embudo se llena solo cuando entra la primera agenda o se registra la primera venta.
          </p>
          <Link href={`/${tenant}/crm/agendas`} className="mt-4 inline-block text-sm font-medium underline">
            Ir a Agendas
          </Link>
        </div>
      ) : (
        <>
          <dl className="dashboard-card grid grid-cols-2 lg:grid-cols-4 [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+2)]:border-l lg:[&>*:nth-child(n+3)]:border-t-0">
            <Titular
              title="Facturación"
              value={sinDecimales(metrics.closedValue)}
              {...previoDe(metrics.closedValue, totalesPrevios?.facturacion, sinDecimales)}
            />
            <Titular
              title="Cierres"
              value={formatNumber(metrics.closes)}
              {...previoDe(metrics.closes, totalesPrevios?.ventas, formatNumber)}
            />
            <Titular
              title="Ticket medio"
              value={kpi.aov.value ?? '—'}
              target={kpi.aov.target}
              deltaType={kpi.aov.deltaType}
              deltaSentiment={kpi.aov.deltaSentiment}
              compareLabel={kpi.aov.compareLabel}
            />
            <Titular
              title="Cash Collected"
              value={sinDecimales(metrics.cobrado)}
              description="Incluye cuotas de ventas anteriores"
              {...previoDe(metrics.cobrado, cashPrevio?.net, sinDecimales)}
            />
          </dl>

          <EmbudoVentas pasos={pasos} resultado={metrics.resultado} />

          <section className="dashboard-card space-y-4 p-5 sm:p-6" aria-labelledby="evolucion">
            <div>
              <h2 id="evolucion" className="text-lg font-semibold">
                Evolución
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">Elige una métrica y mira hacia dónde va.</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-x-5" role="group" aria-label="Métrica de evolución comercial">
                {VOLUMENES.map((id) => (
                  <button
                    key={id}
                    aria-pressed={trendMetric === id}
                    onClick={() => setTrendMetric(id)}
                    className={`min-h-10 shrink-0 border-b-2 text-sm ${
                      trendMetric === id
                        ? 'border-brand-500 font-medium text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {METRICAS_EVOLUCION[id].nombre}
                  </button>
                ))}
              </div>
              <Select value={esVolumen ? '' : trendMetric} onValueChange={(v) => setTrendMetric(v as MetricaEvolucion)}>
                <SelectTrigger
                  aria-label="Ver la evolución de una tasa"
                  className={`h-10 shrink-0 bg-muted sm:w-64 ${esVolumen ? '' : 'border-brand-500'}`}
                >
                  <SelectValue placeholder="Ver una tasa" />
                </SelectTrigger>
                <SelectContent>
                  {TASAS_EVOLUCION.map((id) => (
                    <SelectItem key={id} value={id}>
                      {METRICAS_EVOLUCION[id].nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <TrendChart
              className="!border-0 !bg-transparent !bg-none !p-0 !shadow-none"
              title={`${metricaEvolucion.nombre} por ${evolucion.agrupacion}`}
              data={evolucion.puntos}
              total={totales[trendMetric]}
              previousTotal={totalesPrevios?.[trendMetric] ?? null}
              format={FORMATO_SERIE[metricaEvolucion.formato]}
              puntos={!esVolumen}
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

          <section className="dashboard-card p-5 sm:p-6" aria-labelledby="tasas-objetivos">
            <h2 id="tasas-objetivos" className="text-lg font-semibold text-foreground">
              Tasas y objetivos
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Cada tasa con su base{hayPeriodoAnterior ? ' y lo que marcaba el periodo anterior' : ''}.
            </p>
            <div className="mt-5 grid gap-x-10 gap-y-7 md:grid-cols-2">
              <GrupoTasas titulo="Antes de la llamada">
                {filaKpi('contact_rate')}
                {filaKpi('speed_to_lead')}
                {filaKpi('booking_rate')}
                <FilaTasa
                  title="Cancelación"
                  value={tasa(metrics.resultado.pctCancelacion)}
                  description={`${metrics.resultado.canceladas} de ${metrics.resultado.agendas} agendas`}
                  {...propsComparacion(metrics.resultado.pctCancelacion, prevMetrics?.pctCancelacion, 'menor_mejor')}
                />
              </GrupoTasas>
              <GrupoTasas titulo="En la llamada">
                <FilaTasa
                  title="Asistencia"
                  value={tasa(metrics.asistencia.valor)}
                  description={`${metrics.asistencia.asistidas} de ${metrics.asistencia.resueltas} que vinieron o faltaron`}
                  target={targetAsistencia}
                  {...propsComparacion(metrics.asistencia.valor, prevMetrics?.asistencia, 'mayor_mejor')}
                />
                <FilaTasa
                  title="No se presentan"
                  value={tasa(metrics.resultado.pctNoShow)}
                  description={`${metrics.resultado.noPresentadas} de ${metrics.resultado.resueltas} que vinieron o faltaron`}
                  {...propsComparacion(metrics.resultado.pctNoShow, prevMetrics?.pctNoShow, 'menor_mejor')}
                />
                {filaKpi('offers_made_pct')}
                <FilaTasa
                  title="Pendientes de resolver"
                  value={formatNumber(metrics.resultado.sinMarcar + metrics.resultado.porCelebrar)}
                  description={`${metrics.resultado.sinMarcar} sin marcar y ${metrics.resultado.porCelebrar} por celebrar`}
                />
                {tracking.seguimientos && (
                  <FilaTasa
                    title="Seguimientos"
                    value={formatNumber(metrics.seguimientos)}
                    description="Agendas marcadas en seguimiento"
                  />
                )}
              </GrupoTasas>
              <GrupoTasas titulo="Cierre">
                <FilaTasa
                  title="Cierre sobre asistidas"
                  value={tasa(metrics.cierre.sobreAsistidas)}
                  description={`${metrics.cierre.ventas} ventas de ${metrics.cierre.asistidas} asistidas`}
                  {...propsComparacion(metrics.cierre.sobreAsistidas, prevMetrics?.cierreAsistidas, 'mayor_mejor')}
                />
                <FilaTasa
                  title="Cierre sobre agendas"
                  value={tasa(metrics.cierre.sobreAgendas)}
                  description={`${metrics.cierre.ventas} ventas de ${metrics.cierre.agendasTotales} agendas ya pasadas, canceladas incluidas`}
                  {...propsComparacion(metrics.cierre.sobreAgendas, prevMetrics?.cierreAgendas, 'mayor_mejor')}
                />
                <FilaTasa
                  title="Cierre sobre ofertas"
                  value={tasa(metrics.cierre.sobreOfertas)}
                  description={
                    metrics.cierre.motivoOfertas ??
                    `${metrics.cierre.ventas} ventas de ${metrics.cierre.ofertas} ofertas`
                  }
                  {...propsComparacion(metrics.cierre.sobreOfertas, prevMetrics?.cierreOfertas, 'mayor_mejor')}
                />
                <FilaTasa
                  title="Pipeline cerrado"
                  value={tasa(cierrePipeline)}
                  description={
                    tracking.pipe
                      ? `${sinDecimales(metrics.closedValue)} vendidos con ${sinDecimales(metrics.pipeValue)} en citas activas`
                      : 'Ninguna cita tiene puesto su valor.'
                  }
                  {...propsComparacion(cierrePipeline, prevMetrics?.pipelineRate, 'mayor_mejor')}
                />
              </GrupoTasas>
              <GrupoTasas titulo="Dinero">
                {filaKpi('pif_rate')}
                {filaKpi('cash_collection_ratio')}
                {tracking.pipe && (
                  <FilaTasa
                    title="Pipeline activo"
                    value={sinDecimales(metrics.pipeValue)}
                    description="Valor de las citas activas"
                  />
                )}
                {tracking.depositos && (
                  <FilaTasa
                    title="Depósitos"
                    value={formatNumber(metrics.deposits)}
                    description="Llamadas que acabaron en depósito"
                  />
                )}
                {tracking.refunds && (
                  <FilaTasa
                    title="Devoluciones"
                    value={formatNumber(metrics.refunds)}
                    description="Ventas del periodo devueltas, enteras o en parte"
                  />
                )}
              </GrupoTasas>
            </div>
          </section>

          {teamComparison.length > 0 && (
            <section className="dashboard-card overflow-hidden" aria-labelledby="equipo">
              <div className="p-5 sm:px-6">
                <h2 id="equipo" className="text-lg font-semibold text-foreground">
                  Equipo
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Una agenda cuenta para su setter y para su closer: las filas no se suman.
                  {metrics.cierre.ventasSinCita > 0
                    ? ` ${metrics.cierre.ventasSinCita} de ${metrics.cierre.ventas} ventas no tienen la cita enlazada.`
                    : ''}
                </p>
              </div>
              <div className="overflow-x-auto border-t border-border">
                <table data-fija className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground">
                      <th className="px-5 py-3 text-left font-medium sm:pl-6">Persona</th>
                      <th className="px-3 py-3 text-right font-medium">Agendas</th>
                      <th className="px-3 py-3 text-right font-medium">Asistencias</th>
                      <th className="px-3 py-3 text-right font-medium">Faltaron</th>
                      <th className="px-3 py-3 text-right font-medium">Asistencia</th>
                      <th className="px-3 py-3 text-right font-medium">Cierres</th>
                      <th className="px-3 py-3 text-right font-medium">Cierre sobre asistidas</th>
                      <th className="px-5 py-3 text-right font-medium sm:pr-6">Facturación</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {teamComparison.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 last:border-0">
                        <td className="px-5 py-3 font-medium text-foreground sm:pl-6">{r.name}</td>
                        <td className="px-3 py-3 text-right">{formatNumber(r.bookedSC)}</td>
                        <td className="px-3 py-3 text-right">{formatNumber(r.liveSC)}</td>
                        <td className="px-3 py-3 text-right">{formatNumber(r.noShows)}</td>
                        <td
                          className={`px-3 py-3 text-right ${COLOR_TASA[estadoAsistencia(r.asistencia.valor, tipoNegocio)]}`}
                        >
                          {tasa(r.asistencia.valor)}
                          <span className="block text-xs text-muted-foreground">
                            {r.asistencia.asistidas} de {r.asistencia.resueltas}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right">{formatNumber(r.closes)}</td>
                        <td className="px-3 py-3 text-right">
                          {tasa(r.cierre.sobreAsistidas)}
                          <span className="block text-xs text-muted-foreground">
                            {r.cierre.ventas} de {r.cierre.asistidas}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-medium sm:pr-6">{sinDecimales(r.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className={`grid gap-5 ${verRegiones ? 'lg:grid-cols-2' : ''}`}>
            <section className="dashboard-card p-5 sm:p-6" aria-labelledby="ventas-fuente">
              <h2 id="ventas-fuente" className="text-lg font-semibold text-foreground">
                De dónde vienen las ventas
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Según la agenda que originó cada venta. Sin agenda enlazada, «Directo/Sin UTM».
              </p>
              {salesBySource.length === 0 ? (
                <p className="mt-5 text-sm text-muted-foreground">Sin ventas en este periodo.</p>
              ) : (
                <ul className="mt-5 space-y-4">
                  {salesBySource.map((r) => (
                    <FilaBarra
                      key={r.label}
                      nombre={r.label}
                      cifra={sinDecimales(r.revenue)}
                      nota={`${formatNumber(r.count)} ${r.count === 1 ? 'venta' : 'ventas'} · ${pct(r.revenue, metrics.closedValue)}`}
                      largo={metrics.closedValue > 0 ? (r.revenue / metrics.closedValue) * 100 : 0}
                    />
                  ))}
                </ul>
              )}
            </section>

            {/* Solo director: petición explícita de privacidad de este dato. */}
            {verRegiones && (
              <section className="dashboard-card p-5 sm:p-6" aria-labelledby="agendas-region">
                <h2 id="agendas-region" className="text-lg font-semibold text-foreground">
                  Agendas por región
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Por el prefijo del teléfono; sin prefijo, «Otro». Solo lo ves tú.
                </p>
                <ul className="mt-5 space-y-4">
                  {regionBreakdown.map((r) => (
                    <FilaBarra
                      key={r.region}
                      nombre={r.region}
                      cifra={formatNumber(r.count)}
                      nota={pct(r.count, totalRegiones)}
                      largo={(r.count / totalRegiones) * 100}
                    />
                  ))}
                </ul>
              </section>
            )}
          </div>
        </>
      )}

      {/* Respuestas del formulario de cualificación: lectura de cierre de venta, no vista general del negocio. */}
      <QualificationInsights
        desde={range.from ? range.from.toISOString() : null}
        hasta={range.to ? range.to.toISOString() : null}
        personId={personId !== 'all' ? personId : soloLoSuyo ? sesion.userId : null}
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
