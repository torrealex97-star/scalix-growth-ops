'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { useSesion, useTenantId } from '@/lib/tenant-context'
import { leerTodas } from '@/lib/supabase/paginate'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { createClient } from '@/lib/supabase/client'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, EmbudoCinta, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { lastNMonths, monthLabel, cuentaComoVenta } from '@/lib/analytics'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { KPIReportPanel } from '@/components/kpi/KPIReportPanel'
import { Plus } from 'lucide-react'

// ==================== TYPES ====================

type KpiReportRow = {
  user_id: string
  role_key: string
  report_date: string
  data: Record<string, unknown>
}

type RoleUser = {
  id: string
  full_name: string
  is_active: boolean
  roles?: { key?: string } | null
}

type SaleRow = {
  payment_plan_method?: string | null
  reservation_completed_at?: string | null
  setter_id: string | null
  closer_id: string | null
  gross_amount: number | string | null
  status: string
  sale_date: string | null
}

const ROLES: Record<string, string> = { setter: 'Setter', cold_caller: 'Cold caller', triager: 'Triaje' }
const PROSPECTING_ROLES = new Set(['setter', 'cold_caller', 'triager'])

function nowYm() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Suma segura de una clave numérica del JSONB `data`
const num = (data: Record<string, unknown>, key: string) => Number(data?.[key]) || 0

// Guard div/0 → null (se pinta como "—")
const safeDiv = (a: number, b: number): number | null => (b ? a / b : null)

function fmtPct(v: number | null): string {
  return formatPercent(v === null ? null : v * 100, 0)
}

function fmtNum(v: number | null): string {
  return v !== null ? formatNumber(v, { maximumFractionDigits: 1 }) : '—'
}

// ==================== AGREGACIÓN ====================

type Aggregates = {
  horas: number
  leadsAsignados: number
  leadsValidos: number
  intentos: number
  respuestas: number
  conversaciones: number
  ofertas: number
  citas: number
  depositos: number
}

function emptyAggregates(): Aggregates {
  return {
    horas: 0,
    leadsAsignados: 0,
    leadsValidos: 0,
    intentos: 0,
    respuestas: 0,
    conversaciones: 0,
    ofertas: 0,
    citas: 0,
    depositos: 0,
  }
}

function addReportToAggregates(agg: Aggregates, data: Record<string, unknown>) {
  agg.horas += num(data, 'horas')
  agg.leadsAsignados += num(data, 'leads_asignados')
  agg.leadsValidos += num(data, 'leads_validos')
  // intentos: sumamos también claves heredadas si `intentos` no está presente
  agg.intentos += num(data, 'intentos') || num(data, 'llamadas') || num(data, 'mensajes_enviados')
  agg.respuestas += num(data, 'respuestas')
  agg.conversaciones += num(data, 'conversaciones') || num(data, 'contactos_nuevos')
  agg.ofertas += num(data, 'ofertas')
  agg.citas += num(data, 'citas_agendadas')
  agg.depositos += num(data, 'depositos')
}

type MemberRow = {
  userId: string
  name: string
  roleKey: string
  horas: number
  intentos: number
  respuestas: number
  conversaciones: number
  citas: number
  depositos: number
  netRevenue: number
  pctResponse: number | null
  pctBooked: number | null
  nrPerHr: number | null
}

// ==================== PAGE ====================

export default function ProspectingPage() {
  const sesion = useSesion()
  // La setter rellena y consulta su KPI; la comparación del equipo es de quien lo dirige.
  if (sesion?.rol === 'setter' && !sesion.isSuperAdmin) return <KPIReportPanel />
  return <ActividadEquipo />
}

function ActividadEquipo() {
  const tenantId = useTenantId()
  const [loadError, setLoadError] = useState(false)
  const [reportError, setReportError] = useState(false)
  const [reportsLoading, setReportsLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [reports, setReports] = useState<KpiReportRow[]>([])
  const [roleUsers, setRoleUsers] = useState<RoleUser[]>([])
  const [sales, setSales] = useState<SaleRow[]>([])
  const [ym, setYm] = useState(nowYm())
  const [personId, setPersonId] = useState<string>('all')
  const [kpiModalOpen, setKpiModalOpen] = useState(false)

  // El acceso "KPI Diario" del menú/⌘K apunta aquí con ?kpi=1 para abrir el modal directamente,
  // en vez de solo aterrizar en la pestaña Actividad. Se lee de window.location para no exigir
  // un boundary de Suspense (useSearchParams) en una página que ya es 100% client-rendered.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('kpi') === '1') setKpiModalOpen(true)
  }, [])

  const monthOptions = useMemo(() => lastNMonths(12, nowYm()).reverse(), [])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      setLoadError(false)
      const supabase = createClient()

      const [usersRes, salesRes] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('users')
            .select('id, full_name, is_active, roles(key), tenant_members!inner(tenant_id)')
            .eq('tenant_members.tenant_id', tenantId)
            .eq('is_active', true)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('sales')
            .select(
              'setter_id, closer_id, gross_amount, status, sale_date, reservation_completed_at, payment_plans(method)'
            )
            .eq('tenant_id', tenantId)
            .order('id')
        ),
      ])

      if (!mounted) return
      if ([usersRes, salesRes].some((r) => r.error)) {
        setLoadError(true)
        setLoading(false)
        return
      }
      setRoleUsers((usersRes.data as RoleUser[] | null) || [])
      setSales((salesRes.data ?? []).map((s) => ({ ...s, payment_plan_method: metodoDePlan(s) })))
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId, retry])

  // Reportes del mes seleccionado — cargados por rango de fechas
  useEffect(() => {
    let mounted = true
    async function loadReports() {
      setReportsLoading(true)
      setReportError(false)
      const supabase = createClient()
      const [y, m] = ym.split('-').map(Number)
      const from = `${ym}-01`
      const lastDay = new Date(y, m, 0).getDate()
      const to = `${ym}-${String(lastDay).padStart(2, '0')}`

      const { data, error } = await leerTodas(() =>
        supabase
          .from('kpi_daily_reports')
          .select('user_id, role_key, report_date, data')
          .eq('tenant_id', tenantId)
          .gte('report_date', from)
          .lte('report_date', to)
          .order('id')
      )

      if (!mounted) return
      setReportsLoading(false)
      if (error) {
        setReportError(true)
        return
      }
      setReports((data as KpiReportRow[] | null) || [])
    }
    loadReports()
    return () => {
      mounted = false
    }
  }, [ym, tenantId, retry])

  const prospectingUserIds = useMemo(
    () => new Set(roleUsers.filter((u) => PROSPECTING_ROLES.has(u.roles?.key || '')).map((u) => u.id)),
    [roleUsers]
  )

  // Ventas activas del periodo, atribuidas a un setter del equipo de prospección
  const attributedSales = useMemo(() => {
    const [y, m] = ym.split('-').map(Number)
    const from = `${ym}-01`
    const lastDay = new Date(y, m, 0).getDate()
    const to = `${ym}-${String(lastDay).padStart(2, '0')}`
    return sales.filter((s) => {
      if (!cuentaComoVenta(s)) return false
      if (!s.sale_date || s.sale_date < from || s.sale_date > to) return false
      if (!s.setter_id || !prospectingUserIds.has(s.setter_id)) return false
      return true
    })
  }, [sales, ym, prospectingUserIds])

  const netRevenueBySetter = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of attributedSales) {
      if (!s.setter_id) continue
      map.set(s.setter_id, (map.get(s.setter_id) || 0) + (Number(s.gross_amount) || 0))
    }
    return map
  }, [attributedSales])

  // Reportes filtrados a roles de prospección
  const prospectingReports = useMemo(
    () => reports.filter((r) => PROSPECTING_ROLES.has(r.role_key) || prospectingUserIds.has(r.user_id)),
    [reports, prospectingUserIds]
  )

  // Reportes filtrados además por la persona seleccionada (KPIs agregados)
  const filteredReports = useMemo(
    () => (personId === 'all' ? prospectingReports : prospectingReports.filter((r) => r.user_id === personId)),
    [prospectingReports, personId]
  )

  const globalAgg = useMemo(() => {
    const agg = emptyAggregates()
    for (const r of filteredReports) addReportToAggregates(agg, r.data || {})
    return agg
  }, [filteredReports])

  // Ventas atribuidas, filtradas también por la persona seleccionada (como setter)
  const personAttributedSales = useMemo(
    () => (personId === 'all' ? attributedSales : attributedSales.filter((s) => s.setter_id === personId)),
    [attributedSales, personId]
  )

  const totalNetRevenue = useMemo(
    () => personAttributedSales.reduce((a, s) => a + (Number(s.gross_amount) || 0), 0),
    [personAttributedSales]
  )

  const kpis = useMemo(() => {
    const a = globalAgg
    const pctValid = safeDiv(a.leadsValidos, a.leadsAsignados)
    const intentosPerHr = safeDiv(a.intentos, a.horas)
    const nrPerHr = safeDiv(totalNetRevenue, a.horas)
    return {
      horas: a.horas,
      leadsAsignados: a.leadsAsignados,
      pctValid,
      intentos: a.intentos,
      intentosPerHr,
      respuestas: a.respuestas,
      conversaciones: a.conversaciones,
      citas: a.citas,
      depositos: a.depositos,
      netRevenue: totalNetRevenue,
      nrPerHr,
    }
  }, [globalAgg, totalNetRevenue])

  // Leaderboard por miembro
  const memberRows = useMemo<MemberRow[]>(() => {
    const byUser = new Map<string, Aggregates>()
    for (const r of prospectingReports) {
      const agg = byUser.get(r.user_id) || emptyAggregates()
      addReportToAggregates(agg, r.data || {})
      byUser.set(r.user_id, agg)
    }

    const rows: MemberRow[] = []
    for (const [userId, agg] of Array.from(byUser.entries())) {
      const user = roleUsers.find((u) => u.id === userId)
      if (!user) continue
      const nr = netRevenueBySetter.get(userId) || 0
      rows.push({
        userId,
        name: user.full_name,
        roleKey: user.roles?.key || '—',
        horas: agg.horas,
        intentos: agg.intentos,
        respuestas: agg.respuestas,
        conversaciones: agg.conversaciones,
        citas: agg.citas,
        depositos: agg.depositos,
        netRevenue: nr,
        pctResponse: safeDiv(agg.respuestas, agg.intentos),
        pctBooked: safeDiv(agg.citas, agg.conversaciones),
        nrPerHr: safeDiv(nr, agg.horas),
      })
    }

    return rows.sort((a, b) => b.citas - a.citas || b.intentos - a.intentos)
  }, [prospectingReports, roleUsers, netRevenueBySetter])

  const hasData = filteredReports.length > 0

  const selectablePeople = useMemo(
    () => roleUsers.filter((u) => prospectingUserIds.has(u.id)),
    [roleUsers, prospectingUserIds]
  )

  const de = (a: number, b: number, texto: string) => (b ? `${fmtPct(a / b)} ${texto}` : 'Sin datos')
  const etapas = [
    { nombre: 'Intentos', valor: kpis.intentos, detalle: 'Total' },
    {
      nombre: 'Responden',
      valor: kpis.respuestas,
      detalle: de(kpis.respuestas, kpis.intentos, 'contesta'),
    },
    {
      nombre: 'Conversan',
      valor: kpis.conversaciones,
      detalle: de(kpis.conversaciones, kpis.respuestas, 'sigue'),
    },
    { nombre: 'Citas', valor: kpis.citas, detalle: de(kpis.citas, kpis.conversaciones, 'agenda') },
    { nombre: 'Depósitos', valor: kpis.depositos, detalle: de(kpis.depositos, kpis.citas, 'paga') },
  ]
  const filas = personId === 'all' ? memberRows : memberRows.filter((r) => r.userId === personId)
  const maximo = Math.max(1, ...memberRows.map((r) => r.citas))

  return (
    <div className="dashboard-surface space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Prospección</h1>
          <p className="mt-1 text-sm text-muted-foreground">Cuánto contacta cada persona y cuántas citas saca</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select value={personId} onValueChange={setPersonId}>
            <SelectTrigger className="w-44" aria-label="Persona">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todo el equipo</SelectItem>
              {selectablePeople.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={ym} onValueChange={setYm}>
            <SelectTrigger className="w-32" aria-label="Mes">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {monthOptions.map((m) => (
                <SelectItem key={m} value={m}>
                  {monthLabel(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={() => setKpiModalOpen(true)}>
            <Plus /> KPI de hoy
          </Button>
        </div>
      </div>

      {loadError || reportError ? (
        <div role="alert">
          <Aviso
            titulo="No se ha podido cargar la actividad"
            accion={
              <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
                Reintentar
              </Button>
            }
          >
            No se enseñan totales a medias.
          </Aviso>
        </div>
      ) : loading || reportsLoading ? (
        <div className="space-y-5">
          <Skeleton className="h-56" />
          <Skeleton className="h-48" />
        </div>
      ) : !hasData ? (
        <PrimerPaso
          titulo={personId === 'all' ? 'Nadie ha rellenado su KPI este mes' : 'No ha rellenado su KPI este mes'}
          accion={<Button onClick={() => setKpiModalOpen(true)}>Rellenar el de hoy</Button>}
        >
          Esta pantalla se hace con el KPI diario de setters, cold callers y triaje.
        </PrimerPaso>
      ) : (
        <>
          <Tarjeta titulo="Del intento al depósito" nota={monthLabel(ym)}>
            <EmbudoCinta etapas={etapas} />
          </Tarjeta>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-1 sm:grid-cols-4">
            {[
              ['Horas', fmtNum(kpis.horas), `${fmtNum(kpis.intentosPerHr)} intentos por hora`],
              [
                'Leads recibidos',
                fmtNum(kpis.leadsAsignados),
                kpis.leadsAsignados ? `${fmtPct(kpis.pctValid)} válidos` : 'Sin apuntar',
              ],
              ['Vendido con sus citas', formatCurrency(kpis.netRevenue), 'Precio total, no lo cobrado'],
              [
                'Vendido por hora',
                kpis.nrPerHr !== null ? formatCurrency(kpis.nrPerHr) : '—',
                'Entre las horas apuntadas',
              ],
            ].map(([titulo, valor, detalle]) => (
              <div key={titulo}>
                <dt className="text-xs text-muted-foreground">{titulo}</dt>
                <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{valor}</dd>
                <dd className="text-xs text-muted-foreground">{detalle}</dd>
              </div>
            ))}
          </dl>
          <Tabla
            columnas={[
              'Persona',
              'Citas',
              'Intentos',
              'Le responden',
              'Conversaciones',
              'Acaban en cita',
              'Vendido por hora',
            ]}
            minimo="min-w-[880px]"
          >
            {filas.map((row) => (
              <tr key={row.userId} className="border-b border-border/50 last:border-0">
                <td className="max-w-56 p-3">
                  <Persona href={null} nombre={row.name} detalle={ROLES[row.roleKey] ?? row.roleKey} />
                </td>
                <td className="p-3">
                  <span className="flex items-center gap-3">
                    <span className="w-8 font-medium tabular-nums text-foreground">{fmtNum(row.citas)}</span>
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <span
                        className="block h-full rounded-full bg-brand-500"
                        style={{ width: `${(row.citas / maximo) * 100}%` }}
                      />
                    </span>
                  </span>
                </td>
                <td className="p-3 tabular-nums">
                  {fmtNum(row.intentos)}
                  {row.horas > 0 && (
                    <span className="block text-xs text-muted-foreground">en {fmtNum(row.horas)} h</span>
                  )}
                </td>
                <td className="p-3 tabular-nums">{fmtPct(row.pctResponse)}</td>
                <td className="p-3 tabular-nums">{fmtNum(row.conversaciones)}</td>
                <td className="p-3 tabular-nums">{fmtPct(row.pctBooked)}</td>
                <td className="p-3 tabular-nums">{row.nrPerHr !== null ? formatCurrency(row.nrPerHr) : '—'}</td>
              </tr>
            ))}
          </Tabla>
        </>
      )}

      <Dialog open={kpiModalOpen} onOpenChange={setKpiModalOpen}>
        <DialogContent className="bg-card border-border text-foreground max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Informe KPI Diario</DialogTitle>
          </DialogHeader>
          <KPIReportPanel />
        </DialogContent>
      </Dialog>
    </div>
  )
}
