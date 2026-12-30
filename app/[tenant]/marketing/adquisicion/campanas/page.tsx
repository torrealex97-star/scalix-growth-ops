'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/client'
import { Radio, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { Chips, MenuFila } from '@/components/cobros/tabla'
import { Plegado } from '@/components/marketing/graficas'
import { ResumenCampanas } from '@/components/marketing/ResumenCampanas'
import { DetalleAnuncios, TablaCampanas } from '@/components/marketing/TablaCampanas'
import { filasCampanas } from '@/lib/marketing/retorno'
import type { Campaign } from '@/lib/types/database'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { getPeriodRange, inPeriod, PERIOD_LABELS, type PeriodPreset } from '@/lib/filters/period'
import { useUrlFilters } from '@/lib/filters/use-url-filters'
import { readEnum } from '@/lib/filters/url-state'
import type { CampaignTargets } from '@/components/os/AdsFunnelPanel'
import { businessToday } from '@/lib/dates/business'
import { MultiSelect } from '@/components/ui/multi-select'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { useCuentasMetaActivas } from '@/lib/meta/use-cuentas-activas'
import { DEFAULT_PERIOD } from '@/lib/filters/period'
import { useCobradoAtribuido } from '@/lib/hooks/useCobradoAtribuido'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// Valores por defecto de los filtros: cuando uno está en su valor por defecto NO se escribe en la
// URL, así el enlace limpio sigue siendo limpio.
// Paneles con gráficas (recharts) y vistas pesadas: se cargan al abrirse la sección, no en el
// JS inicial de la página. El esqueleto reserva el alto para que no haya salto de diseño.
const AdsFunnelPanel = dynamic(() => import('@/components/os/AdsFunnelPanel').then((m) => m.AdsFunnelPanel), {
  ssr: false,
  loading: () => <Skeleton className="h-[520px] w-full" />,
})
const DailyMetricsPanel = dynamic(() => import('@/components/os/DailyMetricsPanel').then((m) => m.DailyMetricsPanel), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full" />,
})
const AdsTable = dynamic(() => import('@/components/os/AdsTable').then((m) => m.AdsTable), {
  ssr: false,
  loading: () => <Skeleton className="h-80 w-full" />,
})
const MetaAdsView = dynamic(() => import('@/components/os/MetaAdsView').then((m) => m.MetaAdsView), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
})
const RevenueAttributionView = dynamic(
  () => import('@/components/os/RevenueAttributionView').then((m) => m.RevenueAttributionView),
  { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> }
)

const FILTROS_POR_DEFECTO = { period: DEFAULT_PERIOD, account: 'all', channel: 'all' }
const PRESETS_VALIDOS = Object.keys(PERIOD_LABELS) as PeriodPreset[]

// Gasto y métricas de ads agregadas por campaña dentro del rango seleccionado (campaign_daily).
type RangeMetrics = {
  spend: number
  impressions: number
  clicks: number
  leads: number
  reach: number
  link_clicks: number
  landing_views: number
  // Contactos únicos del CRM atribuidos a la campaña dentro del rango (misma unidad que funnel_leads).
  leadsCrm: number
}

const CHANNELS = [
  { value: 'meta_ads', label: 'Meta Ads' },
  { value: 'google_ads', label: 'Google Ads' },
  { value: 'tiktok_ads', label: 'TikTok Ads' },
  { value: 'youtube_ads', label: 'YouTube Ads' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'otro', label: 'Otro' },
] as const

const TYPES = [
  { value: 'prospeccion', label: 'Prospección' },
  { value: 'retargeting', label: 'Retargeting' },
  { value: 'lookalike', label: 'Lookalike' },
  { value: 'brand', label: 'Brand' },
] as const

const STATUSES = [
  { value: 'activa', label: 'Activa' },
  { value: 'pausada', label: 'Pausada' },
  { value: 'finalizada', label: 'Finalizada' },
] as const

const channelLabel = (v: string) => CHANNELS.find((c) => c.value === v)?.label || v
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null)

type NewCampaign = {
  name: string
  channel: string
  type: string
  start_date: string
  end_date: string
  budget: string
  adspend: string
  impressions: string
  clicks: string
  leads_generated: string
  ad_source: string
  notes: string
}

const emptyForm: NewCampaign = {
  name: '',
  channel: 'meta_ads',
  type: 'prospeccion',
  start_date: '',
  end_date: '',
  budget: '',
  adspend: '',
  impressions: '',
  clicks: '',
  leads_generated: '',
  ad_source: '',
  notes: '',
}

type QuickEdit = {
  adspend: string
  impressions: string
  clicks: string
  leads_generated: string
}

const currentPeriod = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function CampaignsPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const cuentas = useCuentasMetaActivas(tenant)
  const [items, setItems] = useState<Campaign[]>([])
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  // Los roles a los que la base de datos deja crear campañas. A adscripción se las rechazaba (ficha C-11).
  const puedeCrear =
    !!sesion && (sesion.isSuperAdmin || ['admin', 'director', 'manager', 'marketing'].includes(sesion.rol ?? ''))
  const [nc, setNc] = useState<NewCampaign>(emptyForm)
  const [editing, setEditing] = useState<Campaign | null>(null)
  const [qe, setQe] = useState<QuickEdit>({ adspend: '', impressions: '', clicks: '', leads_generated: '' })
  const [savingEdit, setSavingEdit] = useState(false)
  const [accountingIds, setAccountingIds] = useState<Record<string, boolean>>({})
  const [postingId, setPostingId] = useState<string | null>(null)
  // Los filtros arrancan desde la URL (§6): refrescar o mandar el enlace conserva el contexto, y
  // antes volvía a "Todo / Todas las cuentas" sin avisar, así que dos personas podían creer que
  // miraban lo mismo con periodos distintos.
  const urlFilters = useUrlFilters(FILTROS_POR_DEFECTO)
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(() =>
    readEnum(urlFilters.get('period'), PRESETS_VALIDOS, DEFAULT_PERIOD)
  )
  const [customFrom, setCustomFrom] = useState(() => urlFilters.get('from') ?? '')
  const [customTo, setCustomTo] = useState(() => urlFilters.get('to') ?? '')
  const [accountFilter, setAccountFilter] = useState<string>(() => urlFilters.get('account') ?? 'all')
  const [canalFilter, setCanalFilter] = useState<string>(() => urlFilters.get('channel') ?? 'all')
  const [estadoFilter, setEstadoFilter] = useState<'all' | Campaign['status']>('all')
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>(() => {
    const raw = urlFilters.get('campaign')
    return raw ? raw.split(',').filter(Boolean) : []
  })
  const [rangeMap, setRangeMap] = useState<Record<string, RangeMetrics> | null>(null)
  // Gasto del periodo sin campaña del catálogo (para declarar cobertura junto a ROAS/CAC).
  const [spendScope, setSpendScope] = useState<{ spendSinCampana: number; spendTotal: number } | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [syncingDaily, setSyncingDaily] = useState(false)
  const [migrating, setMigrating] = useState(false)
  const view = readEnum(urlFilters.get('view'), ['revenue', 'meta', 'campaigns', 'ads'] as const, 'revenue')
  const setView = (v: typeof view) => urlFilters.set({ view: v === 'revenue' ? null : v })
  const [syncingAds, setSyncingAds] = useState(false)
  const [adsVersion, setAdsVersion] = useState(0)
  const [targets, setTargets] = useState<CampaignTargets | null>(null)
  const [showTargets, setShowTargets] = useState(false)
  const [targetsForm, setTargetsForm] = useState({ target_roas: '', target_cac: '', target_cpl: '' })
  const [savingTargets, setSavingTargets] = useState(false)
  // Renames de Meta detectados por los utm históricos de los contactos asignados:
  // { campaignId: { previos, conteo } } — deriva del endpoint de nombres previos.
  const [previosMap, setPreviosMap] = useState<Record<string, { previos: string[]; conteo: Record<string, number> }>>(
    {}
  )

  const period = useMemo(() => currentPeriod(), [])

  const isAdmin = role === 'admin' || role === 'director' || role === 'manager' || role === 'marketing'

  const lastSync = useMemo(() => {
    const times = items.map((c) => c.synced_at).filter(Boolean) as string[]
    return times.length ? times.sort().slice(-1)[0] : null
  }, [items])

  // "Desde el lanzamiento" = la primera fecha con datos reales de esta subcuenta, no una fecha
  // inventada. Si todavía no hay campañas, se queda sin límite inferior (todo lo disponible).
  const launchDate = useMemo(() => {
    const fechas = items.map((c) => c.start_date).filter(Boolean) as string[]
    return fechas.length ? fechas.sort()[0] : null
  }, [items])

  // UN solo rango para KPIs, gráficas, funnel y tabla (§5): si cada panel calculara el suyo,
  // podrían discrepar sin que nada lo delate.
  const range = useMemo(
    () => getPeriodRange(periodPreset, customFrom, customTo, { launchDate }),
    [periodPreset, customFrom, customTo, launchDate]
  )

  // Escribir los filtros en la URL. Va en un efecto para que también quede reflejado lo que se
  // cambia desde los paneles, no solo desde la barra.
  useEffect(() => {
    urlFilters.set({
      period: periodPreset,
      from: periodPreset === 'custom' || periodPreset === 'day' ? customFrom : '',
      to: periodPreset === 'custom' ? customTo : '',
      account: accountFilter,
      channel: canalFilter,
      campaign: selectedCampaignIds.join(','),
    })
  }, [periodPreset, customFrom, customTo, accountFilter, canalFilter, selectedCampaignIds, urlFilters])

  // Campañas filtradas por las cuentas configuradas en Integraciones (no todas las que ve el token).
  const itemsDeCuentas = useMemo(() => cuentas.filtrar(items), [items, cuentas])
  const canales = useMemo(() => [...new Set(itemsDeCuentas.map((c) => c.channel as string))], [itemsDeCuentas])
  const itemsFiltrados = useMemo(
    () => (canalFilter === 'all' ? itemsDeCuentas : itemsDeCuentas.filter((c) => c.channel === canalFilter)),
    [itemsDeCuentas, canalFilter]
  )

  // Cuentas publicitarias presentes (para el desplegable de filtro). Solo campañas
  // de las cuentas configuradas en Integraciones. Se muestran por NOMBRE
  // (account_name), con fallback al id act_XXX si aún no se sincronizó el nombre.
  const accounts = useMemo(() => {
    const byId = new Map<string, string>()
    for (const c of itemsFiltrados) {
      if (!c.account_id) continue
      const label = c.account_name || byId.get(c.account_id) || c.account_id
      byId.set(c.account_id, label)
    }
    return Array.from(byId.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [itemsFiltrados])

  // Fechas del rango en formato YYYY-MM-DD (local) para el endpoint de gasto por rango.
  const rangeFrom = useMemo(() => (range.from ? businessToday(range.from) : null), [range.from])
  const rangeTo = useMemo(() => (range.to ? businessToday(range.to) : null), [range.to])

  // Ámbito del gasto que se pide a spend-range: la cuenta y las campañas seleccionadas en la
  // pantalla, las mismas que ve el embudo de Ads. Antes se pedía el gasto global de todas las
  // cuentas activas aunque el ROAS estuviera filtrado, y los dos números no hablaban del mismo ámbito.
  const spendParams = useMemo(() => {
    const p = new URLSearchParams()
    if (accountFilter !== 'all') p.set('account', accountFilter)
    if (selectedCampaignIds.length > 0) p.set('campaigns', selectedCampaignIds.join(','))
    const qs = p.toString()
    return qs ? `&${qs}` : ''
  }, [accountFilter, selectedCampaignIds])

  // Gasto REAL del periodo (campaign_daily). Solo cuando hay un periodo activo (no "Todo").
  // Cuando no hay periodo, mostramos el total histórico (adspend de la campaña) como siempre.
  useEffect(() => {
    if (periodPreset === 'all' || !rangeFrom || !rangeTo) {
      setRangeMap(null)
      setSpendScope(null)
      return
    }
    let active = true
    ;(async () => {
      try {
        const res = await fetch(
          `/api/${tenant}/evergreen/meta/spend-range?from=${rangeFrom}&to=${rangeTo}${spendParams}`
        )
        const json = await res.json()
        if (active) {
          setRangeMap(res.ok ? (json.byCampaign ?? {}) : {})
          setSpendScope(
            res.ok
              ? { spendSinCampana: Number(json.spendSinCampana) || 0, spendTotal: Number(json.spendTotal) || 0 }
              : null
          )
        }
      } catch {
        if (active) {
          setRangeMap({})
          setSpendScope(null)
        }
      }
    })()
    return () => {
      active = false
    }
  }, [periodPreset, rangeFrom, rangeTo, tenant, spendParams])

  // ¿Tenemos serie diaria para este rango? Si aún no se ha sincronizado (mapa vacío), caemos al
  // comportamiento anterior (filtro por fecha de inicio) para no dejar la página en blanco.
  const hasDaily = !!rangeMap && Object.keys(rangeMap).length > 0
  const periodActive = periodPreset !== 'all'

  const campaignOptions = useMemo(
    () =>
      itemsFiltrados
        .filter((c) => accountFilter === 'all' || c.account_id === accountFilter)
        .map((c) => ({ value: c.id, label: c.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [itemsFiltrados, accountFilter]
  )

  const scopedItems = useMemo(
    () =>
      itemsFiltrados.filter(
        (campaign) =>
          (accountFilter === 'all' || campaign.account_id === accountFilter) &&
          (selectedCampaignIds.length === 0 || selectedCampaignIds.includes(campaign.id))
      ),
    [accountFilter, itemsFiltrados, selectedCampaignIds]
  )

  const filteredItems = useMemo(
    () =>
      itemsFiltrados.filter((c) => {
        if (accountFilter !== 'all' && c.account_id !== accountFilter) return false
        if (selectedCampaignIds.length && !selectedCampaignIds.includes(c.id)) return false
        if (!periodActive) return true
        // Periodo activo: si hay serie diaria, una campaña Meta entra si TUVO gasto en el rango;
        // las manuales (sin serie) se filtran por su fecha de inicio. Sin serie aún → fecha inicio.
        if (hasDaily && c.provider === 'meta') return !!rangeMap![c.id]
        // Sin fecha de inicio cuenta la de creación: si no, una campaña recién creada desaparecía de la lista (C-04).
        return inPeriod(c.start_date ?? c.created_at, range)
      }),
    [itemsFiltrados, range, accountFilter, selectedCampaignIds, periodActive, hasDaily, rangeMap]
  )

  // Métricas mostradas: dentro de un periodo con serie diaria, se sustituyen gasto/impresiones/
  // clics/leads por los del rango; fuera de eso, se usan los totales históricos de la campaña.
  const displayItems = useMemo(() => {
    if (!periodActive || !hasDaily) return filteredItems
    return filteredItems.map((c) => {
      const d = rangeMap![c.id]
      if (!d) return c
      // Todas las métricas nativas de ads (las que tienen serie diaria) se reemplazan por las del
      // rango, de modo que alcance, clics de enlace y visitas a la página —y sus derivadas (CPC,
      // CTR, % de carga, coste por visita)— reflejen el periodo, no solo el gasto.
      return {
        ...c,
        adspend: d.spend,
        impressions: d.impressions,
        clicks: d.clicks,
        meta_leads: d.leads,
        // Los leads del embudo también mandan en el periodo: sin esto se quedaba el acumulado
        // histórico de funnel_leads mientras gasto y agendas sí cambiaban de rango.
        funnel_leads: d.leadsCrm ?? 0,
        leads_generated: d.leads,
        reach: d.reach,
        link_clicks: d.link_clicks,
        landing_views: d.landing_views,
      }
    })
  }, [filteredItems, periodActive, hasDaily, rangeMap])

  const revenueCampaignIds = useMemo(() => {
    return scopedItems.filter((campaign) => campaign.provider === 'meta').map((campaign) => campaign.id)
  }, [scopedItems])

  // Solo en la pestaña que lo enseña: es la lectura más cara de la pantalla.
  const cobrado = useCobradoAtribuido(tenant, revenueCampaignIds, rangeFrom, rangeTo, view === 'campaigns' && !loading)

  // Fuera quedan solo campañas sin gasto en el periodo: eso solo se sabe con la serie diaria (o mirando «Todo»).
  const filas = useMemo(
    () => filasCampanas(displayItems, periodActive && hasDaily ? scopedItems : [], cobrado.filas),
    [displayItems, scopedItems, periodActive, hasDaily, cobrado.filas]
  )
  const filasVisibles = estadoFilter === 'all' ? filas : filas.filter((f) => f.campana.status === estadoFilter)
  // El embudo de detalle usa las mismas personas deduplicadas que el CRM: agendas, asistencias y
  // cierres son contactos únicos, no filas de cita ni de venta; los leads salen de `funnel_leads`.
  const itemsConResultado = useMemo(
    () =>
      filas.map(({ campana, resultado }) =>
        resultado
          ? {
              ...campana,
              appointments_count: resultado.peopleBooked,
              shows_count: resultado.peopleShows,
              sales_count: resultado.peopleSales,
            }
          : campana
      ),
    [filas]
  )

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('campaigns')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
    if (error) toast.error('Error al cargar campañas', { description: error.message })
    const campaigns = (data as Campaign[]) || []
    setItems(campaigns)
    setLoading(false)

    if (campaigns.length > 0) {
      const sources = campaigns.map((c) => `campaign:${c.id}`)
      const { data: exps, error: expErr } = await supabase
        .from('expenses')
        .select('auto_source')
        .eq('tenant_id', tenantId)
        .eq('period', period)
        .in('auto_source', sources)
      if (!expErr && exps) {
        const map: Record<string, boolean> = {}
        for (const e of exps as { auto_source: string | null }[]) {
          if (e.auto_source) map[e.auto_source] = true
        }
        setAccountingIds(map)
      }
    }
    // tenantId filtra la consulta y el periodo filtra el gasto declarado: ambos son parte del dato.
  }, [period, tenantId])
  useEffect(() => {
    load()
  }, [load])

  const loadTargets = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/settings/campaign-targets`)
      if (!res.ok) return
      const json = (await res.json()) as CampaignTargets
      setTargets(json)
      setTargetsForm({
        target_roas: json.target_roas?.toString() ?? '',
        target_cac: json.target_cac?.toString() ?? '',
        target_cpl: json.target_cpl?.toString() ?? '',
      })
    } catch {
      // Sin objetivos configurados: los KPIs se muestran sin alerta, no es un error.
    }
  }, [tenant])
  useEffect(() => {
    loadTargets()
  }, [loadTargets])

  const loadPrevios = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/meta/campaigns/nombres-previos`)
      if (!res.ok) return
      const json = (await res.json()) as { byCampaign: typeof previosMap }
      setPreviosMap(json.byCampaign ?? {})
    } catch {
      // Sin nombres previos el badge simplemente no aparece: no es un error de la página.
    }
  }, [tenant])
  useEffect(() => {
    loadPrevios()
  }, [loadPrevios])

  const saveTargets = async () => {
    setSavingTargets(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/settings/campaign-targets`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_roas: targetsForm.target_roas || null,
          target_cac: targetsForm.target_cac || null,
          target_cpl: targetsForm.target_cpl || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error al guardar objetivos')
      toast.success('Objetivos actualizados')
      setShowTargets(false)
      loadTargets()
    } catch (e) {
      toast.error('No se pudieron guardar los objetivos', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setSavingTargets(false)
    }
  }

  useEffect(() => {
    setRole(sesion?.rol ?? null)
  }, [sesion])

  const runSync = async () => {
    setSyncing(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/meta/sync`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar')
      toast.success('Sincronizado con Meta', {
        description: `${json.synced} campañas${json.accounts > 1 ? ` · ${json.accounts} cuentas` : ''} · ${formatCurrency(json.totalSpend)} gasto · ${json.totalMetaLeads} leads Meta · ${formatCurrency(json.monthSpend)} contabilizado en ${period}`,
      })
      load()
      // Refresca también la serie de gasto diario (para los filtros por periodo) en segundo plano.
      fetch(`/api/${tenant}/evergreen/meta/daily-sync`, { method: 'POST' }).catch(() => {})
    } catch (e) {
      toast.error('No se pudo sincronizar con Meta', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setSyncing(false)
    }
  }

  const runDailySync = async () => {
    setSyncingDaily(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/meta/daily-sync`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar el gasto diario')
      toast.success('Gasto diario sincronizado', { description: `${json.daysSynced} días · ${json.accounts} cuentas` })
      // Si hay un periodo activo, recarga el mapa de gasto del rango.
      if (periodPreset !== 'all' && range.from && range.to) {
        const r = await fetch(
          `/api/${tenant}/evergreen/meta/spend-range?from=${businessToday(range.from)}&to=${businessToday(range.to)}${spendParams}`
        )
        const j = await r.json()
        if (r.ok) {
          setRangeMap(j.byCampaign ?? {})
          setSpendScope({
            spendSinCampana: Number(j.spendSinCampana) || 0,
            spendTotal: Number(j.spendTotal) || 0,
          })
        }
      }
    } catch (e) {
      toast.error('No se pudo sincronizar el gasto diario', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setSyncingDaily(false)
    }
  }

  const runMigrate = async () => {
    setMigrating(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/admin/migrate-meta`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error en la migración')
      toast.success('Migración Meta aplicada', { description: 'Ya puedes sincronizar campañas.' })
    } catch (e) {
      toast.error('No se pudo aplicar la migración', { description: e instanceof Error ? e.message : undefined })
    } finally {
      setMigrating(false)
    }
  }

  const runAdsSync = async () => {
    setSyncingAds(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/meta/ads-sync`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar anuncios')
      toast.success('Anuncios sincronizados', {
        description: `${json.adsSynced} anuncios · ${json.accounts} cuenta(s)`,
      })
      setAdsVersion((v) => v + 1)
    } catch (e) {
      toast.error('No se pudieron sincronizar los anuncios', {
        description: e instanceof Error ? e.message : undefined,
      })
    } finally {
      setSyncingAds(false)
    }
  }

  const updateStatus = async (id: string, status: string) => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('campaigns')
      .update({ status })
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .select('id')
    // Sin permiso, la base de datos no da error: devuelve cero filas.
    if (error || !data?.length) {
      toast.error('No se pudo cambiar el estado')
      return
    }
    setItems((prev) => prev.map((c) => (c.id === id ? { ...c, status: status as Campaign['status'] } : c)))
    toast.success('Estado cambiado')
  }

  // Campaña manual: el servidor apunta en Finanzas lo que toca a este mes, también si quien guarda es marketing
  // (la base de datos solo deja escribir gastos a dirección). Devuelve el mensaje de error, o null si fue bien.
  const apuntarGasto = async (campaignId: string): Promise<string | null> => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/campanas/gasto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) return json.error || 'No se pudo apuntar el gasto'
      setAccountingIds((prev) => ({ ...prev, [`campaign:${campaignId}`]: true }))
      return null
    } catch {
      return 'No se pudo conectar'
    }
  }
  const PEDIR_A_DIRECCION = 'Pide a dirección que pulse «Contabilizar en gastos».'

  const create = async () => {
    if (!nc.name.trim()) {
      toast.error('Pon un nombre')
      return
    }
    const supabase = createClient()
    const adspendNum = nc.adspend ? Number(nc.adspend) : 0
    const { data: created, error } = await supabase
      .from('campaigns')
      .insert({
        tenant_id: tenantId,
        name: nc.name.trim(),
        channel: nc.channel,
        type: nc.type || null,
        start_date: nc.start_date || null,
        end_date: nc.end_date || null,
        budget: nc.budget ? Number(nc.budget) : 0,
        adspend: adspendNum,
        impressions: nc.impressions ? Number(nc.impressions) : 0,
        clicks: nc.clicks ? Number(nc.clicks) : 0,
        leads_generated: nc.leads_generated ? Number(nc.leads_generated) : 0,
        status: 'activa',
        ad_source: nc.ad_source || null,
        notes: nc.notes || null,
        created_by: sesion?.userId ?? null,
      })
      .select('id, name')
      .single()
    if (error) {
      toast.error('Error al crear', { description: error.message })
      return
    }
    // El gasto llega solo a Finanzas. Si falla, se dice: sin aviso, el beneficio saldría mejor de lo real.
    const fallo = created && adspendNum > 0 ? await apuntarGasto(created.id as string) : null
    if (fallo) toast.warning('Campaña creada, pero su gasto no está en Finanzas', { description: PEDIR_A_DIRECCION })
    else toast.success('Campaña creada')
    setShowNew(false)
    setNc(emptyForm)
    // La lista está en su pestaña; la pantalla abre en atribución, donde lo recién creado no se ve (ficha C-20).
    setView('campaigns')
    load()
  }

  const openEdit = (c: Campaign) => {
    setEditing(c)
    setQe({
      adspend: String(c.adspend ?? 0),
      impressions: String(c.impressions ?? 0),
      clicks: String(c.clicks ?? 0),
      leads_generated: String(c.leads_generated ?? 0),
    })
  }

  const saveEdit = async () => {
    if (!editing) return
    setSavingEdit(true)
    const supabase = createClient()
    const payload = {
      adspend: qe.adspend ? Number(qe.adspend) : 0,
      impressions: qe.impressions ? Number(qe.impressions) : 0,
      clicks: qe.clicks ? Number(qe.clicks) : 0,
      leads_generated: qe.leads_generated ? Number(qe.leads_generated) : 0,
    }
    const { error } = await supabase.from('campaigns').update(payload).eq('id', editing.id)
    if (error) {
      setSavingEdit(false)
      toast.error('No se pudo actualizar', { description: error.message })
      return
    }
    // Finanzas sigue al gasto editado, también si se corrige a 0. Volver a guardar lo mismo reintenta el apunte.
    const llevaGasto = payload.adspend > 0 || (Number(editing.adspend) || 0) > 0
    const fallo = llevaGasto ? await apuntarGasto(editing.id) : null
    setSavingEdit(false)
    if (fallo)
      toast.warning('Datos actualizados, pero su gasto no está al día en Finanzas', { description: PEDIR_A_DIRECCION })
    else toast.success('Datos actualizados')
    setEditing(null)
    load()
  }

  // Solo campañas manuales: el gasto de Meta lo apunta su sincronización, mes a mes. Este botón ponía en el mes el
  // total histórico de la campaña (ficha C-16).
  const postToExpenses = async (c: Campaign) => {
    setPostingId(c.id)
    const fallo = await apuntarGasto(c.id)
    setPostingId(null)
    if (fallo) toast.error('No se pudo contabilizar el gasto', { description: fallo })
    else toast.success('Gasto contabilizado', { description: `Llevado a Gastos / P&L de ${period}` })
  }

  const totalAdspend = displayItems.reduce((s, c) => s + (c.adspend || 0), 0)
  const totalFollowers = displayItems.reduce((s, c) => s + (c.followers || 0), 0)
  const costPerFollower = div(totalAdspend, totalFollowers)
  const cuantas = (e: Campaign['status']) => filas.filter((f) => f.campana.status === e).length
  const verAnuncios = (c: Campaign) => {
    setSelectedCampaignIds([c.id])
    setView('ads')
  }

  return (
    <div className="dashboard-surface space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Radio className="w-6 h-6 text-brand-400" /> Campañas
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            ¿Qué campaña trae llamadas y dinero, y cuál solo gasta?
            {lastSync && (
              <span className="ml-2 text-muted-foreground">
                · Meta sincronizado{' '}
                {new Date(lastSync).toLocaleString('es-ES', {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center xl:w-auto xl:justify-end">
          {isAdmin && (
            <div className="flex items-center gap-2">
              <button
                onClick={runSync}
                disabled={syncing}
                title="Traer campañas, gasto y leads desde Meta ahora"
                className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-50 sm:flex-none"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Sincronizando…' : 'Sincronizar'}
              </button>
              <MenuFila
                etiqueta="Más acciones de campañas"
                className="h-[38px] w-[38px] border border-border bg-card"
                acciones={[
                  {
                    texto: syncingAds ? 'Trayendo anuncios…' : 'Traer el detalle por anuncio',
                    onClick: runAdsSync,
                    disabled: syncingAds,
                  },
                  {
                    texto: syncingDaily ? 'Trayendo gasto…' : 'Traer el gasto de cada día',
                    onClick: runDailySync,
                    disabled: syncingDaily,
                  },
                  { texto: 'Objetivos de rendimiento', onClick: () => setShowTargets(true) },
                  {
                    texto: migrating ? 'Preparando…' : 'Preparar base de datos de Meta',
                    onClick: runMigrate,
                    disabled: migrating,
                  },
                ]}
              />
            </div>
          )}
          {puedeCrear && (
            <button
              onClick={() => setShowNew(true)}
              className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground hover:bg-primary/90 sm:w-auto"
            >
              <Plus className="w-4 h-4" /> Nueva campaña
            </button>
          )}
        </div>
      </div>

      <div className="flex w-full flex-wrap rounded-lg border border-border bg-card p-1 text-sm sm:inline-flex sm:w-auto sm:flex-nowrap">
        <button
          onClick={() => setView('revenue')}
          className={`shrink-0 px-4 py-1.5 rounded-md transition ${view === 'revenue' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Embudo CRM
        </button>
        <button
          onClick={() => setView('meta')}
          className={`shrink-0 px-4 py-1.5 rounded-md transition ${view === 'meta' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Análisis Meta
        </button>
        <button
          onClick={() => setView('campaigns')}
          className={`shrink-0 px-4 py-1.5 rounded-md transition ${view === 'campaigns' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Campañas
        </button>
        <button
          onClick={() => setView('ads')}
          className={`shrink-0 px-4 py-1.5 rounded-md transition ${view === 'ads' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Anuncios
        </button>
      </div>

      <PeriodFilterBar
        enLinea
        preset={periodPreset}
        onPresetChange={setPeriodPreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        onClear={() => {
          setPeriodPreset('all')
          setCustomFrom('')
          setCustomTo('')
          setAccountFilter('all')
          setCanalFilter('all')
          setSelectedCampaignIds([])
        }}
        hasActiveFilters={
          periodPreset !== 'all' || accountFilter !== 'all' || canalFilter !== 'all' || selectedCampaignIds.length > 0
        }
      >
        <div className="w-full min-w-0 sm:w-56">
          <MultiSelect
            options={campaignOptions}
            value={selectedCampaignIds}
            onChange={setSelectedCampaignIds}
            placeholder="Campañas"
            allLabel="Todas las campañas"
            searchPlaceholder="Buscar campaña…"
            className="h-9 w-full min-w-0"
          />
        </div>
        {accounts.length > 1 && (
          <select
            aria-label="Cuenta publicitaria"
            value={accountFilter}
            onChange={(e) => {
              setAccountFilter(e.target.value)
              setSelectedCampaignIds([])
            }}
            className={filtroCls}
          >
            <option value="all">Todas las cuentas</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        )}
        {(canales.length > 1 || canalFilter !== 'all') && (
          <select
            aria-label="Canal"
            value={canalFilter}
            onChange={(e) => {
              setCanalFilter(e.target.value)
              setAccountFilter('all')
              setSelectedCampaignIds([])
            }}
            className={filtroCls}
          >
            <option value="all">Todos los canales</option>
            {CHANNELS.filter((c) => canales.includes(c.value) || c.value === canalFilter).map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        )}
      </PeriodFilterBar>

      {view === 'revenue' && (
        <RevenueAttributionView
          tenant={tenant}
          rangeFrom={rangeFrom}
          rangeTo={rangeTo}
          campaignIds={revenueCampaignIds}
        />
      )}

      {view === 'meta' && (
        <MetaAdsView
          tenant={tenant}
          campaigns={scopedItems.map((c) => ({
            id: c.id,
            name: c.name,
            provider: c.provider,
            account_id: c.account_id,
          }))}
          rangeFrom={rangeFrom}
          rangeTo={rangeTo}
          periodActive={periodActive}
        />
      )}

      {view === 'ads' && (
        <AdsTable
          tenant={tenant}
          campaigns={itemsFiltrados}
          accounts={accounts}
          version={adsVersion}
          incluyeCuenta={cuentas.incluye}
          rangeFrom={rangeFrom}
          rangeTo={rangeTo}
          accountFilter={accountFilter}
          selectedCampaignIds={selectedCampaignIds}
        />
      )}

      {view === 'campaigns' &&
        (loading ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            <ResumenCampanas filas={filas} estado={cobrado.estado} />

            <Chips
              etiqueta="Estado de la campaña"
              valor={estadoFilter}
              onCambio={setEstadoFilter}
              opciones={[
                { key: 'all', label: 'Todas', n: filas.length },
                { key: 'activa', label: 'Activas', n: cuantas('activa') },
                { key: 'pausada', label: 'Pausadas', n: cuantas('pausada') },
                { key: 'finalizada', label: 'Finalizadas', n: cuantas('finalizada') },
              ]}
            />

            <TablaCampanas
              filas={filasVisibles}
              estado={cobrado.estado}
              vacio={
                items.length === 0
                  ? 'Aún no hay campañas. Conecta Meta o crea la primera.'
                  : 'Ninguna campaña con estos filtros.'
              }
              objetivoRoas={targets?.target_roas ?? null}
              objetivoCpl={targets?.target_cpl ?? null}
              detalle={(c) =>
                [
                  channelLabel(c.channel).replace(' Ads', ''),
                  (STATUSES.find((e) => e.value === c.status)?.label ?? c.status).toLowerCase(),
                  accounts.length > 1 && (c.account_name || c.account_id),
                ]
                  .filter(Boolean)
                  .join(' · ')
              }
              previos={(c) => (c.provider === 'meta' ? (previosMap[c.id]?.previos ?? []) : [])}
              onAbrir={verAnuncios}
              acciones={(c) => [
                c.provider === 'meta' && { texto: 'Ver sus anuncios', onClick: () => verAnuncios(c) },
                c.provider !== 'meta' && puedeCrear && { texto: 'Editar gasto y leads', onClick: () => openEdit(c) },
                c.provider !== 'meta' &&
                  puedeCrear && {
                    texto: accountingIds[`campaign:${c.id}`] ? 'Actualizar en gastos' : 'Contabilizar en gastos',
                    onClick: () => postToExpenses(c),
                    disabled: postingId === c.id,
                  },
                ...STATUSES.filter((e) => puedeCrear && e.value !== c.status).map((e) => ({
                  texto: `Marcar como ${e.label.toLowerCase()}`,
                  onClick: () => updateStatus(c.id, e.value),
                })),
              ]}
            />

            <DailyMetricsPanel
              from={rangeFrom ?? (launchDate ? businessToday(new Date(launchDate)) : null)}
              to={rangeTo ?? businessToday(new Date())}
            />

            <Plegado
              titulo="Detalle de los anuncios"
              resumen={
                <span className="hidden sm:inline">
                  CPM, CPC, CTR
                  {totalFollowers > 0 &&
                    ` · ${formatNumber(totalFollowers)} seguidores${
                      costPerFollower === null ? '' : ` a ${formatCurrency(costPerFollower)}`
                    }`}
                </span>
              }
            >
              <div className="space-y-4 p-4">
                <AdsFunnelPanel
                  campaigns={itemsConResultado}
                  targets={targets}
                  cobrado={cobrado}
                  gastoSinCampana={spendScope}
                />
                <DetalleAnuncios
                  filas={filasVisibles}
                  contabilizada={(c) => !!accountingIds[`campaign:${c.id}`]}
                  periodo={period}
                />
                <p className="text-xs text-muted-foreground">
                  Las campañas de Meta se actualizan y se apuntan solas en Finanzas. En las manuales, edita su gasto y
                  sus leads desde el menú de la fila: al guardar, lo que toca a este mes pasa solo a Finanzas.
                </p>
              </div>
            </Plegado>
          </>
        ))}

      <Dialog open={showTargets} onOpenChange={(o) => !o && setShowTargets(false)}>
        <DialogContent className="w-full max-w-md gap-3 p-5">
          <DialogHeader>
            <DialogTitle className="text-foreground font-semibold">Objetivos de rendimiento</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Se usan para pintar en verde/ámbar/rojo los KPIs del embudo de ads. Deja vacío el que no quieras vigilar.
          </p>
          <div>
            <label className="text-xs text-muted-foreground">ROAS objetivo, con lo cobrado (mínimo, ej. 3 = 3x)</label>
            <input
              type="number"
              step="0.01"
              value={targetsForm.target_roas}
              onChange={(e) => setTargetsForm({ ...targetsForm, target_roas: e.target.value })}
              placeholder="Sin objetivo"
              className={cls}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Coste por cierre objetivo (máximo, €)</label>
            <input
              type="number"
              step="0.01"
              value={targetsForm.target_cac}
              onChange={(e) => setTargetsForm({ ...targetsForm, target_cac: e.target.value })}
              placeholder="Sin objetivo"
              className={cls}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">CPL objetivo (máximo, €)</label>
            <input
              type="number"
              step="0.01"
              value={targetsForm.target_cpl}
              onChange={(e) => setTargetsForm({ ...targetsForm, target_cpl: e.target.value })}
              placeholder="Sin objetivo"
              className={cls}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setShowTargets(false)} className="px-3 py-2 text-sm text-muted-foreground">
              Cancelar
            </button>
            <button
              onClick={saveTargets}
              disabled={savingTargets}
              className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg disabled:opacity-50"
            >
              {savingTargets ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="w-full max-w-md gap-3 p-5">
            <DialogHeader>
              <DialogTitle className="text-foreground font-semibold">Actualizar {editing.name}</DialogTitle>
            </DialogHeader>
            <div>
              <label className="text-xs text-muted-foreground">Gasto real acumulado (€)</label>
              <input
                type="number"
                step="0.01"
                value={qe.adspend}
                onChange={(e) => setQe({ ...qe, adspend: e.target.value })}
                placeholder="0.00"
                className={cls}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-muted-foreground">Impresiones</label>
                <input
                  type="number"
                  value={qe.impressions}
                  onChange={(e) => setQe({ ...qe, impressions: e.target.value })}
                  placeholder="0"
                  className={cls}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Clics</label>
                <input
                  type="number"
                  value={qe.clicks}
                  onChange={(e) => setQe({ ...qe, clicks: e.target.value })}
                  placeholder="0"
                  className={cls}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Leads</label>
                <input
                  type="number"
                  value={qe.leads_generated}
                  onChange={(e) => setQe({ ...qe, leads_generated: e.target.value })}
                  placeholder="0"
                  className={cls}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Escribe el gasto total de la campaña. Al guardar, lo que corresponde a este mes pasa solo a Finanzas.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setEditing(null)} className="px-3 py-2 text-sm text-muted-foreground">
                Cancelar
              </button>
              <button
                onClick={saveEdit}
                disabled={savingEdit}
                className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg disabled:opacity-50"
              >
                {savingEdit ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={showNew} onOpenChange={(o) => !o && setShowNew(false)}>
        <DialogContent className="w-full max-w-lg gap-3 p-5 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground font-semibold">Nueva campaña</DialogTitle>
          </DialogHeader>
          <input
            value={nc.name}
            onChange={(e) => setNc({ ...nc, name: e.target.value })}
            placeholder="Nombre de la campaña"
            className={cls}
          />
          <div className="grid grid-cols-2 gap-3">
            <select value={nc.channel} onChange={(e) => setNc({ ...nc, channel: e.target.value })} className={cls}>
              {CHANNELS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select value={nc.type} onChange={(e) => setNc({ ...nc, type: e.target.value })} className={cls}>
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Fecha inicio</label>
              <input
                type="date"
                value={nc.start_date}
                onChange={(e) => setNc({ ...nc, start_date: e.target.value })}
                className={cls}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Fecha fin</label>
              <input
                type="date"
                value={nc.end_date}
                onChange={(e) => setNc({ ...nc, end_date: e.target.value })}
                className={cls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Presupuesto (€)</label>
              <input
                type="number"
                step="0.01"
                value={nc.budget}
                onChange={(e) => setNc({ ...nc, budget: e.target.value })}
                placeholder="0.00"
                className={cls}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Gasto real (€)</label>
              <input
                type="number"
                step="0.01"
                value={nc.adspend}
                onChange={(e) => setNc({ ...nc, adspend: e.target.value })}
                placeholder="0.00"
                className={cls}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Impresiones</label>
              <input
                type="number"
                value={nc.impressions}
                onChange={(e) => setNc({ ...nc, impressions: e.target.value })}
                placeholder="0"
                className={cls}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Clics</label>
              <input
                type="number"
                value={nc.clicks}
                onChange={(e) => setNc({ ...nc, clicks: e.target.value })}
                placeholder="0"
                className={cls}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Leads</label>
              <input
                type="number"
                value={nc.leads_generated}
                onChange={(e) => setNc({ ...nc, leads_generated: e.target.value })}
                placeholder="0"
                className={cls}
              />
            </div>
          </div>
          <input
            value={nc.ad_source}
            onChange={(e) => setNc({ ...nc, ad_source: e.target.value })}
            placeholder="Fuente del anuncio (ad_source)"
            className={cls}
          />
          <textarea
            value={nc.notes}
            onChange={(e) => setNc({ ...nc, notes: e.target.value })}
            rows={2}
            placeholder="Notas"
            className={cls}
          />
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setShowNew(false)} className="px-3 py-2 text-sm text-muted-foreground">
              Cancelar
            </button>
            <button onClick={create} className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg">
              Crear
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand-500'

const filtroCls =
  'h-9 w-full rounded-lg border border-border bg-muted px-3 text-sm text-foreground focus:border-brand-500 focus:outline-none sm:w-auto'
