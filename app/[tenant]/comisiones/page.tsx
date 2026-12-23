'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { interpretarRespuestaFuturas, type FilaFutura } from '@/lib/commissions/future-response'
import { CommissionsTable } from '@/components/commissions/CommissionsTable'
import { CommissionsPorPersona } from '@/components/commissions/CommissionsPorPersona'
import { indexarFacturas, type FacturaMes } from '@/lib/commissions/agrupar-persona-mes'
import { openSignedStorageFile } from '@/lib/storage/signed-url'
import { CommissionInvoicePanel } from '@/components/commissions/CommissionInvoicePanel'
import { CommissionControlCenter, type EnlacePanel } from '@/components/commissions/CommissionControlCenter'
import { MonthRangeInputs } from '@/components/os/MonthRangeInputs'
import { CommissionMonthlyStatement } from '@/components/commissions/CommissionMonthlyStatement'
import { construirResumenMensual, impagosVencidos } from '@/lib/commissions/mensual'
import { CollaboratorSalesReview } from '@/components/commissions/CollaboratorSalesReview'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { ArrowLeft, Check, Copy, ExternalLink, Link2, X, Download, Wrench, Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { toast } from 'sonner'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import type { ParticipantType } from '@/lib/types/database'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { resolverScopeColaborador } from '@/lib/collaborators/scope'
import { DEFAULT_PERIOD } from '@/lib/filters/period'
import { getPeriodRange, PERIOD_LABELS, PERIOD_PRESETS_MESES, type PeriodPreset } from '@/lib/filters/period'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { tenantActiveUsers } from '@/lib/users'
import type { CommissionDashboardRow, PersonaComisionable } from '@/lib/commissions/dashboard'
import { enlaceDeRol } from '@/lib/tracking/enlaces'

type SimpleMember = { id: string; full_name: string }
type CommissionableMember = SimpleMember & {
  tracking_code: string | null
  affiliate_code: string | null
  is_active?: boolean | null
  roles?: { key: string } | { key: string }[] | null
}
type LinkTemplate = { id: string; name: string; base_url: string; applies_to: string[] | null }
type ActiveCampaign = { id: string; name: string; base_url: string }

// Tipo canónico compartido con la ruta y con el dashboard/ColaboradorDashboard.

const PARTICIPANT_LABELS: Record<ParticipantType, string> = {
  setter: 'Setter',
  closer: 'Closer',
  affiliate: 'Colaborador (clásico)',
  collaborator: 'Colaborador',
  cold_caller: 'Cold Caller',
}

function csvEscape(value: string): string {
  if (value == null) return ''
  const str = String(value)
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const lines = [headers, ...rows].map((r) => r.map((c) => csvEscape(String(c))).join(','))
  const csv = '﻿' + lines.join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export default function CommissionsPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [commissions, setCommissions] = useState<CommissionDashboardRow[]>([])
  // UN ERROR DE CARGA NO ES UN ESTADO VACÍO (variante UI del principio «un hueco no es un cero»):
  // si /commissions/future responde 500, dibujar `future` como [] equivaldría a "0 EUR de comisiones
  // futuras", que el equipo podría leer como que no hay nada por cobrar. Un fallo de lectura deja
  // el hueco VISIBLE con el detalle y reintentar; cantidad falsa nunca (S1 §6.8 P1, mitad de UI).
  const [futureError, setFutureError] = useState<string | null>(null)
  const [future, setFuture] = useState<FilaFutura[]>([])
  // Facturas mensuales de comisiones (persona + mes generado): van junto a cada fila de la lista por persona.
  const [facturasMes, setFacturasMes] = useState<Map<string, FacturaMes>>(new Map())
  const [members, setMembers] = useState<SimpleMember[]>([])
  const [commissionableMembers, setCommissionableMembers] = useState<CommissionableMember[]>([])
  const [linkTemplates, setLinkTemplates] = useState<LinkTemplate[]>([])
  const [activeCampaigns, setActiveCampaigns] = useState<ActiveCampaign[]>([])
  const [selectedLinkId, setSelectedLinkId] = useState<string>('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [loading, setLoading] = useState(true)
  const [currentUserRole, setCurrentUserRole] = useState('')
  const [currentUserId, setCurrentUserId] = useState('')
  // SCOPE (§55): el colaborador ve SU lane y nada más — el KPI de Setters/Closers expone
  // importes de otros lanes aunque la tabla solo traiga sus filas (la query filtra por
  // user_id, pero los totales agregan por tipo). `esColaborador` oculta esos agregados.
  const [esColaborador, setEsColaborador] = useState(false)

  // Filtros
  const [q, setQ] = useState('')
  const [filterMonth, setFilterMonth] = useState<string>('all')
  const [filterMember, setFilterMember] = useState<string>('all')
  const [filterType, setFilterType] = useState<string>('all')
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [customFrom, setCustomFrom] = useState<string>('')
  const [customTo, setCustomTo] = useState<string>('')

  // Deep-link del directorio de Colaboradores. El parámetro solo acota datos que la página ya
  // está autorizada a leer; nunca concede acceso a otro usuario ni altera el scope RLS.
  useEffect(() => {
    const member = searchParams.get('member')
    setFilterMember(member || 'all')
  }, [searchParams])

  const setMemberFilter = (memberId: string) => {
    setFilterMember(memberId)
    const next = new URLSearchParams(searchParams.toString())
    if (memberId === 'all') next.delete('member')
    else next.set('member', memberId)
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  const fetchCommissions = async () => {
    const supabase = createClient()

    // DOS VIAJES DE RED MENOS. `auth.getUser()` y la relectura de la propia fila de `users` los acaba de
    // hacer app/[tenant]/layout.tsx para decidir si dejar entrar aquí, y los dos iban EN SERIE antes de
    // poder pedir las comisiones.
    if (!sesion) return
    const role = (sesion.user as { roles?: { key?: string } | null })?.roles?.key ?? ''
    setCurrentUserRole(role)
    setCurrentUserId(sesion.userId)

    const canSeeAll = ['admin', 'director'].includes(role)

    // ¿Es colaborador (perfil activo en esta subcuenta)? Decide qué agregados ve:
    // sus filas ya vienen filtradas por user_id; lo que se oculta es el desglose ajeno.
    resolverScopeColaborador(supabase, sesion.userId, tenantId)
      .then((s) => setEsColaborador(s.tipo === 'collaborator'))
      .catch(() => setEsColaborador(false))

    let query = supabase
      .from('commissions')
      // `commissions` tiene DOS FK a `users` (user_id y approved_by); hay que desambiguar el embed
      // con el nombre del FK, o PostgREST devuelve PGRST201 y la consulta entera falla (lista vacía).
      .select(
        `
        id, tenant_id, sale_id, collection_id, refund_id, user_id, participant_type,
        percent, base_amount, commission_amount, direction, status, liquidation_month,
        approved_by, notes, created_at, updated_at,
        users!commissions_user_id_fkey(id, full_name, pays_commissions),
        sales(id, contact_id, gross_amount, sale_date, affiliate_commission_percent, contacts(full_name)),
        collections(id, gross_amount, commissionable_amount, processing_fee, payment_reference, collected_at)
      `
      )
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })

    if (!canSeeAll) {
      query = query.eq('user_id', sesion.userId)
    }

    const { data, error } = await query

    if (error) {
      toast.error('Error al cargar comisiones')
    } else {
      // Defensa en el lado de lectura: quien tenga `pays_commissions = false` (p.ej. un socio) no
      // debe aparecer en este dashboard aunque exista alguna fila histórica de antes de este fix.
      const visibles = ((data as unknown as CommissionDashboardRow[]) ?? []).filter(
        (c) => (c.users as { pays_commissions?: boolean } | null)?.pays_commissions !== false
      )
      setCommissions(visibles)
    }

    if (canSeeAll) {
      const [activeMembers, directoryResponse, templatesResult, campaignsResult] = await Promise.all([
        tenantActiveUsers(supabase, tenantId),
        fetch(`/api/${tenant}/evergreen/colaboradores`),
        supabase
          .from('link_templates')
          .select('id, name, base_url, applies_to')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .order('name'),
        supabase
          .from('affiliate_campaigns')
          .select('id, name, base_url')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .order('name'),
      ])
      setMembers(activeMembers as SimpleMember[])
      if (directoryResponse.ok) {
        const directory = (await directoryResponse.json()) as { personasComisionables?: CommissionableMember[] }
        setCommissionableMembers(directory.personasComisionables ?? [])
      }
      setLinkTemplates((templatesResult.data ?? []) as LinkTemplate[])
      setActiveCampaigns((campaignsResult.data ?? []) as ActiveCampaign[])
    } else {
      const profile = sesion.user as {
        full_name?: string | null
        tracking_code?: string | null
        affiliate_code?: string | null
        pays_commissions?: boolean | null
        roles?: { key?: string } | null
      }
      const canSelfServe =
        profile.pays_commissions !== false && ['setter', 'closer', 'cold_caller', 'affiliate'].includes(role)
      if (!canSelfServe) {
        setLoading(false)
        return
      }
      const ownMember: CommissionableMember = {
        id: sesion.userId,
        full_name: profile.full_name || 'Mi perfil',
        tracking_code: profile.tracking_code ?? null,
        affiliate_code: profile.affiliate_code ?? null,
        roles: profile.roles?.key ? { key: profile.roles.key } : null,
      }
      setMembers([ownMember])
      setCommissionableMembers([ownMember])

      // Autoservicio: cada miembro solo solicita destinos activos que RLS le permite leer.
      // Se lanzan en paralelo para no añadir una cascada a la carga de comisiones.
      const [templatesResult, campaignsResult] = await Promise.all([
        supabase
          .from('link_templates')
          .select('id, name, base_url, applies_to')
          .eq('tenant_id', tenantId)
          .eq('is_active', true)
          .contains('applies_to', [role])
          .order('name'),
        supabase
          .from('affiliate_campaign_members')
          .select('affiliate_campaigns(id, name, base_url, is_active)')
          .eq('tenant_id', tenantId)
          .eq('affiliate_id', sesion.userId),
      ])
      setLinkTemplates((templatesResult.data ?? []) as LinkTemplate[])
      const assignedCampaigns = (
        (campaignsResult.data as unknown as {
          affiliate_campaigns: { id: string; name: string; base_url: string; is_active: boolean } | null
        }[]) ?? []
      )
        .map((row) => row.affiliate_campaigns)
        .filter((campaign): campaign is { id: string; name: string; base_url: string; is_active: boolean } =>
          Boolean(campaign?.is_active)
        )
        .map(({ id, name, base_url }) => ({ id, name, base_url }))
      setActiveCampaigns(assignedCampaigns)
    }

    setLoading(false)
  }

  const fetchFuture = () => {
    fetch(`/api/${tenant}/evergreen/commissions/future`)
      .then((r) => r.json())
      .then((d) => {
        // La ruta contesta { ok: true, rows } con 200 y { error } con 500. Un 500 sin `rows`
        // LLEGA AQUÍ: el fallo solo se ve si se distingue explícitamente antes de tocar el estado.
        const res = interpretarRespuestaFuturas(d)
        if ('rows' in res) {
          setFuture(res.rows)
          setFutureError(null)
        } else {
          setFutureError(res.error)
        }
      })
      .catch(() => setFutureError('no se pudo contactar con el servidor'))
  }

  // Registro de facturas (RLS: el comercial solo recibe las suyas; admin/director las de todos). Si la tabla aún no
  // existe, la lista simplemente no muestra factura: no es un error de la pantalla.
  const fetchFacturas = async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('commission_invoices')
      .select('user_id, period_month, status, amount, invoice_url, created_at')
      .eq('tenant_id', tenantId)
      .order('period_month', { ascending: false })
    if (!error) setFacturasMes(indexarFacturas(data ?? []))
  }

  useEffect(() => {
    fetchCommissions()
    fetchFuture()
    void fetchFacturas()
    // `sesion` está memorizada en el layout: esto no entra en bucle, solo recarga si cambia de verdad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion])

  const canApprove = ['admin', 'director'].includes(currentUserRole)
  // Aprobar cuotas en revisión (plan personalizado): mismo alcance que payments/mark (cobros incluido).
  const canReview = ['admin', 'director', 'cobros'].includes(currentUserRole)
  const [approvingReview, setApprovingReview] = useState<string | null>(null)

  const handleApproveReview = async (collectionId: string) => {
    setApprovingReview(collectionId)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/collections/approve-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('Error al aprobar el cobro', { description: d?.error })
        return
      }
      toast.success('Cobro aprobado: comisión generada')
      fetchFuture()
      fetchCommissions()
    } finally {
      setApprovingReview(null)
    }
  }

  // Reparación: reconstruye las comisiones de TODAS las ventas a partir de sus cobros reales.
  //
  // POR QUÉ HAY UN BOTÓN. Las comisiones se insertaban sin `tenant_id` (columna NOT NULL) y el error
  // se descartaba, así que TODO cobro anterior al arreglo dejó su comisión sin escribir. Arreglar el
  // código no rellena lo perdido: hay que reconciliar. La ruta existía pero solo se podía disparar a
  // mano con un fetch desde la consola del navegador, que no es sitio para una reparación contable.
  //
  // Es idempotente: no toca comisiones liquidadas ni las negativas de devoluciones, así que se puede
  // pulsar las veces que haga falta (y hay que hacerlo si se corta por el límite de 60s de la
  // función: continúa donde estaba).
  const [reconciling, setReconciling] = useState(false)

  const handleReconcileAll = async () => {
    setReconciling(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/sales/reconcile-all`, { method: 'POST' })
      const d = (await res.json().catch(() => ({}))) as {
        error?: string
        sales?: number
        created?: number
        deleted?: number
      }
      if (!res.ok) {
        // 502/504 = la función agotó sus 60s. Parte del trabajo SÍ se aplicó (cada venta se
        // reconcilia y se guarda por separado), así que decir solo "error" mandaría a pensar que no
        // se hizo nada. Al ser idempotente, volver a pulsar continúa donde se quedó.
        if (res.status === 504 || res.status === 502) {
          toast.warning('Se reparó una parte y se agotó el tiempo', {
            description: 'Vuelve a pulsar para continuar: no duplica nada.',
          })
          fetchCommissions()
          fetchFuture()
          return
        }
        toast.error('No se pudo reparar', { description: d?.error })
        return
      }
      const creadas = d.created ?? 0
      const borradas = d.deleted ?? 0
      if (creadas === 0 && borradas === 0) {
        toast.success(`Nada que reparar: las ${d.sales ?? 0} ventas ya cuadran`)
      } else {
        toast.success(`Reparadas ${d.sales ?? 0} ventas`, {
          description: `${creadas} comisiones reconstruidas${borradas ? `, ${borradas} recalculadas` : ''}`,
        })
      }
      fetchCommissions()
      fetchFuture()
    } catch (err) {
      toast.error('No se pudo reparar', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setReconciling(false)
    }
  }

  // Meses disponibles (a partir de liquidation_month) para el select de filtro
  const availableMonths = useMemo(() => {
    const set = new Set<string>()
    commissions.forEach((c) => {
      const src = c.liquidation_month || c.created_at
      if (!src) return
      const key = String(src).slice(0, 7) // YYYY-MM
      set.add(key)
    })
    return Array.from(set).sort().reverse()
  }, [commissions])

  const monthLabel = (key: string) => {
    const [y, m] = key.split('-')
    const d = new Date(Number(y), Number(m) - 1, 1)
    return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
  }

  const periodRange = useMemo(
    () => getPeriodRange(periodPreset, customFrom, customTo),
    [periodPreset, customFrom, customTo]
  )

  const filteredCommissions = useMemo(() => {
    const nq = normalizeText(q.trim())
    return commissions.filter((c) => {
      if (nq) {
        const member = normalizeText(c.users?.full_name || '')
        const sales = c.sales as { contacts?: { full_name?: string } | null } | null
        const contact = normalizeText(sales?.contacts?.full_name || '')
        if (!member.includes(nq) && !contact.includes(nq)) return false
      }

      const dateSrc = c.liquidation_month || c.created_at
      const monthKey = dateSrc ? String(dateSrc).slice(0, 7) : ''

      if (filterMonth !== 'all' && monthKey !== filterMonth) return false

      if (filterMember !== 'all' && c.user_id !== filterMember) return false

      if (filterType !== 'all' && c.participant_type !== filterType) return false

      if (periodPreset !== 'all') {
        const relevant = c.created_at ? new Date(c.created_at) : null
        if (!relevant) return false
        if (periodRange.from && relevant < periodRange.from) return false
        if (periodRange.to && relevant > periodRange.to) return false
      }

      return true
    })
  }, [commissions, q, filterMonth, filterMember, filterType, periodPreset, periodRange])

  // Base del resumen MES A MES: persona/tipo/búsqueda sí, fecha NO (el eje del resumen es el mes).
  const scopedCommissions = useMemo(() => {
    const nq = normalizeText(q.trim())
    return commissions.filter((c) => {
      if (nq) {
        const sales = c.sales as { contacts?: { full_name?: string } | null } | null
        if (
          !normalizeText(c.users?.full_name || '').includes(nq) &&
          !normalizeText(sales?.contacts?.full_name || '').includes(nq)
        )
          return false
      }
      if (filterMember !== 'all' && c.user_id !== filterMember) return false
      if (filterType !== 'all' && c.participant_type !== filterType) return false
      return true
    })
  }, [commissions, q, filterMember, filterType])

  // Atajos de persona del resumen: quien tiene comisiones generadas o por cobrar (solo admin/director).
  const personasResumen = useMemo(() => {
    if (!canApprove) return []
    const byId = new Map<string, string>()
    for (const c of commissions) if (c.user_id) byId.set(c.user_id, c.users?.full_name || 'Sin nombre')
    for (const f of future) if (!f.exento && f.userId) byId.set(f.userId, f.userName || 'Sin nombre')
    return [...byId.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [canApprove, commissions, future])

  // Importe sugerido para la factura de cada mes (solo quien no administra sube la suya): lo ya generado, sin previsión.
  const sugerenciasFactura = useMemo(() => {
    const out: Record<string, number> = {}
    if (canApprove) return out
    for (const m of construirResumenMensual(commissions, future, commissions)) {
      const generado = Math.round((m.total - m.prevista) * 100) / 100
      if (generado > 0) out[m.month] = generado
    }
    return out
  }, [canApprove, commissions, future])

  const filtrarPorMes = (month: string) => {
    setFilterMonth(month)
    setPeriodPreset('all')
    document.getElementById('listado-comisiones')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const hasActiveFilters =
    !!q || filterMonth !== 'all' || filterMember !== 'all' || filterType !== 'all' || periodPreset !== 'all'

  const clearFilters = () => {
    setQ('')
    setFilterMonth('all')
    setMemberFilter('all')
    setFilterType('all')
    setPeriodPreset('all')
    setCustomFrom('')
    setCustomTo('')
  }

  const periodFileTag = useMemo(() => {
    if (periodPreset === 'all') return 'todas'
    if (periodPreset === 'custom') {
      return `${customFrom || 'inicio'}_a_${customTo || 'fin'}`
    }
    return periodPreset
  }, [periodPreset, customFrom, customTo])

  const handleExportCSV = () => {
    const headers = ['Fecha', 'Miembro', 'Tipo', 'Estado', 'Direccion', 'Importe', 'Venta']
    const rows = filteredCommissions.map((c) => [
      c.created_at ? new Date(c.created_at).toLocaleDateString('es-ES') : '',
      c.users?.full_name ?? '',
      PARTICIPANT_LABELS[c.participant_type] ?? c.participant_type,
      c.status,
      c.direction,
      c.commission_amount,
      c.sale_id ?? '',
    ])
    downloadCSV(`comisiones_${periodFileTag}.csv`, headers, rows)
  }

  const pending = useMemo(
    () => filteredCommissions.filter((c) => c.status === 'pending' && c.direction === 'positive'),
    [filteredCommissions]
  )
  const approved = useMemo(
    () => filteredCommissions.filter((c) => c.status === 'approved' && c.direction === 'positive'),
    [filteredCommissions]
  )
  const liquidated = useMemo(() => filteredCommissions.filter((c) => c.status === 'liquidated'), [filteredCommissions])
  const negative = useMemo(() => filteredCommissions.filter((c) => c.direction === 'negative'), [filteredCommissions])

  // Comisiones FUTURAS (por cobrar): proyección de las cuotas pendientes (autofinanciado/Sequra)
  const filteredFuture = useMemo(
    () =>
      future.filter((f) => {
        if (filterMember !== 'all' && f.userId !== filterMember) return false
        if (filterType !== 'all' && f.participantType !== filterType) return false
        return true
      }),
    [future, filterMember, filterType]
  )
  // AVISO DE EXENCIONES (users.pays_commissions=false): las cuotas de ventas con closer/setter
  // exento se listan con importe 0 para que nadie espere esa comisión. El KPI "Futuras" solo
  // suma lo proyectable; las exentas se cuentan aparte para el banner.
  const futurasExentas = filteredFuture.filter((f) => f.exento)
  // KPIs generales del filtro aplicado (todas las comisiones que cumplen el filtro, sin distinguir tab)
  const handleBatchStatus = async (action: 'approve' | 'liquidate', ids: string[]) => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/commissions/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ids }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; count?: number }
      if (!res.ok) {
        toast.error(action === 'approve' ? 'Error al aprobar comisiones' : 'Error al liquidar comisiones', {
          description: data.error,
        })
        return
      }
      toast.success(
        action === 'approve'
          ? `${data.count ?? ids.length} comisión(es) aprobada(s)`
          : `${data.count ?? ids.length} comisión(es) liquidada(s)`
      )
      fetchCommissions()
    } catch (err) {
      toast.error(action === 'approve' ? 'Error al aprobar comisiones' : 'Error al liquidar comisiones', {
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  const abrirFactura = (path: string) =>
    openSignedStorageFile('facturas', path, (message) =>
      toast.error('No se pudo abrir la factura', { description: message })
    )
  const handleApprove = (ids: string[]) => handleBatchStatus('approve', ids)
  const handleLiquidate = (ids: string[]) => handleBatchStatus('liquidate', ids)

  // Equipo comisionable sin ninguna comisión todavía: el panel «Rendimiento por persona» los enseña a 0 para poder
  // abrir su perfil y su enlace. Solo administración, y respetando los filtros de persona, tipo y búsqueda.
  const personasSinFilas = useMemo<PersonaComisionable[]>(() => {
    if (!canApprove) return []
    const nq = normalizeText(q.trim())
    return commissionableMembers.flatMap((m) => {
      const roleKey = Array.isArray(m.roles) ? m.roles[0]?.key : m.roles?.key
      if (!roleKey || !['setter', 'closer', 'cold_caller', 'affiliate'].includes(roleKey)) return []
      if (m.is_active === false) return []
      if (filterMember !== 'all' && m.id !== filterMember) return []
      if (filterType !== 'all' && filterType !== roleKey) return []
      if (nq && !normalizeText(m.full_name || '').includes(nq)) return []
      return [{ userId: m.id, name: m.full_name, participantType: roleKey as ParticipantType }]
    })
  }, [canApprove, commissionableMembers, filterMember, filterType, q])

  const selectedMember = filterMember === 'all' ? null : (members.find((member) => member.id === filterMember) ?? null)
  const selectedCommissionableMember =
    filterMember === 'all' ? null : (commissionableMembers.find((member) => member.id === filterMember) ?? null)
  const ownCommissionableMember = canApprove
    ? null
    : (commissionableMembers.find((member) => member.id === currentUserId) ?? null)
  const linkOwner = selectedCommissionableMember ?? ownCommissionableMember
  const linkOwnerRole = linkOwner
    ? Array.isArray(linkOwner.roles)
      ? linkOwner.roles[0]?.key
      : linkOwner.roles?.key
    : null
  const linkOwnerCode = linkOwner?.tracking_code || linkOwner?.affiliate_code || null
  // Destinos del enlace personal de una persona: primero las plantillas de SU rol (p. ej. la agenda de setters) y
  // después las campañas activas. Un único cálculo para el perfil y para el panel por persona.
  const enlacesDe = (roleKey: string | null | undefined, code: string | null | undefined) => {
    if (!roleKey || !code) return []
    return [
      ...linkTemplates
        .filter((template) => template.applies_to?.includes(roleKey))
        .map((template) => ({
          id: `template:${template.id}`,
          name: template.name,
          url: enlaceDeRol(template.base_url, roleKey, code),
        })),
      ...activeCampaigns.map((campaign) => ({
        id: `campaign:${campaign.id}`,
        name: campaign.name,
        url: enlaceDeRol(campaign.base_url, roleKey, code),
      })),
    ].filter((link, index, links) => links.findIndex((candidate) => candidate.url === link.url) === index)
  }
  const selectedMemberLinks = enlacesDe(linkOwnerRole, linkOwnerCode)
  const activeMemberLink =
    selectedMemberLinks.find((link) => link.id === selectedLinkId) ?? selectedMemberLinks[0] ?? null

  // Enlace personal de cada persona del equipo comisionable, para enseñarlo en el propio panel sin abrir el perfil.
  // Si falta algo se dice qué (código de atribución o destino del enlace) en vez de dejar la fila muda.
  const enlacesPorPersona = (() => {
    const mapa: Record<string, EnlacePanel> = {}
    if (!canApprove) return mapa
    for (const m of commissionableMembers) {
      const roleKey = Array.isArray(m.roles) ? m.roles[0]?.key : m.roles?.key
      if (!roleKey || !['setter', 'closer', 'cold_caller', 'affiliate'].includes(roleKey)) continue
      const code = m.tracking_code || m.affiliate_code || null
      const primero = enlacesDe(roleKey, code)[0]
      mapa[m.id] = primero
        ? { url: primero.url, nombre: primero.name, motivo: null }
        : { url: null, nombre: null, motivo: code ? 'sin_destino' : 'sin_codigo' }
    }
    return mapa
  })()

  const copyMemberLink = async () => {
    if (!activeMemberLink) return
    try {
      await navigator.clipboard.writeText(activeMemberLink.url)
      setCopiedLink(true)
      toast.success('Enlace personal copiado', { description: activeMemberLink.name })
      setTimeout(() => setCopiedLink(false), 2000)
    } catch {
      toast.error('No se pudo copiar el enlace')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {selectedMember && canApprove && (
            <Link
              href={`/${tenant}/marketing/afiliados/afiliados`}
              className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Volver al equipo
            </Link>
          )}
          <h1 className="text-2xl font-bold text-foreground">
            {selectedMember && canApprove ? `Perfil de comisiones · ${selectedMember.full_name}` : 'Comisiones'}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {selectedMember && canApprove
              ? 'Ventas, cobros, liquidaciones, ajustes y facturas de esta persona.'
              : canApprove
                ? 'Gestión de comisiones del equipo'
                : 'Tus comisiones'}
          </p>
        </div>
        {canApprove && (
          <Button variant="outline" size="sm" onClick={handleReconcileAll} disabled={reconciling}>
            {reconciling ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Wrench className="w-3.5 h-3.5 mr-1.5" />
            )}
            {reconciling ? 'Reparando…' : 'Reparar comisiones'}
          </Button>
        )}
      </div>
      {canApprove && (
        <p className="text-muted-foreground -mt-4 text-xs">
          &quot;Reparar comisiones&quot; reconstruye las comisiones de todas las ventas a partir de sus cobros reales.
          Úsalo si un cobro no generó su comisión. No toca las ya liquidadas y se puede repetir sin duplicar nada.
        </p>
      )}

      <CommissionMonthlyStatement
        rows={scopedCommissions}
        basis={commissions}
        future={filteredFuture}
        futureError={futureError}
        loading={loading}
        personas={personasResumen}
        selectedMemberId={filterMember}
        esEquipo={canApprove && filterMember === 'all'}
        personal={!canApprove}
        impagos={impagosVencidos(filteredFuture)}
        // El que paga ve cada mes por lo que se GENERA (diciembre = lo cobrado en diciembre, se paga en enero) y los
        // meses cuyo pago ya pasó salen pagados. Cada persona sigue viendo lo suyo como hasta ahora.
        base={canApprove ? 'cobro' : 'pago'}
        pagoPasadoCuentaComoPagado={canApprove}
        onSelectMember={setMemberFilter}
        onFilterMonth={filtrarPorMes}
        onRetryFuture={fetchFuture}
      />

      {linkOwner && (selectedMember || !canApprove) && (
        <section className="rounded-2xl border border-brand-500/30 bg-card p-5" aria-labelledby="member-link-title">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500/15 text-brand-300">
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="member-link-title" className="text-sm font-semibold text-foreground">
                    {selectedMember
                      ? `Enlace para atribuir ventas a ${selectedMember.full_name}`
                      : 'Tu enlace personal de atribución'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Compártelo tal cual. El parámetro personal identifica el origen en contactos, agendas y ventas.
                  </p>
                </div>
              </div>
            </div>

            {activeMemberLink ? (
              <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row lg:max-w-2xl">
                {selectedMemberLinks.length > 1 && (
                  <Select value={activeMemberLink.id} onValueChange={setSelectedLinkId}>
                    <SelectTrigger className="h-10 bg-background sm:w-52" aria-label="Destino del enlace">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedMemberLinks.map((link) => (
                        <SelectItem key={link.id} value={link.id}>
                          {link.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <div className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
                  <span className="block truncate" title={activeMemberLink.url}>
                    {activeMemberLink.url}
                  </span>
                </div>
                <Button type="button" onClick={copyMemberLink} className="shrink-0">
                  {copiedLink ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copiedLink ? 'Copiado' : 'Copiar enlace'}
                </Button>
                <Button variant="outline" size="icon" asChild title="Abrir enlace">
                  <a href={activeMemberLink.url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" />
                    <span className="sr-only">Abrir enlace</span>
                  </a>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
                <p className="text-sm text-amber-300">
                  {linkOwnerCode
                    ? 'Falta definir el destino del enlace para este rol.'
                    : 'Este miembro todavía no tiene código de atribución.'}
                </p>
                <Button variant="outline" size="sm" asChild>
                  <Link href={linkOwnerCode ? `/${tenant}/recursos/enlaces` : `/${tenant}/settings/users`}>
                    {linkOwnerCode ? 'Ver enlaces y recursos' : 'Generar código'}
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Filtros */}
      <div className="rounded-lg border border-border bg-card/50 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-foreground">Filtros</span>
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground hover:text-foreground"
                onClick={clearFilters}
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Limpiar filtros
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleExportCSV}>
              <Download className="w-3.5 h-3.5 mr-1" />
              Exportar CSV
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1.5 lg:col-span-2">
            <Label className="text-xs text-muted-foreground">Buscar</Label>
            <SearchBox value={q} onChange={setQ} placeholder="Miembro o cliente..." className="w-full" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Periodo</Label>
            <Select value={periodPreset} onValueChange={(v) => setPeriodPreset(v as PeriodPreset)}>
              <SelectTrigger className="bg-muted border-border h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                {PERIOD_PRESETS_MESES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PERIOD_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {periodPreset === 'custom' && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs text-muted-foreground">Rango de meses</Label>
              <MonthRangeInputs from={customFrom} to={customTo} onFromChange={setCustomFrom} onToChange={setCustomTo} />
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Mes de liquidación</Label>
            <Select value={filterMonth} onValueChange={setFilterMonth}>
              <SelectTrigger className="bg-muted border-border h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los meses</SelectItem>
                {availableMonths.map((m) => (
                  <SelectItem key={m} value={m} className="capitalize">
                    {monthLabel(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {canApprove && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Colaborador / miembro</Label>
              <Select value={filterMember} onValueChange={setMemberFilter}>
                <SelectTrigger className="bg-muted border-border h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">Todos</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Tipo / colaboradora</Label>
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="bg-muted border-border h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos</SelectItem>
                {!esColaborador && <SelectItem value="setter">Setter</SelectItem>}
                {!esColaborador && <SelectItem value="closer">Closer</SelectItem>}
                <SelectItem value="affiliate">Colaborador (clásico)</SelectItem>
                <SelectItem value="collaborator">Colaborador</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <CommissionControlCenter
        rows={filteredCommissions}
        future={filteredFuture}
        futureError={futureError}
        loading={loading}
        restricted={esColaborador}
        tenant={tenant}
        personasSinFilas={personasSinFilas}
        enlaces={enlacesPorPersona}
      />

      {canApprove && filterMember !== 'all' && ['affiliate', 'collaborator', 'all'].includes(filterType) && (
        <CollaboratorSalesReview
          rows={filteredCommissions.filter(
            (row) => row.participant_type === 'affiliate' || row.participant_type === 'collaborator'
          )}
          memberName={members.find((member) => member.id === filterMember)?.full_name || 'colaborador'}
          tenant={tenant}
          userId={filterMember}
          onAdjusted={() => {
            fetchCommissions()
            fetchFuture()
          }}
        />
      )}

      {/* Facturas debajo del control operativo: son evidencia del pago, no el punto de entrada. */}
      {currentUserId && (
        <CommissionInvoicePanel
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          members={members}
          focusUserId={canApprove && filterMember !== 'all' ? filterMember : undefined}
          sugerencias={sugerenciasFactura}
          libro={
            canApprove
              ? filterMember !== 'all'
                ? commissions.filter((c) => c.user_id === filterMember)
                : commissions
              : undefined
          }
        />
      )}

      <Tabs defaultValue="pending" id="listado-comisiones" className="scroll-mt-4">
        <TabsList className="bg-card border border-border">
          <TabsTrigger value="pending">
            Pendientes
            {pending.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{pending.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="approved">
            Aprobadas
            {approved.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{approved.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="liquidated">
            Liquidadas
            {liquidated.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{liquidated.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="future">
            Futuras
            {filteredFuture.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{filteredFuture.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="negative">
            Negativas
            {negative.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{negative.length}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="mt-4">
          {loading ? (
            <Skeleton className="h-48" />
          ) : (
            <CommissionsPorPersona
              commissions={pending}
              facturas={facturasMes}
              canApprove={canApprove}
              onApprove={handleApprove}
              onOpenInvoice={abrirFactura}
            />
          )}
        </TabsContent>
        <TabsContent value="approved" className="mt-4">
          {loading ? (
            <Skeleton className="h-48" />
          ) : (
            <CommissionsPorPersona
              commissions={approved}
              facturas={facturasMes}
              canLiquidate={canApprove}
              onLiquidate={handleLiquidate}
              onOpenInvoice={abrirFactura}
            />
          )}
        </TabsContent>
        <TabsContent value="liquidated" className="mt-4">
          {loading ? (
            <Skeleton className="h-48" />
          ) : (
            <CommissionsPorPersona commissions={liquidated} facturas={facturasMes} onOpenInvoice={abrirFactura} />
          )}
        </TabsContent>
        <TabsContent value="future" className="mt-4">
          <p className="text-xs text-muted-foreground mb-2">
            Comisión <span className="text-amber-400 font-medium">esperada</span> de las cuotas que el cliente aún tiene
            que pagar (autofinanciado / Sequra), más las cuotas de un plan{' '}
            <span className="text-blue-400 font-medium">personalizado</span> ya cobradas pero en revisión manual de
            cobros. Se convierte en comisión real cuando se cobra (o, en revisión, cuando el equipo la aprueba).{' '}
            <span className="text-emerald-400 font-medium">Nuevo</span> = primera cuota de ventas que aún no han
            cobrado; <span className="text-sky-400 font-medium">recurrente</span> = cuotas del plan de ventas que ya
            cobraron (el MRR que sostiene el negocio).
          </p>
          {futurasExentas.length > 0 && (
            <div role="note" className="mb-3 rounded-lg border border-zinc-500/30 bg-zinc-500/10 px-4 py-2.5 text-sm">
              <span className="font-medium text-zinc-300">
                ⚠ {futurasExentas.length} comision(es) futuras marcadas como exentas:
              </span>{' '}
              <span className="text-muted-foreground">
                la persona está marcada como “no comisiona” en Settings › Usuarios (p. ej. un socio), así que el motor
                nunca las generará. Se muestran con importe 0 para que nadie espere ese pago.
              </span>
            </div>
          )}
          {/* El fallo de carga se declara visible: sin banner, un 500 se ve igual que
              "todavía no hay cuotas por cobrar" (bug S1 confirmado con captura). */}
          {futureError ? (
            <div
              role="alert"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm"
            >
              <span>
                <span className="font-medium text-red-300">No se pudieron leer las comisiones futuras</span>{' '}
                <span className="text-muted-foreground">({futureError})</span> — hasta que cargue, el listado y las
                sumas de esta sección no son fiables.
              </span>
              <button
                type="button"
                onClick={() => fetchFuture()}
                className="text-xs font-medium underline shrink-0 hover:text-foreground"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="divide-y divide-border max-h-[520px] overflow-y-auto">
                {filteredFuture.length === 0 ? (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    No hay comisiones futuras por cobrar
                  </div>
                ) : (
                  filteredFuture
                    .slice()
                    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                    .map((f) => (
                      <div
                        key={`${f.installmentId}-${f.userId}-${f.participantType}`}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-card/40"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs text-muted-foreground shrink-0 w-20">
                            {new Date(f.dueDate).toLocaleDateString('es-ES', {
                              day: '2-digit',
                              month: 'short',
                              year: '2-digit',
                            })}
                          </span>
                          <span className="text-sm text-foreground truncate">{f.userName}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize shrink-0">
                            {PARTICIPANT_LABELS[f.participantType] ?? f.participantType}
                          </span>
                          {f.tipo === 'nuevo' && (
                            <span
                              className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 shrink-0"
                              title="Primera cuota de una venta que aún no ha cobrado nada"
                            >
                              Nuevo
                            </span>
                          )}
                          {f.tipo === 'recurrente' && (
                            <span
                              className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 shrink-0"
                              title="Cuota del plan de una venta que ya ha cobrado (MRR)"
                            >
                              Recurrente
                            </span>
                          )}
                          {f.exento ? (
                            <span
                              className="text-xs px-2 py-0.5 rounded-full bg-zinc-500/20 text-zinc-400 shrink-0"
                              title="Persona exenta de comisiones (Settings › Usuarios): el motor nunca generará este pago"
                            >
                              Exenta
                            </span>
                          ) : null}
                          {f.source === 'review' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 shrink-0">
                              En revisión
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground truncate hidden sm:inline">{f.contact}</span>
                        </div>
                        <div className="flex items-center gap-4 shrink-0">
                          <span className="text-xs text-muted-foreground">{f.percent}%</span>
                          {f.exento ? (
                            <span
                              className="text-sm font-medium text-zinc-500 line-through"
                              title="Exenta: no se generará"
                            >
                              {formatCurrency((f.base * f.percent) / 100)}
                            </span>
                          ) : (
                            <span className="text-sm font-medium text-amber-400">{formatCurrency(f.amount)}</span>
                          )}
                          {f.source === 'review' && canReview && f.collectionId && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              disabled={approvingReview === f.collectionId}
                              onClick={() => handleApproveReview(f.collectionId!)}
                            >
                              {approvingReview === f.collectionId ? 'Aprobando...' : 'Aprobar'}
                            </Button>
                          )}
                          <Link
                            href={`/${tenant}/ventas/registro/${f.saleId}`}
                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                          >
                            Venta
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="negative" className="mt-4">
          {loading ? <Skeleton className="h-48" /> : <CommissionsTable commissions={negative} canApprove={false} />}
        </TabsContent>
      </Tabs>

      {/* Detalle plano con enlace directo a la venta, para dejar clara la trazabilidad comision -> venta */}
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-card/50">
          <h2 className="text-sm font-medium text-foreground">Detalle: comision y venta asociada</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cada comision proviene de una venta concreta. Haz clic para verla.
          </p>
        </div>
        <div className="divide-y divide-border max-h-[420px] overflow-y-auto">
          {loading ? (
            <div className="p-4 text-sm text-muted-foreground">Cargando...</div>
          ) : filteredCommissions.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No hay comisiones para los filtros seleccionados
            </div>
          ) : (
            filteredCommissions.map((c) => (
              <div key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-card/40">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-sm text-foreground truncate">{c.users?.full_name || '—'}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize shrink-0">
                    {PARTICIPANT_LABELS[c.participant_type] ?? c.participant_type}
                  </span>
                  <span className="text-xs text-muted-foreground shrink-0">{c.status}</span>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span
                    className={`text-sm font-medium ${c.direction === 'negative' ? 'text-red-400' : 'text-emerald-400'}`}
                  >
                    {c.direction === 'negative' ? '-' : ''}
                    {formatCurrency(c.commission_amount)}
                  </span>
                  {c.sale_id ? (
                    <Link
                      href={`/${tenant}/ventas/registro/${c.sale_id}`}
                      className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                    >
                      Venta
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">Sin venta</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
