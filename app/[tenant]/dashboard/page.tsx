'use client'

import { useDeferredValue, useEffect, useMemo, useState, useCallback } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import Link from 'next/link'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { leerTodas } from '@/lib/supabase/paginate'
import { interpretarRespuestaFuturas, type FilaFutura } from '@/lib/commissions/future-response'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { anexarPrivados } from '@/lib/user-private'
import { mensajeDeCarga, primerError } from '@/lib/supabase/resultado'
import { KPICard } from '@/components/os/DashboardKPICard'
import { VozClienteDashboard } from '@/components/insights/VozCliente'
import { TeamRanking } from '@/components/os/TeamRanking'
import { AttributionTable } from '@/components/os/AttributionTable'
import { KaizenWidget } from '@/components/os/KaizenWidget'
import { DailyQuoteWidget } from '@/components/os/DailyQuoteWidget'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { FunnelStrip } from '@/components/os/FunnelStrip'
import { MarketingEfficiencyCard } from '@/components/os/MarketingEfficiencyCard'
import {
  DEFAULT_PERIOD,
  PERIOD_LABELS,
  getPeriodRange,
  getPreviousPeriodRange,
  inPeriod,
  toDateInputValue,
  type PeriodPreset,
} from '@/lib/filters/period'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import ColaboradorDashboard from '@/components/collaborators/ColaboradorDashboard'
import { InicioSetter } from '@/components/dashboard/InicioSetter'
import MiDia from '@/components/dashboard/MiDia'
import MisAgendas from '@/components/dashboard/MisAgendas'
import { SaludTracking } from '@/components/dashboard/SaludTracking'
import { ResumenEscalado } from '@/components/dashboard/ResumenEscalado'
import { unirVistas } from '@/lib/dashboard/vistas'
import { addDaysYmd, businessToday, businessYm } from '@/lib/dates/business'
import { EmpiezaAqui } from '@/components/formacion/EmpiezaAqui'
import { promedioPrimerPago } from '@/lib/finance/nuevo-vs-recurrente'
import { canonicalCash, serieCanonicaCash, type StripePaymentRow } from '@/lib/canonical/cash'
import { resolverScopeColaborador, type ScopeColaborador } from '@/lib/collaborators/scope'
import { useTenantId } from '@/lib/tenant-context'
import { Target as TargetIcon, Bookmark, Save, Trash2 } from 'lucide-react'
import {
  monthLabel,
  periodKpis,
  financialTrend,
  pctDelta,
  teamRanking,
  attributionBySource,
  targetCurrentValue,
  cuentaComoVenta,
  funnelBySource,
  funnelByCampaignAndAd,
  aggregateFunnel,
  leadDate,
  type SaleRow,
  type CollectionRow,
  type AttributionRow,
  type UserRow,
  type AppointmentRow,
} from '@/lib/analytics'
import { collectMetaAttributionSignals, trocearSenales, type MetaAttributionCatalog } from '@/lib/meta/ad-attribution'
import { agendasPorPersona, ventasPorColaborador } from '@/lib/analytics-agendas'
import { AgendasPorPersona, type PersonaTab } from '@/components/os/AgendasPorPersona'
import { CampaignAdAttributionTable } from '@/components/os/CampaignAdAttributionTable'
import { canonicalizeAppointments, canonicalizeLeads } from '@/lib/canonical/dedup'
import { formatCurrency } from '@/lib/utils'
import type { SavedDashboardView } from '@/lib/types/database'
import { useSesion, useTenant } from '@/lib/tenant-context'

const SalesChart = dynamic(() => import('@/components/os/SalesChart').then((m) => ({ default: m.SalesChart })), {
  ssr: false,
  loading: () => <Skeleton className="h-64" />,
})

type TargetRow = {
  id: string
  name: string
  metric_key: string
  scope_type: string
  scope_user_id: string | null
  period_type: string | null
  period_start: string
  period_end: string
  target_value: number | string
}

type RoleUser = UserRow & { roles?: { key?: string } | null }

type DashboardFilters = {
  periodPreset: PeriodPreset
  customFrom: string
  customTo: string
  role: string
  member: string
}

const DEFAULT_FILTERS: DashboardFilters = {
  periodPreset: DEFAULT_PERIOD,
  customFrom: '',
  customTo: '',
  role: 'all',
  member: 'all',
}

// Roles por los que se puede filtrar en el dashboard (dimensiones de ventas/agendas).
const FILTER_ROLES = [
  { key: 'closer', label: 'Closer' },
  { key: 'setter', label: 'Setter' },
  { key: 'cold_caller', label: 'Cold caller' },
  { key: 'affiliate', label: 'Colaborador' },
]

// GATE del dashboard (§16, §23-25): resuelve el scope de colaborador UNA VEZ y decide qué modo
// del MISMO /dashboard renderizar. Va en un componente aparte —un early-return dentro del cuerpo
// del equipo rompería el orden de sus hooks— y evita un portal aparte: misma ruta, mismo login.
// La ruta /commissions/future contesta { ok: true, rows } con 200 y { error } con 500: el 500
// LLEGA por .then((r) => r.json()). Mirar solo `d?.rows` codifica el fallo como vacío (cero falso):
// la interpretación del contrato vive en lib/commissions/future-response.ts, compartida por los
// tres consumidores y por la carga inicial y el reintento del aviso.

export default function DashboardPage() {
  const sesion = useSesion()
  const tenantId = useTenantId()

  const [colaboradorScope, setColaboradorScope] = useState<ScopeColaborador | null>(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      if (!sesion || !tenantId) return
      const s = await resolverScopeColaborador(createClient(), sesion.userId, tenantId)
      if (vivo) setColaboradorScope(s)
    })()
    return () => {
      vivo = false
    }
  }, [sesion, tenantId])

  // DASHBOARD DEL COLABORADOR (§23-25): sus KPIs acotados a su scope con las mismas
  // definiciones canónicas y el mismo filtro de periodo global que el equipo.
  if (sesion && colaboradorScope?.tipo === 'collaborator') {
    return <ColaboradorDashboard sesion={sesion} scope={colaboradorScope} />
  }
  // La setter ve lo suyo: conversaciones, agendas y dinero. Ni campañas ni cifras del equipo.
  if (sesion?.rol === 'setter' && !sesion.isSuperAdmin) return <InicioSetter sesion={sesion} />
  return <DashboardEquipo />
}

function DashboardEquipo() {
  const tenantId = useTenantId()
  const tenant = useTenant()
  // La sesión que el layout ya resolvió: evita repetir auth.getUser() + from('users') en esta pantalla.
  const sesion = useSesion()

  const [loading, setLoading] = useState(true)
  // Un fallo de lectura NO se pinta como 0 €: ver lib/supabase/resultado.ts.
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [userName, setUserName] = useState('')
  const [userId, setUserId] = useState<string | null>(null)
  const [myRoleKey, setMyRoleKey] = useState<AppRole | ''>('')
  const [sales, setSales] = useState<SaleRow[]>([])
  const [stripePayments, setStripePayments] = useState<StripePaymentRow[]>([])
  const [collections, setCollections] = useState<CollectionRow[]>([])
  const [commissions, setCommissions] = useState<
    { user_id: string; sale_id: string | null; commission_amount: number | string; direction: string; status: string }[]
  >([])
  // UN ERROR DE CARGA NO ES UN ESTADO VACÍO: si /commissions/future falla, la KPI «Comisión futura»
  // y el desglose mes a mes no pintan 0 (parecería que no hay nada por cobrar): se anuncia
  // «fuente ilegible + reintentar» (regla #272; S1 §6.8 P1 en el dual de la página de comisiones).
  const [futureError, setFutureError] = useState<string | null>(null)
  const [futureCommissions, setFutureCommissions] = useState<FilaFutura[]>([])
  const [users, setUsers] = useState<UserRow[]>([])
  const [roleUsers, setRoleUsers] = useState<RoleUser[]>([])
  const [contacts, setContacts] = useState<
    {
      id: string
      email: string | null
      phone: string | null
      created_at: string | null
      first_seen_at: string | null
      first_contact_at: string | null
      lead_status: string | null
    }[]
  >([])
  const [attributions, setAttributions] = useState<AttributionRow[]>([])
  const [metaCatalog, setMetaCatalog] = useState<MetaAttributionCatalog>({ campaigns: [], ads: [] })
  const [appointments, setAppointments] = useState<(AppointmentRow & { id: string })[]>([])
  const [targets, setTargets] = useState<TargetRow[]>([])
  // Perfiles de colaborador activos de la subcuenta (para el tab Colaboradores de agendas/ventas).
  const [collabProfiles, setCollabProfiles] = useState<{ id: string; name: string }[]>([])
  const [personaTab, setPersonaTab] = useState<PersonaTab>('closer')
  const [ym, setYm] = useState(businessYm())

  // --- Eficiencia de marketing (gasto real de Meta Ads del periodo, vía campaign_daily) ---
  // null = todavía sin sincronizar/gasto en el periodo; false en adSpendAllowed = el rol de este
  // usuario no tiene acceso a esos datos (el bloque simplemente no se muestra, no tiene sentido
  // mostrarle a un closer un CTA para conectar Meta Ads).
  const [adSpend, setAdSpend] = useState<number | null>(null)
  const [adSpendAllowed, setAdSpendAllowed] = useState(true)
  const [adSpendLoading, setAdSpendLoading] = useState(true)

  // --- Filtros ---
  const [role, setRole] = useState('all')

  // --- Filtro unificado de periodo + persona (barra superior) ---
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(DEFAULT_FILTERS.periodPreset)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [member, setMember] = useState('all')
  // Si el usuario tiene visibilidad "solo sus datos" (data_scope='own' y no es liderazgo), se fija
  // el filtro a sí mismo y no puede cambiarlo: el dashboard muestra únicamente lo suyo.
  const [selfScoped, setSelfScoped] = useState(false)
  // Fijo del usuario logueado + regla de desbloqueo (ventas mínimas del mes).
  const [myBaseSalary, setMyBaseSalary] = useState(0)
  const [myFijoUnlockType, setMyFijoUnlockType] = useState<'sales' | 'revenue'>('sales')
  const [myFijoMinSales, setMyFijoMinSales] = useState(0)
  const [myFijoMinRevenue, setMyFijoMinRevenue] = useState(0)

  // --- Vistas guardadas ---
  const [savedViews, setSavedViews] = useState<SavedDashboardView[]>([])
  const [selectedViewId, setSelectedViewId] = useState('')
  const [savingView, setSavingView] = useState(false)

  useEffect(() => {
    let mounted = true
    const cancelar = new AbortController()
    async function load() {
      setLoading(true)
      const supabase = createClient()

      // LA CASCADA QUE SE ELIMINA. Aquí había tres viajes de red EN SERIE antes de pedir un solo dato
      // del dashboard: `auth.getUser()`, luego `users` para el scoping, y luego `users` OTRA VEZ para las
      // columnas del fijo. Los tres releían algo que app/[tenant]/layout.tsx acababa de traer con
      // `select('*, roles(key, name)')` para decidir si dejar entrar a esta pantalla.
      //
      // Las dos consultas a `users` estaban separadas porque las columnas del fijo podían no existir si
      // su migración no había corrido. Con `select('*')` del layout eso deja de ser un problema: si la
      // columna no existe, simplemente no viene en el objeto, y los `?? 0` de abajo ya lo cubren.
      if (!sesion || !mounted) return
      setUserId(sesion.userId)

      // Sueldo y fijo propios: viven en `user_private` (la propia persona sí puede leer su fila).
      const [userConPrivados] = await anexarPrivados(supabase, [sesion.user as { id: string }])
      const userData = userConPrivados as {
        full_name?: string
        data_scope?: string
        base_salary?: number | null
        fijo_unlock_type?: string | null
        fijo_min_sales?: number | null
        fijo_min_revenue?: number | null
        roles?: { key?: string } | null
      }
      setUserName(userData.full_name ?? '')
      setMyBaseSalary(Number(userData.base_salary ?? 0))
      const rk = (userData.roles?.key ?? '') as AppRole
      setMyRoleKey(rk)
      // El setter siempre trabaja con su propio alcance, aunque su usuario tenga data_scope='team'.
      if (rk === 'setter' || (!isLeadership(rk) && userData.data_scope === 'own')) {
        setSelfScoped(true)
        setMember(sesion.userId)
      }
      setMyFijoUnlockType((userData.fijo_unlock_type as 'sales' | 'revenue') ?? 'sales')
      setMyFijoMinSales(Number(userData.fijo_min_sales ?? 0))
      setMyFijoMinRevenue(Number(userData.fijo_min_revenue ?? 0))

      const [
        salesRes,
        collRes,
        usersRes,
        roleUsersRes,
        contactsRes,
        attrRes,
        apptRes,
        targetsRes,
        viewsRes,
        commRes,
        collabRes,
        stripeRes,
      ] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('sales')
            // reservation_completed_at + payment_plans(method): sin ellos una reserva abierta es
            // indistinguible de una venta y vuelve a contarse como facturación (MONEY D8, F03).
            .select(
              'id, gross_amount, status, sale_date, closer_id, setter_id, affiliate_id, contact_id, product_id, reservation_completed_at, payment_plans(method, number_of_payments)'
            )
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('collections')
            .select('id, sale_id, gross_amount, collected_at, status, payment_reference')
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        supabase
          .from('users')
          .select('id, full_name, tenant_members!inner(tenant_id)')
          .eq('tenant_members.tenant_id', tenantId)
          .abortSignal(cancelar.signal),
        supabase
          .from('users')
          .select('id, full_name, roles(key), tenant_members!inner(tenant_id)')
          .eq('tenant_members.tenant_id', tenantId)
          .abortSignal(cancelar.signal)
          .eq('is_active', true),
        leerTodas(() =>
          supabase
            .from('contacts')
            .select('id, email, phone, created_at, first_seen_at, first_contact_at, lead_status')
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('contact_attributions')
            .select('contact_id, source, utm_source, utm_campaign, utm_content, is_primary, collaborator_id')
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('appointments')
            .select(
              'id, appointment_datetime, status, setter_id, closer_id, cold_caller_id, affiliate_id, contact_id, offered'
            )
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        supabase
          .from('targets')
          .select(
            'id, name, metric_key, scope_type, scope_user_id, period_type, period_start, period_end, target_value'
          )
          .eq('tenant_id', tenantId)
          .abortSignal(cancelar.signal)
          .eq('is_active', true)
          .eq('scope_type', 'company'),
        supabase
          .from('saved_dashboard_views')
          .select('*')
          .eq('tenant_id', tenantId)
          .abortSignal(cancelar.signal)
          .or(`user_id.eq.${sesion.userId},scope.eq.shared`),
        leerTodas(() =>
          supabase
            .from('commissions')
            .select('user_id, sale_id, commission_amount, direction, status')
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('id')
        ),
        // Perfiles de colaborador de la subcuenta seleccionada: nombres del tab Colaboradores.
        supabase
          .from('collaborator_profiles')
          .select('id, name, status')
          .eq('tenant_id', tenantId)
          .abortSignal(cancelar.signal)
          .eq('status', 'active'),
        leerTodas(() =>
          supabase
            .from('stripe_payments')
            .select(
              'payment_id, charge_id, amount, refunded_amount, refunded_at, currency, fx_rate_to_eur, status, paid_at, customer_email'
            )
            .eq('tenant_id', tenantId)
            .abortSignal(cancelar.signal)
            .order('payment_id')
        ),
      ])

      if (!mounted) return
      const fallo = primerError(
        salesRes,
        collRes,
        usersRes,
        contactsRes,
        attrRes,
        apptRes,
        targetsRes,
        commRes,
        stripeRes
      )
      setErrorCarga(fallo ? mensajeDeCarga('los datos del panel', fallo) : null)
      // El embed de payment_plans llega anidado: se aplana aquí para que el predicado de venta
      // (cuentaComoVenta) pueda ver si la fila es una reserva todavía abierta.
      setSales(((salesRes.data || []) as SaleRow[]).map((v) => ({ ...v, payment_plan_method: metodoDePlan(v) })))
      setCollections(collRes.data || [])
      setStripePayments((stripeRes.data || []) as StripePaymentRow[])
      setUsers(usersRes.data || [])
      setRoleUsers((roleUsersRes.data as RoleUser[] | null) || [])
      setContacts(
        (contactsRes.data as {
          id: string
          email: string | null
          phone: string | null
          created_at: string | null
          first_seen_at: string | null
          first_contact_at: string | null
          lead_status: string | null
        }[]) || []
      )
      setAttributions(attrRes.data || [])
      // Nombres reales de campaña/anuncio para CampaignAdAttributionTable: no bloquea el resto del
      // panel (mismo criterio que el gasto de Meta, más abajo) — si falla, la tabla queda con los
      // leads/ventas igual pero sin nombre resuelto, nunca inventa uno.
      void (async () => {
        const signals = collectMetaAttributionSignals(attrRes.data || [])
        if (!signals.campaignExternalIds.length && !signals.campaignInternalIds.length && !signals.adExternalIds.length)
          return
        try {
          // La ruta admite como mucho 300 IDs por tipo: un histórico largo se pide en bloques.
          const respuestas = await Promise.all(
            trocearSenales(signals).map(async (bloque) => {
              const r = await fetch(`/api/${tenant}/evergreen/appointments/attribution-catalog`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bloque),
                signal: cancelar.signal,
              })
              if (!r.ok) return null
              return (await r.json().catch(() => ({}))) as Partial<MetaAttributionCatalog>
            })
          )
          if (!mounted) return
          const campanas = new Map<string, MetaAttributionCatalog['campaigns'][number]>()
          const anuncios = new Map<string, MetaAttributionCatalog['ads'][number]>()
          for (const data of respuestas) {
            for (const c of data?.campaigns ?? []) campanas.set(c.id, c)
            for (const ad of data?.ads ?? []) anuncios.set(ad.external_id, ad)
          }
          setMetaCatalog({ campaigns: [...campanas.values()], ads: [...anuncios.values()] })
        } catch {
          /* sin catálogo resuelto: la tabla sigue mostrando leads/ventas con el aviso de "no identificado" */
        }
      })()
      const appointmentRows = apptRes.data || []
      const appointmentsById = new Map(appointmentRows.map((a) => [a.id, a]))
      setAppointments(
        canonicalizeAppointments(
          appointmentRows.map((a) => ({
            ...a,
            contact_id: a.contact_id ?? null,
            scheduled_at: a.appointment_datetime,
            calendly_event_id: null,
            calendar_event_id: null,
          }))
        ).appointments.map((a) => appointmentsById.get(a.appointmentId)!)
      )
      setTargets(targetsRes.data || [])
      setSavedViews((prev) => unirVistas((viewsRes.data as SavedDashboardView[] | null) ?? [], prev, tenantId))
      setCommissions(commRes.data || [])
      setCollabProfiles((collabRes.data as { id: string; name: string; status: string }[] | null) || [])
      setLoading(false)

      // Comisiones futuras (esperadas, por cobrar) — endpoint server-side (respeta visibilidad por rol)
      fetch(`/api/${tenant}/evergreen/commissions/future`, { signal: cancelar.signal })
        .then((r) => r.json())
        .then((d) => {
          const res = interpretarRespuestaFuturas(d)
          if (!mounted) return
          if ('rows' in res) {
            setFutureCommissions(res.rows)
            setFutureError(null)
          } else {
            setFutureError(res.error)
          }
        })
        .catch(() => {
          if (mounted) setFutureError('no se pudo contactar con el servidor')
        })
    }
    load()
    return () => {
      mounted = false
      cancelar.abort()
    }
  }, [tenant, tenantId, sesion])

  // Reintento manual del aviso de fuente ilegible (mismo criterio que home/P&L #272).
  const reintentarFuturas = useCallback(() => {
    setFutureError(null)
    fetch(`/api/${tenant}/evergreen/commissions/future`)
      .then((r) => r.json())
      .then((d) => {
        const res = interpretarRespuestaFuturas(d)
        if ('rows' in res) {
          setFutureCommissions(res.rows)
        } else {
          setFutureError(res.error)
        }
      })
      .catch(() => setFutureError('no se pudo contactar con el servidor'))
  }, [tenant])

  // Meses para el selector: últimos 12 (más reciente primero)
  // Personas del rol elegido (para el selector de usuario del filtro de arriba).
  const membersForRole = useMemo(() => {
    if (role === 'all') return users
    return roleUsers.filter((u) => u.roles?.key === role).map((u) => ({ id: u.id, full_name: u.full_name }))
  }, [role, roleUsers, users])

  // --- Rango del filtro unificado de periodo ---
  const periodoActual = useMemo(() => ({ periodPreset, customFrom, customTo }), [periodPreset, customFrom, customTo])
  const periodoDiferido = useDeferredValue(periodoActual)
  const range = useMemo(
    () => getPeriodRange(periodoDiferido.periodPreset, periodoDiferido.customFrom, periodoDiferido.customTo),
    [periodoDiferido.periodPreset, periodoDiferido.customFrom, periodoDiferido.customTo]
  )
  const previousRange = useMemo(() => getPreviousPeriodRange(range), [range])

  // El mes de las tarjetas KPI (este mes vs anterior) sigue al periodo elegido.
  useEffect(() => {
    if (range.from) setYm(businessYm(range.from))
  }, [range])

  // Gasto real de Meta Ads del periodo activo (campaign_daily, no el acumulado histórico de
  // Unit Economics) — mismo endpoint que ya usa Marketing › Adquisición › Campañas.
  useEffect(() => {
    let active = true
    setAdSpendLoading(true)
    const query = new URLSearchParams()
    if (range.from) query.set('from', toDateInputValue(range.from))
    if (range.to) query.set('to', toDateInputValue(range.to))
    fetch(`/api/${tenant}/evergreen/meta/spend-range?${query}`)
      .then(async (r) => {
        if (!active) return
        if (r.status === 403) {
          setAdSpendAllowed(false)
          return
        }
        const j = await r.json().catch(() => ({}))
        const byCampaign = (j.byCampaign ?? {}) as Record<string, { spend: number }>
        const rows = Object.values(byCampaign)
        setAdSpend(rows.length > 0 ? rows.reduce((sum, c) => sum + Number(c.spend || 0), 0) : null)
      })
      .catch(() => {
        if (active) setAdSpend(null)
      })
      .finally(() => {
        if (active) setAdSpendLoading(false)
      })
    return () => {
      active = false
    }
  }, [tenant, range])

  // Coincidencia por rol+persona. Si no hay persona elegida (member='all') no filtra por equipo.
  const saleMatches = useCallback(
    (s: SaleRow) => {
      if (member === 'all') return true
      if (role === 'closer') return s.closer_id === member
      if (role === 'setter' || role === 'cold_caller') return s.setter_id === member // cold callers cobran como setter en ventas
      const affId = (s as { affiliate_id?: string | null }).affiliate_id
      if (role === 'affiliate') return affId === member
      return s.closer_id === member || s.setter_id === member || affId === member
    },
    [member, role]
  )

  const apptMatches = useCallback(
    (a: AppointmentRow) => {
      if (member === 'all') return true
      if (role === 'closer') return a.closer_id === member
      if (role === 'setter') return a.setter_id === member
      if (role === 'cold_caller') return (a as { cold_caller_id?: string | null }).cold_caller_id === member
      if (role === 'affiliate') return (a as { affiliate_id?: string | null }).affiliate_id === member
      return a.setter_id === member || a.closer_id === member
    },
    [member, role]
  )

  // --- Datos filtrados en cliente (periodo + rol/persona unificados en el filtro de arriba) ---
  const filteredSales = useMemo(() => {
    return sales.filter((s) => saleMatches(s) && inPeriod(s.sale_date, range))
  }, [sales, saleMatches, range])

  const scopedSaleIds = useMemo(() => new Set(sales.filter(saleMatches).map((sale) => sale.id)), [sales, saleMatches])
  const filteredSaleIds = useMemo(() => new Set(filteredSales.map((s) => s.id)), [filteredSales])

  const filteredCollections = useMemo(() => {
    // Sin atajo para 'all': inPeriod ya trata el rango abierto (from/to null) como "todo", y así
    // TODA métrica pasa por el mismo camino — una colección huérfana (venta borrada) no se cuela.
    return collections.filter((c) => scopedSaleIds.has(c.sale_id) && inPeriod(c.collected_at, range))
  }, [collections, scopedSaleIds, range])

  const filteredAppointments = useMemo(() => {
    // Agendas incluye todos los estados; cancelaciones se desglosan aparte, como en Negocio.
    return appointments.filter((a) => apptMatches(a) && inPeriod(a.appointment_datetime, range))
  }, [appointments, apptMatches, range])

  const cashInputs = (targetRange: typeof range) => {
    const internal = collections
      .filter((c) => inPeriod(c.collected_at, targetRange) && (member === 'all' || scopedSaleIds.has(c.sale_id)))
      .map((c) => ({
        id: c.id!,
        payment_reference: c.payment_reference ?? null,
        gross_amount: Number(c.gross_amount),
        status: c.status,
        collected_at: c.collected_at,
      }))
    const references = new Set(internal.map((c) => c.payment_reference).filter(Boolean))
    const delMiembro = (p: StripePaymentRow) =>
      member === 'all' || references.has(p.payment_id) || (!!p.charge_id && references.has(p.charge_id))
    const stripe = stripePayments.filter((p) => inPeriod(p.paid_at, targetRange) && delMiembro(p))
    // Devoluciones que OCURRIERON en el periodo (MONEY D5), aunque su cobro sea de otro mes.
    const devoluciones = stripePayments.filter(
      (p) => !!p.refunded_at && inPeriod(p.refunded_at, targetRange) && delMiembro(p)
    )
    return { internal, stripe, devoluciones }
  }
  const currentCashInputs = cashInputs(range)
  const currentCash = canonicalCash(
    currentCashInputs.stripe,
    currentCashInputs.internal,
    [],
    currentCashInputs.devoluciones
  )
  const curBase = periodKpis(filteredSales, filteredCollections)
  const cur = {
    ...curBase,
    cash: currentCash.net,
    avgCash: promedioPrimerPago(
      filteredSales.filter(cuentaComoVenta).map((s) => s.id),
      collections,
      range.to?.toLocaleDateString('sv-SE')
    ).promedio,
  }
  const previousSales = useMemo(
    () => sales.filter((sale) => saleMatches(sale) && inPeriod(sale.sale_date, previousRange)),
    [sales, saleMatches, previousRange]
  )
  const previousCollections = useMemo(
    () => collections.filter((row) => scopedSaleIds.has(row.sale_id) && inPeriod(row.collected_at, previousRange)),
    [collections, scopedSaleIds, previousRange]
  )
  const previousCashInputs = cashInputs(previousRange)
  const previousCash = canonicalCash(
    previousCashInputs.stripe,
    previousCashInputs.internal,
    [],
    previousCashInputs.devoluciones
  )
  const prevBase = periodKpis(previousSales, previousCollections)
  const prev = {
    ...prevBase,
    cash: previousCash.net,
    avgCash: promedioPrimerPago(
      previousSales.filter(cuentaComoVenta).map((s) => s.id),
      collections,
      previousRange.to?.toLocaleDateString('sv-SE')
    ).promedio,
  }
  const trend = financialTrend(
    filteredSales,
    filteredCollections,
    range,
    new Map(
      serieCanonicaCash(
        currentCashInputs.stripe,
        currentCashInputs.internal,
        [],
        'dia',
        currentCashInputs.devoluciones
      ).map((p) => [p.cubo, p.neto])
    )
  )
  const series = trend.points.map(({ date, amount }) => ({ date, amount }))
  const cashSeries = trend.points.map(({ date, cash }) => ({ date, cash }))
  // NUEVO vs RECURRENTE (definición canónica de lib/finance/nuevo-vs-recurrente):
  // cuánto del cash del mes es primer cobro de ventas nuevas y cuánto son cuotas de
  // ventas de meses pasados (el MRR que sostiene el negocio).
  // roleUsers trae el rol real (roles(key)); necesario para no mezclar puestos en el ranking.
  const usersWithRole = useMemo(
    () => roleUsers.map((u) => ({ id: u.id, full_name: u.full_name, role: u.roles?.key ?? null })),
    [roleUsers]
  )
  const closers = useMemo(
    () => teamRanking(filteredSales, filteredCollections, usersWithRole, 'closer'),
    [filteredSales, filteredCollections, usersWithRole]
  )
  const setters = useMemo(
    () => teamRanking(filteredSales, filteredCollections, usersWithRole, 'setter'),
    [filteredSales, filteredCollections, usersWithRole]
  )
  const canonicalLeads = useMemo(
    () => canonicalizeLeads(contacts.map((c) => ({ ...c, created_at: leadDate(c) }))).leads,
    [contacts]
  )
  const filteredContactIds = useMemo(
    () => canonicalLeads.filter((c) => inPeriod(c.createdAt, range)).map((c) => c.leadId),
    [canonicalLeads, range]
  )
  // Nombres legibles de colaboradores para la etiqueta de fuente: los contactos con atribución
  // estructurada se pintan como «Colaboradora: <nombre>» en las tablas de atribución, no como el
  // canal crudo del enlace que usaron (igual que los rankings por persona).
  const nombresColaboradora = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of collabProfiles) m.set(p.id, p.name)
    return m
  }, [collabProfiles])
  const attribution = useMemo(() => {
    const aliases = new Map(canonicalLeads.flatMap((c) => c.members.map((m) => [m.id, c.leadId] as const)))
    return attributionBySource(
      filteredContactIds,
      attributions.map((a) => ({ ...a, contact_id: aliases.get(a.contact_id) ?? a.contact_id })),
      filteredSales.map((s) => ({ ...s, contact_id: aliases.get(s.contact_id ?? '') ?? s.contact_id })),
      { nombresColaboradora }
    )
  }, [canonicalLeads, filteredContactIds, attributions, filteredSales, nombresColaboradora])

  // Mismo dato que la tabla de arriba, un nivel más abajo: no solo el canal, la campaña y el
  // anuncio EXACTOS (resueltos contra el catálogo real sincronizado de Meta, con el mismo
  // resolvedor que ya usa el detalle de cada cita en Agendas).
  const campaignAdRows = useMemo(() => {
    const aliases = new Map(canonicalLeads.flatMap((c) => c.members.map((m) => [m.id, c.leadId] as const)))
    return funnelByCampaignAndAd(
      filteredContactIds,
      attributions.map((a) => ({ ...a, contact_id: aliases.get(a.contact_id) ?? a.contact_id })),
      filteredSales.map((s) => ({ ...s, contact_id: aliases.get(s.contact_id ?? '') ?? s.contact_id })),
      filteredAppointments,
      metaCatalog
    )
  }, [canonicalLeads, filteredContactIds, attributions, filteredSales, filteredAppointments, metaCatalog])

  const funnelTotals = useMemo(
    () =>
      aggregateFunnel(
        funnelBySource(filteredContactIds, attributions, filteredSales, filteredAppointments, 'primer', {
          nombresColaboradora,
        })
      ),
    [filteredContactIds, attributions, filteredSales, filteredAppointments, nombresColaboradora]
  )

  // Ingresos y clientes del MISMO periodo que el gasto. Aún no se acotan por campaña porque el
  // histórico importado no tiene contacts.campaign_id; hacerlo fingiría 0 € de ingresos. El gasto
  // sí queda acotado a las cuentas seleccionadas en Integraciones desde el endpoint server-side.
  const periodRevenue = useMemo(
    () => filteredSales.filter(cuentaComoVenta).reduce((total, sale) => total + Number(sale.gross_amount || 0), 0),
    [filteredSales]
  )
  const periodCustomers = useMemo(
    () =>
      new Set(
        filteredSales
          .filter(cuentaComoVenta)
          .map((sale) => sale.contact_id)
          .filter(Boolean)
      ).size,
    [filteredSales]
  )

  // --- Agendas y ventas POR PERSONA (closer/setter/colaborador) ---
  // Los colaboradores se resuelven vía contact_attributions.collaborator_id (relación estructurada;
  // el código legible nunca es identidad). Los perfiles dan el nombre legible.
  const colaboradorDe = useMemo(() => {
    const m = new Map<string, string>()
    for (const a of attributions) if (a.collaborator_id) m.set(a.contact_id, a.collaborator_id)
    return m
  }, [attributions])
  const nombreDe = useMemo(() => {
    const m = new Map<string, string>()
    for (const u of users) m.set(u.id, u.full_name)
    for (const p of collabProfiles) m.set(p.id, p.name)
    return m
  }, [users, collabProfiles])
  const agendasPersona = useMemo(
    () =>
      agendasPorPersona(filteredAppointments, {
        persona: personaTab,
        nameOf: nombreDe,
        collaboratorOf: colaboradorDe,
      }),
    [filteredAppointments, personaTab, nombreDe, colaboradorDe]
  )
  const ventasColab = useMemo(
    () =>
      ventasPorColaborador(filteredSales, filteredCollections, {
        nameOf: nombreDe,
        collaboratorOf: colaboradorDe,
      }),
    [filteredSales, filteredCollections, nombreDe, colaboradorDe]
  )

  // Comisiones del ámbito filtrado: ganada (cash collected, sin liquidar, neto de devoluciones) y
  // futura (esperada de las cuotas por cobrar). Da visibilidad "en su cuenta" a cada persona.
  const commissionKpis = useMemo(() => {
    let ganada = 0
    for (const c of commissions) {
      if (c.sale_id && !filteredSaleIds.has(c.sale_id)) continue
      if (member !== 'all' && c.user_id !== member) continue
      // Ni lo ya pagado ni lo cancelado (p. ej. sustituido por un ajuste manual) es «ganado pendiente».
      if (c.status === 'liquidated' || c.status === 'cancelled') continue
      const amt = Number(c.commission_amount)
      ganada += c.direction === 'negative' ? -amt : amt
    }
    const futura = futureCommissions
      .filter((f) => filteredSaleIds.has(f.saleId) && (member === 'all' || f.userId === member))
      .reduce((s, f) => s + Number(f.amount), 0)
    return { ganada, futura }
  }, [commissions, futureCommissions, filteredSaleIds, member])
  const selectedMemberName = useMemo(
    () => (member === 'all' ? null : (users.find((user) => user.id === member)?.full_name ?? 'Persona seleccionada')),
    [member, users]
  )
  const leadershipView = myRoleKey ? isLeadership(myRoleKey) : false
  // El setter solo ve LO SUYO («Mi día», «Mis agendas», su comisión y su retribución). Nada de la empresa ni de
  // otros setters: ni resumen financiero, ni objetivos de empresa, ni ranking, ni atribución global.
  const vistaPropia = myRoleKey === 'setter'
  const showCommissionSummary = !leadershipView || member !== 'all'
  const productsInPeriod = useMemo(
    () =>
      new Set(
        filteredSales
          .filter(cuentaComoVenta)
          .map((sale) => sale.product_id)
          .filter(Boolean)
      ).size,
    [filteredSales]
  )
  const showAverageTicket = productsInPeriod > 1

  // COMISIONES FUTURAS POR MES (claridad del colaborador): cada fila de la proyección lleva la
  // fecha de vencimiento de la cuota — agrupo por ese mes para responder "cuánto me caerá cada
  // mes SI mis referidos pagan". El mes en curso separa lo YA COBRADO (cash recogido, la
  // comisión es real y entra en la próxima liquidación) de lo POR COBRAR (aún depende del pago
  // del cliente). Igual para closer, setter y afiliado: cada quien ve SUS filas.
  const futurePorMes = useMemo(() => {
    const visibles = futureCommissions.filter(
      (f) => filteredSaleIds.has(f.saleId) && (member === 'all' || f.userId === member)
    )
    const mapa = new Map<string, { cobrado: number; porCobrar: number }>()
    const ymActual = businessYm()
    for (const f of visibles) {
      // Impago real (vencida sin cobrar): no es ni cobrado ni futuro — vive en Cobros/morosidad.
      if (f.estado === 'overdue') continue
      const ymCuota = (f.dueDate || '').slice(0, 7)
      if (!ymCuota) continue
      const e = mapa.get(ymCuota) ?? { cobrado: 0, porCobrar: 0 }
      // source 'review' = cuota YA cobrada esperando revisión manual de cobros → comisión real.
      if (f.source === 'review' || ymCuota < ymActual) e.cobrado += Number(f.amount)
      else e.porCobrar += Number(f.amount)
      mapa.set(ymCuota, e)
    }
    return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ym, v]) => ({ ym, ...v }))
  }, [futureCommissions, filteredSaleIds, member])

  // Fijo del usuario logueado en el mes `ym`: cuenta sus ventas del mes, comprueba si desbloquea el
  // fijo (>= fijo_min_sales) y suma fijo + comisiones = total que cobra "on time" este mes.
  const myFijo = useMemo(() => {
    if (!userId || myBaseSalary <= 0) return null
    // Ventas del usuario en el mes. OJO: completar una reserva actualiza la MISMA fila de venta,
    // así que contar filas ya cuenta 1 (no se duplica reserva + pago completado). Igual la facturación.
    // Canónico: `cuentaComoVenta` excluye cancelled/refunded/chargeback Y las reservas todavía
    // abiertas. Una seña no puede desbloquear el fijo ni aparecer como facturación propia: el
    // dinero del resto del programa aún no existe (MONEY D8).
    const mySalesMonth = sales.filter(
      (s) =>
        (s.closer_id === userId || s.setter_id === userId) &&
        (s.sale_date || '').slice(0, 7) === ym &&
        cuentaComoVenta(s)
    )
    const salesCount = mySalesMonth.length
    const revenue = mySalesMonth.reduce((acc, s) => acc + Number(s.gross_amount || 0), 0)
    const monthSaleIds = new Set(mySalesMonth.map((s) => s.id))
    let comisiones = 0
    for (const c of commissions) {
      if (c.user_id !== userId) continue
      if (c.sale_id && !monthSaleIds.has(c.sale_id)) continue
      // Ni lo ya pagado ni lo cancelado (p. ej. sustituido por un ajuste manual) es «ganado pendiente».
      if (c.status === 'liquidated' || c.status === 'cancelled') continue
      const amt = Number(c.commission_amount)
      comisiones += c.direction === 'negative' ? -amt : amt
    }
    // Métrica de desbloqueo: por nº de ventas o por facturación
    const byRevenue = myFijoUnlockType === 'revenue'
    const target = byRevenue ? myFijoMinRevenue : myFijoMinSales
    const current = byRevenue ? revenue : salesCount
    const unlocked = target <= 0 || current >= target
    const fijoEarned = unlocked ? myBaseSalary : 0
    const remaining = Math.max(target - current, 0)
    return {
      fijo: myBaseSalary,
      byRevenue,
      target,
      current,
      salesCount,
      revenue,
      unlocked,
      remaining,
      comisiones,
      total: fijoEarned + comisiones,
    }
  }, [userId, myBaseSalary, myFijoUnlockType, myFijoMinSales, myFijoMinRevenue, sales, commissions, ym])

  // --- Vistas guardadas: helpers ---
  const currentFilters: DashboardFilters = { periodPreset, customFrom, customTo, role, member }

  function applyFilters(f: Partial<DashboardFilters>) {
    setPeriodPreset(f.periodPreset ?? DEFAULT_FILTERS.periodPreset)
    setCustomFrom(f.customFrom ?? '')
    setCustomTo(f.customTo ?? '')
    setRole(f.role ?? 'all')
    setMember(f.member ?? 'all')
  }

  function handleSelectView(viewId: string) {
    setSelectedViewId(viewId)
    if (!viewId) {
      applyFilters(DEFAULT_FILTERS)
      return
    }
    const view = savedViews.find((v) => v.id === viewId)
    if (view) applyFilters(view.filters as Partial<DashboardFilters>)
  }

  async function handleSaveView() {
    if (!userId) return
    const name = window.prompt('Nombre de la vista:')
    if (!name || !name.trim()) return
    setSavingView(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('saved_dashboard_views')
        .insert({
          tenant_id: tenantId,
          user_id: userId,
          name: name.trim(),
          scope: 'private',
          filters: currentFilters,
          widgets: {},
        })
        .select()
        .single()
      if (error || !data) {
        toast.error('No se pudo guardar la vista. Inténtalo de nuevo.')
        return
      }
      setSavedViews((prev) => [...prev, data as SavedDashboardView])
      setSelectedViewId((data as SavedDashboardView).id)
    } finally {
      setSavingView(false)
    }
  }

  async function handleDeleteView() {
    if (!selectedViewId || !userId) return
    const view = savedViews.find((v) => v.id === selectedViewId)
    if (!view || view.user_id !== userId) return
    if (!window.confirm(`¿Borrar la vista "${view.name}"?`)) return
    const supabase = createClient()
    const { error } = await supabase.from('saved_dashboard_views').delete().eq('id', selectedViewId)
    if (!error) {
      setSavedViews((prev) => prev.filter((v) => v.id !== selectedViewId))
      setSelectedViewId('')
    }
  }

  const canDeleteSelectedView = useMemo(() => {
    const view = savedViews.find((v) => v.id === selectedViewId)
    return !!view && view.user_id === userId
  }, [savedViews, selectedViewId, userId])

  const delta = (c: number, p: number) => {
    const d = pctDelta(c, p)
    if (d === null) return {}
    return {
      delta: Math.round(d),
      deltaType: d > 0 ? ('up' as const) : d < 0 ? ('down' as const) : ('neutral' as const),
    }
  }
  const fmt = (n: number) => formatCurrency(n)

  return (
    <div className="dashboard-surface p-4 sm:p-6 space-y-5">
      {errorCarga && (
        <div className="dashboard-card border-destructive/40 p-4">
          <p className="text-foreground text-sm font-medium">Faltan datos para calcular estas cifras</p>
          <p className="text-muted-foreground mt-1 text-sm">{errorCarga}</p>
          <button
            onClick={() => window.location.reload()}
            className="text-brand-400 mt-2 text-sm hover:underline"
            type="button"
          >
            Reintentar
          </button>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Hola de nuevo{userName ? `, ${userName.split(' ')[0]}` : ''} 👋
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Todo tu negocio, de un vistazo.</p>
        </div>
      </div>

      {/* Primeros pasos de formación para tu rol. No pinta nada si no hay cursos para ti. */}
      <EmpiezaAqui />

      {!loading && userId && myRoleKey && !isLeadership(myRoleKey) && tenantId && (
        <MiDia tenant={tenant} tenantId={tenantId} userId={userId} rol={myRoleKey} />
      )}

      {!loading && userId && vistaPropia && tenantId && (
        <MisAgendas tenant={tenant} tenantId={tenantId} userId={userId} desde={range.from} hasta={range.to} />
      )}

      <PeriodFilterBar
        preset={periodPreset}
        onPresetChange={setPeriodPreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        roles={selfScoped ? undefined : FILTER_ROLES}
        role={role}
        onRoleChange={
          selfScoped
            ? undefined
            : (v) => {
                setRole(v)
                setMember('all')
              }
        }
        members={selfScoped ? [] : membersForRole}
        member={member}
        onMemberChange={selfScoped ? () => {} : setMember}
        memberLabel={role === 'all' ? 'Persona' : (FILTER_ROLES.find((r) => r.key === role)?.label ?? 'Persona')}
        hasActiveFilters={
          periodPreset !== DEFAULT_FILTERS.periodPreset || (!selfScoped && (member !== 'all' || role !== 'all'))
        }
        onClear={() => {
          setPeriodPreset(DEFAULT_FILTERS.periodPreset)
          if (!selfScoped) {
            setMember('all')
            setRole('all')
          }
          setCustomFrom('')
          setCustomTo('')
        }}
      />

      {/* Vistas guardadas (presets del filtro de arriba) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs flex items-center gap-1">
          <Bookmark className="w-3 h-3" /> Vista
        </span>
        <select
          value={selectedViewId}
          onChange={(e) => handleSelectView(e.target.value)}
          className="bg-background border border-border rounded-lg px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-brand-500 min-w-[160px]"
        >
          <option value="">Vista actual</option>
          {savedViews.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
              {v.scope === 'shared' ? ' (compartida)' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleSaveView}
          disabled={savingView || !userId}
          className="flex items-center gap-1.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-sm px-3 py-1.5 rounded-lg transition-colors"
        >
          <Save className="w-3.5 h-3.5" /> Guardar vista
        </button>
        {selectedViewId && canDeleteSelectedView && (
          <button
            type="button"
            onClick={handleDeleteView}
            className="flex items-center gap-1.5 bg-muted hover:bg-red-900/50 text-foreground hover:text-red-300 text-sm px-3 py-1.5 rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Borrar vista
          </button>
        )}
      </div>

      {/* El fallo de la fuente de futuras se anuncia donde están sus cifras: sin esto, un 500 se
          pintaría como comisión futura 0 («no hay nada por cobrar»), un cero que no es real. */}
      {showCommissionSummary && futureError && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm"
        >
          <span>
            <span className="font-medium text-red-300">No se pudieron leer las comisiones futuras</span>{' '}
            <span className="text-muted-foreground">No te fíes de la comisión futura ni del reparto por mes.</span>
          </span>
          <button
            type="button"
            onClick={reintentarFuturas}
            className="text-xs font-medium underline shrink-0 hover:text-foreground"
          >
            Reintentar
          </button>
        </div>
      )}

      <div
        className={`grid grid-cols-1 ${adSpendAllowed && showCommissionSummary ? 'xl:grid-cols-[2fr_1fr]' : ''} gap-4 items-start`}
      >
        {adSpendAllowed && <FunnelStrip totals={funnelTotals} loading={loading} />}
        {showCommissionSummary && (
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${adSpendAllowed ? 'xl:grid-cols-1' : ''} gap-4`}>
            <KPICard
              title="Comisión ganada"
              value={loading ? '—' : fmt(commissionKpis.ganada)}
              loading={loading}
              description={`${selectedMemberName ? `${selectedMemberName} · ` : ''}cash collected · sin liquidar`}
            />
            <KPICard
              title="Comisión futura"
              value={loading ? '—' : fmt(commissionKpis.futura)}
              loading={loading}
              description={`${selectedMemberName ? `${selectedMemberName} · ` : ''}esperada · cuotas por cobrar`}
            />
          </div>
        )}
      </div>

      {/* Desglose mes a mes de las comisiones futuras: qué ya está cobrado (cash recogido,
          comisión real) y qué depende de que los referidos paguen. Igual para closer, setter y
          afiliado — cada quien ve sus filas respetando los filtros de persona. */}
      {showCommissionSummary && !loading && !futureError && futurePorMes.length > 0 && (
        <div className="dashboard-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-foreground">Comisiones a futuro, mes a mes</h3>
            <p className="text-xs text-muted-foreground">
              La comisión de un mes se confirma cuando tus referidos pagan su cuota de ese mes.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Mes de cobro</th>
                  <th className="py-2 pr-4 font-medium text-right">Ya cobrado</th>
                  <th className="py-2 pr-4 font-medium text-right">Por cobrar</th>
                  <th className="py-2 font-medium text-right">Total del mes</th>
                </tr>
              </thead>
              <tbody>
                {futurePorMes.map((m) => (
                  <tr key={m.ym} className="border-t border-border">
                    <td className="py-2 pr-4 font-medium text-foreground">{monthLabel(m.ym)}</td>
                    <td className="py-2 pr-4 text-right text-emerald-400">{m.cobrado ? fmt(m.cobrado) : '—'}</td>
                    <td className="py-2 pr-4 text-right text-amber-400">{m.porCobrar ? fmt(m.porCobrar) : '—'}</td>
                    <td className="py-2 text-right font-semibold text-foreground">{fmt(m.cobrado + m.porCobrar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {leadershipView && (
        <ResumenEscalado
          tenant={tenant}
          desde={range.from ? toDateInputValue(range.from) : addDaysYmd(businessToday(), -29)}
          hasta={range.to ? toDateInputValue(range.to) : businessToday()}
          dinero={{
            facturado: cur.gross,
            facturadoAntes: prev.gross,
            facturadoVar: delta(cur.gross, prev.gross),
            cobrado: cur.cash,
            cobradoVar: delta(cur.cash, prev.cash),
            ventas: cur.count,
            ventasVar: delta(cur.count, prev.count),
            medio: showAverageTicket
              ? { nombre: 'Ticket medio', valor: cur.avgTicket }
              : { nombre: 'Primer pago', valor: cur.avgCash },
            serieFacturado: series,
            serieCobrado: cashSeries,
            porMes: trend.granularity === 'mes',
            persona: member === 'all' ? null : selectedMemberName || 'la persona elegida',
            cargando: loading,
          }}
        />
      )}

      {/* Dirección ya ve estas cifras, con su evolución, en el resumen de arriba: repetirlas confunde. */}
      {!leadershipView && !vistaPropia && (
        <div>
          <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
            Resumen financiero · {PERIOD_LABELS[periodPreset]}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KPICard
              title="Facturación"
              value={loading ? '—' : fmt(cur.gross)}
              loading={loading}
              compareLabel="vs mes anterior"
              {...delta(cur.gross, prev.gross)}
            />
            <KPICard
              title="Cash Collected"
              value={loading ? '—' : fmt(cur.cash)}
              loading={loading}
              description={
                loading
                  ? 'Libro interno · cobros brutos'
                  : 'Cobros consolidados de Stripe y otros medios; devoluciones descontadas. Incluye ventas anteriores.'
              }
              compareLabel="vs mes anterior · cobrado real"
              {...delta(cur.cash, prev.cash)}
            />
            <KPICard
              title="Nº Ventas"
              value={loading ? '—' : cur.count}
              loading={loading}
              compareLabel="vs mes anterior"
              {...delta(cur.count, prev.count)}
            />
            <KPICard
              title={showAverageTicket ? 'Ticket medio por cliente' : 'Cash Collected medio'}
              value={
                loading || (!showAverageTicket && cur.avgCash === null)
                  ? '—'
                  : fmt(showAverageTicket ? cur.avgTicket : cur.avgCash!)
              }
              loading={loading}
              description={
                showAverageTicket
                  ? `${productsInPeriod} productos vendidos`
                  : 'Promedio del primer pago confirmado por venta nueva; excluye cuotas posteriores. Sin dato si falta identificar algún primer pago.'
              }
              compareLabel="vs periodo anterior"
              {...(showAverageTicket
                ? delta(cur.avgTicket, prev.avgTicket)
                : cur.avgCash !== null && prev.avgCash !== null
                  ? delta(cur.avgCash, prev.avgCash)
                  : {})}
            />
          </div>
        </div>
      )}

      {/* Evolución + Objetivos */}
      {!vistaPropia && (
        <div className={leadershipView ? '' : 'grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch'}>
          {!leadershipView && (
            <div className="lg:col-span-2">
              <SalesChart
                data={series}
                cashData={cashSeries}
                title={`Facturación vs Cash Collected · ${PERIOD_LABELS[periodPreset]} · por ${trend.granularity}`}
                className="h-full"
              />
            </div>
          )}
          <div className="dashboard-card p-5 flex flex-col">
            <div className="flex items-center gap-2 mb-4">
              <TargetIcon className="w-4 h-4 text-brand-400" />
              <h3 className="text-sm font-semibold text-foreground">Objetivos de empresa</h3>
            </div>
            {targets.length === 0 ? (
              <div
                className={
                  leadershipView ? 'flex flex-wrap items-center justify-between gap-3' : 'my-auto py-6 text-center'
                }
              >
                <p className="text-sm text-muted-foreground">No hay objetivos de empresa activos.</p>
                {leadershipView && (
                  <Link
                    href={`/${tenant}/kpi/templates?tab=objetivos`}
                    className="inline-flex rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Añadir objetivos
                  </Link>
                )}
              </div>
            ) : (
              <div className={leadershipView ? 'grid gap-x-8 gap-y-4 sm:grid-cols-2' : 'space-y-4'}>
                {targets.slice(0, 4).map((t) => {
                  // Ventana móvil vigente (hoy/semana/mes…) sobre datos completos; ignora el filtro de periodo superior.
                  const current = targetCurrentValue(t, { sales, collections, appointments, contacts }, businessToday())
                  const goal = Number(t.target_value)
                  const pct = current !== null && goal ? Math.min((current / goal) * 100, 100) : 0
                  const isMoney = ['revenue', 'cash_collected', 'aov'].includes(t.metric_key)
                  const isPct = [
                    'conversion_rate',
                    'offers_made_pct',
                    'pif_rate',
                    'cash_collection_ratio',
                    'contact_rate',
                    'booking_rate',
                  ].includes(t.metric_key)
                  const show = (n: number) =>
                    isMoney ? fmt(n) : isPct ? `${Math.round(n)}%` : Math.round(n).toString()
                  return (
                    <div key={t.id}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-foreground truncate">{t.name}</span>
                        <span className="text-muted-foreground">
                          {current === null ? '—' : show(current)} / {show(goal)}
                        </span>
                      </div>
                      <div className="h-2 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-brand-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Facturación del mes seleccionado (live) */}
      {myFijo && (
        <div className="dashboard-card p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-brand-300/80">Tu retribución de {monthLabel(ym)}</p>
              <p className="text-3xl font-bold text-foreground mt-1">{loading ? '—' : fmt(myFijo.total)}</p>
              <p className="text-xs text-muted-foreground mt-1">
                Fijo {myFijo.unlocked ? fmt(myFijo.fijo) : `${fmt(0)} (bloqueado)`} · Comisiones{' '}
                {fmt(myFijo.comisiones)}
              </p>
            </div>
            {myFijo.target > 0 && (
              <div className="min-w-[220px] flex-1 max-w-sm">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-muted-foreground">Desbloqueo del fijo</span>
                  <span className={myFijo.unlocked ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                    {myFijo.byRevenue
                      ? `${fmt(myFijo.revenue)} / ${fmt(myFijo.target)}`
                      : `${myFijo.salesCount}/${myFijo.target} ventas`}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${myFijo.unlocked ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(myFijo.current / myFijo.target, 1) * 100}%` }}
                  />
                </div>
                <p className="text-xs mt-1.5">
                  {myFijo.unlocked ? (
                    <span className="text-emerald-400">🎉 ¡Fijo desbloqueado! Ya cuenta en tu total.</span>
                  ) : myFijo.byRevenue ? (
                    <span className="text-amber-400">
                      Te faltan {fmt(myFijo.remaining)} de facturación para desbloquear tu fijo de {fmt(myFijo.fijo)}.
                    </span>
                  ) : (
                    <span className="text-amber-400">
                      Te {myFijo.remaining === 1 ? 'falta' : 'faltan'} {myFijo.remaining} venta
                      {myFijo.remaining === 1 ? '' : 's'} para desbloquear tu fijo de {fmt(myFijo.fijo)}.
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {adSpendAllowed && (
        <MarketingEfficiencyCard
          loading={adSpendLoading}
          spend={adSpend}
          revenue={periodRevenue}
          customers={periodCustomers}
        />
      )}

      {/* Voz del cliente: qué dicen los potenciales (formulario previo y llamada) y los clientes. */}
      {leadershipView && (
        <VozClienteDashboard
          tenant={tenant}
          desde={range.from ? toDateInputValue(range.from) : '2020-01-01'}
          hasta={range.to ? toDateInputValue(range.to) : businessToday()}
        />
      )}

      {!vistaPropia && (
        <>
          {/* Ranking + Agendas por persona */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <TeamRanking closers={closers} setters={setters} colaboradores={ventasColab} />
            <AgendasPorPersona rows={agendasPersona} persona={personaTab} onPersonaChange={setPersonaTab} />
          </div>

          {/* Atribución */}
          <AttributionTable rows={attribution} />
          <CampaignAdAttributionTable rows={campaignAdRows} />
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <DailyQuoteWidget />
        {userId && <KaizenWidget userId={userId} />}
      </div>

      {leadershipView && <SaludTracking tenant={tenant} />}
    </div>
  )
}
