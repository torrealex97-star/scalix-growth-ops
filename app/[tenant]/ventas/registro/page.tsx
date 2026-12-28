'use client'

import { useParamUrl } from '@/lib/hooks/useParamUrl'
import { tenantUsersQuery } from '@/lib/users'
import { Skeleton } from '@/components/ui/skeleton'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { SelectorMes } from '@/components/collaborators/SelectorMes'
import { useMesColaborador } from '@/components/collaborators/useMesColaborador'
import { limitesDeMes } from '@/lib/commissions/meses'
import { filtroDeLoMio } from '@/lib/collaborators/scope'
import { PaymentInbox } from '@/components/sales/PaymentInbox'
import { DeDondeVienen, VendidoEnPeriodo } from '@/components/sales/ResumenVentas'
import { TuComision } from '@/components/commissions/TuComision'
import { SalesTable, type ComisionDeVenta } from '@/components/sales/SalesTable'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ChevronDown, Download, Plus, ShoppingCart } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { toast } from 'sonner'
import { formatDate, formatCurrency } from '@/lib/utils'
import type { SaleWithRelations, User, Product, SaleStatus } from '@/lib/types/database'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import {
  DEFAULT_PERIOD,
  downloadCSV,
  getPeriodRange,
  inPeriod,
  PERIOD_LABELS,
  PERIOD_PRESETS_STANDARD,
  periodFileTag,
  toDateInputValue,
  type PeriodPreset,
} from '@/lib/filters/period'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { StripePendientesAviso } from '@/components/os/StripePendientesAviso'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { cuentaComoVenta } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { situacionDeVenta, type Situacion } from '@/lib/payments/cartera'
import type { CobroDeVenta, CuotaDeCalendario } from '@/lib/sales/cuotas-cubiertas'
import { serieVentas } from '@/lib/sales/serie-ventas'
import { interpretarRespuestaFuturas, type FilaFutura } from '@/lib/commissions/future-response'
import { comisionFutura, comisionPorEstado } from '@/lib/dashboard/setter'
import { fetchAllRows, leerTodas } from '@/lib/supabase/paginate'

type CobroFila = CobroDeVenta & { sale_id: string }
type ComisionFila = {
  sale_id: string | null
  commission_amount: number | string | null
  direction: string | null
  status: string
}
type CuotaFila = CuotaDeCalendario & { sale_id: string }

const STATUS_LABELS: Record<SaleStatus, string> = {
  active: 'Activa',
  refunded: 'Devuelta',
  partial_refund: 'Dev. Parcial',
  chargeback: 'Chargeback',
  cancelled: 'Cancelada',
}

// Normaliza el canal de origen (primer touch) a una etiqueta legible
function channelLabel(source: string | null | undefined): string {
  const s = (source || '').trim().toLowerCase()
  if (!s) return 'Directo / sin atribución'
  const map: Record<string, string> = {
    meta: 'Meta Ads',
    facebook: 'Meta Ads',
    fb: 'Meta Ads',
    instagram: 'Instagram',
    ig: 'Instagram',
    google: 'Google',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    calendly: 'Calendly',
    whatsapp: 'WhatsApp',
    organic: 'Orgánico',
    referral: 'Referido',
    afiliado: 'Colaboradora',
    affiliate: 'Colaboradora',
  }
  return map[s] ?? source!.trim()
}

export default function SalesPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const router = useRouter()
  const [sales, setSales] = useState<SaleWithRelations[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [products, setProducts] = useState<Product[]>([])
  // `null`: aún sin leer o ilegibles. Un hueco no es «0 € cobrados».
  const [pagos, setPagos] = useState<{ cobros: CobroFila[]; cuotas: CuotaFila[] } | null>(null)
  const [loading, setLoading] = useState(true)
  const [falloVentas, setFalloVentas] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  // Canal de origen por contacto (first-touch UTM source) → contact_id -> source
  const [channelByContact, setChannelByContact] = useState<Map<string, string>>(new Map())
  // Contactos cuyo origen es una colaboradora: ESE es su origen, no el UTM que también llevara.
  const [colabByContact, setColabByContact] = useState<Map<string, string>>(new Map())
  // Vista de colaboradora: solo lo suyo y sencillo (pagos, cuotas, reservas).
  // Se parte del rol de la sesión (ya disponible) para que ni la bandeja de pagos se monte mientras carga.
  const [esColab, setEsColab] = useState(sesion?.rol === 'affiliate')

  // LA SETTER ve sus ventas y lo que gana con ellas: sin equipo ni desglose por origen.
  const esSetter = sesion?.rol === 'setter'
  const esCloser = sesion?.rol === 'closer' && !sesion.isSuperAdmin
  const miId = sesion?.userId ?? ''
  const cobraComision = (sesion?.user as { pays_commissions?: boolean } | undefined)?.pays_commissions !== false
  // `undefined`: cargando. `null`: no se pudo leer; se dice, nunca se pinta 0.
  const [misComisiones, setMisComisiones] = useState<ComisionFila[] | null | undefined>(undefined)
  const [misFuturas, setMisFuturas] = useState<FilaFutura[] | null | undefined>(undefined)
  useEffect(() => {
    if (!esSetter || !cobraComision) return
    const ctrl = new AbortController()
    leerTodas(() =>
      createClient()
        .from('commissions')
        .select('sale_id, commission_amount, direction, status')
        .eq('tenant_id', tenantId)
        .eq('user_id', miId)
        .abortSignal(ctrl.signal)
        .order('id')
    ).then(({ data, error }) => {
      if (!ctrl.signal.aborted) setMisComisiones(error ? null : ((data ?? []) as unknown as ComisionFila[]))
    })
    fetch(`/api/${tenant}/evergreen/commissions/future`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        const r = interpretarRespuestaFuturas(j)
        setMisFuturas('rows' in r ? r.rows : null)
      })
      .catch(() => !ctrl.signal.aborted && setMisFuturas(null))
    return () => ctrl.abort()
  }, [esSetter, cobraComision, miId, tenant, tenantId])

  // Filters
  const [search, setSearch] = useState('')
  // El input va sin debounce (para que se sienta fluido al teclear); el filtrado usa la versión
  // debounced, así no se recalcula filteredSales (y no se re-renderiza toda la tabla) en cada
  // tecla, que es lo que se notaba como "se bloquea" al buscar con muchas ventas cargadas.
  const [debouncedSearch, setDebouncedSearch] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250)
    return () => clearTimeout(t)
  }, [search])
  const [statusFilter, setStatusFilter] = useParamUrl<string>('estado', 'all')
  const [setterFilter, setSetterFilter] = useParamUrl<string>('setter', 'all')
  const [closerFilter, setCloserFilter] = useParamUrl<string>('closer', 'all')
  const [productFilter, setProductFilter] = useParamUrl<string>('producto', 'all')
  const [dateFrom, setDateFrom] = useParamUrl<string>('desde', '')
  const [dateTo, setDateTo] = useParamUrl<string>('hasta', '')
  const [periodPreset, setPeriodPreset] = useParamUrl<PeriodPreset>(
    'periodo',
    DEFAULT_PERIOD,
    Object.keys(PERIOD_LABELS) as PeriodPreset[]
  )
  // Un solo filtro de fechas. Las fechas sueltas en el enlace (?desde=…) mandan: son «Personalizado».
  const preset: PeriodPreset = dateFrom || dateTo ? 'custom' : periodPreset
  const elegirPeriodo = (p: PeriodPreset) => {
    setPeriodPreset(p)
    if (p !== 'custom') {
      setDateFrom('')
      setDateTo('')
    }
  }

  useEffect(() => {
    const fetchData = async () => {
      const supabase = createClient()

      // Setter, closer y colaboradora: solo las ventas de sus leads. El RLS es el respaldo.
      const { esMia, atribuidos, recorta } = await filtroDeLoMio(supabase, tenantId, sesion)

      const salesQuery = supabase
        .from('sales')
        .select(
          `*, contacts(*), products(*), payment_plans(*), setter:setter_id(id, full_name), closer:closer_id(id, full_name), affiliate:affiliate_id(id, full_name)`
        )
        .eq('tenant_id', tenantId)
        .order('sale_date', { ascending: false })
      const [salesRes, usersRes, productsRes, attrRes, cobrosRes, cuotasRes] = await Promise.all([
        salesQuery,
        tenantUsersQuery(supabase, tenantId, '*, roles(key)').eq('is_active', true),
        supabase.from('products').select('*').eq('is_active', true).eq('tenant_id', tenantId),
        leerTodas(() =>
          supabase
            .from('contact_attributions')
            .select('contact_id, first_utm_source, utm_source, collaborator_id')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows<CobroFila>(() =>
          supabase
            .from('collections')
            .select('sale_id, gross_amount, status, expected_installment_id')
            .eq('tenant_id', tenantId)
            .eq('status', 'collected')
            .order('id')
        ),
        fetchAllRows<CuotaFila>(() =>
          supabase
            .from('sale_expected_installments')
            .select('id, sale_id, installment_number, due_date, expected_gross_amount, status, is_monitoring')
            .eq('tenant_id', tenantId)
            .neq('status', 'cancelled')
            .order('id')
        ),
      ])

      setFalloVentas(!!salesRes.error)
      if (salesRes.error) {
        toast.error('Error al cargar ventas', { description: salesRes.error.message })
      } else {
        setSales((salesRes.data as SaleWithRelations[]).filter(esMia))
      }
      // No se comprobaban estos errores: si RLS bloqueaba usuarios/productos para un rol no-admin,
      // los filtros de Setter/Closer/Producto se quedaban vacíos en silencio, sin avisar de nada.
      if (usersRes.error) toast.error('Error al cargar usuarios', { description: usersRes.error.message })
      if (productsRes.error) toast.error('Error al cargar productos', { description: productsRes.error.message })

      const falloPagos = cobrosRes.error ?? cuotasRes.error
      if (falloPagos) toast.error('No se pudieron leer los cobros', { description: falloPagos })
      // Solo los pagos de esas ventas: la tabla de cuotas la lee cualquiera de la subcuenta.
      const mias = new Set(((salesRes.data ?? []) as SaleWithRelations[]).filter(esMia).map((s) => s.id))
      const deMisVentas = <T extends { sale_id: string }>(filas: T[]) =>
        recorta ? filas.filter((f) => mias.has(f.sale_id)) : filas
      setPagos(falloPagos ? null : { cobros: deMisVentas(cobrosRes.rows), cuotas: deMisVentas(cuotasRes.rows) })

      // Mapa canal por contacto: primero first-touch, si no el utm_source suelto
      const chMap = new Map<string, string>()
      for (const a of (attrRes.data ?? []) as {
        contact_id: string
        first_utm_source: string | null
        utm_source: string | null
      }[]) {
        const src = a.first_utm_source || a.utm_source
        if (a.contact_id && src && !chMap.has(a.contact_id)) chMap.set(a.contact_id, src)
      }
      setChannelByContact(chMap)
      // Un closer con ficha de colaboradora sigue siendo closer: conserva su pantalla.
      setEsColab(sesion?.rol === 'affiliate' || (!!atribuidos && sesion?.rol !== 'closer' && sesion?.rol !== 'setter'))

      // Origen colaboradora: contact_attributions.collaborator_id manda sobre cualquier UTM.
      const colabIds = [
        ...new Set(
          ((attrRes.data ?? []) as { collaborator_id?: string | null }[])
            .map((a) => a.collaborator_id)
            .filter((x): x is string => !!x)
        ),
      ]
      const nombrePerfil = new Map<string, string>()
      if (colabIds.length > 0) {
        const { data: perfiles } = await supabase
          .from('collaborator_profiles')
          .select('id, code, users(full_name)')
          .eq('tenant_id', tenantId)
          .in('id', colabIds)
        for (const pf of (perfiles ?? []) as unknown as {
          id: string
          code: string | null
          users: { full_name: string | null } | { full_name: string | null }[] | null
        }[]) {
          const u = Array.isArray(pf.users) ? pf.users[0] : pf.users
          nombrePerfil.set(pf.id, u?.full_name || pf.code || 'Colaboradora')
        }
      }
      const colabMap = new Map<string, string>()
      for (const a of (attrRes.data ?? []) as { contact_id: string; collaborator_id?: string | null }[]) {
        if (a.contact_id && a.collaborator_id && !colabMap.has(a.contact_id)) {
          colabMap.set(a.contact_id, `Colaboradora · ${nombrePerfil.get(a.collaborator_id) ?? 'sin nombre'}`)
        }
      }
      setColabByContact(colabMap)

      setUsers(usersRes.data ?? [])
      setProducts(productsRes.data ?? [])
      setLoading(false)

      setIsAdmin(sesion?.rol === 'admin' || sesion?.rol === 'director')
    }

    fetchData()
  }, [tenantId, sesion])

  const setters = useMemo(
    () => users.filter((u) => (u as { roles?: { key?: string } }).roles?.key === 'setter'),
    [users]
  )
  const closers = useMemo(
    () => users.filter((u) => ['closer', 'admin'].includes((u as { roles?: { key?: string } }).roles?.key ?? '')),
    [users]
  )

  const handleSaleDeleted = useCallback((saleId: string) => {
    setSales((prev) => prev.filter((s) => s.id !== saleId))
  }, [])

  // COLABORADORA: el mismo selector único de mes que su Dashboard (por defecto el mes vencido), no el de «Este mes».
  const [mesColab, setMesColab] = useMesColaborador(tenant)
  const periodRange = useMemo(() => {
    if (esColab) {
      const { from, to } = limitesDeMes(mesColab)
      return getPeriodRange('custom', from, to)
    }
    return getPeriodRange(preset, dateFrom, dateTo)
  }, [esColab, mesColab, preset, dateFrom, dateTo])

  const filteredSales = useMemo(() => {
    const q = normalizeText(debouncedSearch.trim())
    return sales.filter((s) => {
      if (q) {
        const c = s.contacts as { full_name?: string | null; email?: string | null; phone?: string | null } | null
        const name = normalizeText(c?.full_name ?? '')
        const email = normalizeText(c?.email ?? '')
        const matchesText = name.includes(q) || email.includes(q)
        const matchesPhone = phoneMatches(c?.phone, debouncedSearch)
        if (!matchesText && !matchesPhone) return false
      }
      if (statusFilter !== 'all' && s.status !== statusFilter) return false
      if (setterFilter !== 'all' && s.setter_id !== setterFilter) return false
      if (closerFilter !== 'all' && s.closer_id !== closerFilter) return false
      if (productFilter !== 'all' && s.product_id !== productFilter) return false
      if (!inPeriod(s.sale_date, periodRange)) return false

      return true
    })
  }, [sales, debouncedSearch, statusFilter, setterFilter, closerFilter, productFilter, periodRange])

  // Canal de una venta: first-touch UTM del contacto → si no, lead_channel del contacto → Directo
  const channelOfSale = useCallback(
    (s: SaleWithRelations): string => {
      const colab = s.contact_id ? colabByContact.get(s.contact_id) : undefined
      if (colab) return colab
      const src =
        (s.contact_id && channelByContact.get(s.contact_id)) ||
        (s.contacts as { lead_channel?: string } | null)?.lead_channel
      return channelLabel(src)
    },
    [channelByContact, colabByContact]
  )

  // Desglose de ventas por canal (respeta los filtros aplicados)
  const salesByChannel = useMemo(() => {
    const map = new Map<string, { count: number; revenue: number }>()
    for (const s of filteredSales) {
      if (!cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s) })) continue
      const ch = channelOfSale(s)
      const cur = map.get(ch) ?? { count: 0, revenue: 0 }
      cur.count += 1
      cur.revenue += Number(s.gross_amount ?? 0)
      map.set(ch, cur)
    }
    return Array.from(map.entries())
      .map(([channel, v]) => ({ channel, ...v }))
      .sort((a, b) => b.revenue - a.revenue)
  }, [filteredSales, channelOfSale])

  const situaciones = useMemo(() => {
    if (!pagos) return null
    const cobros = new Map<string, CobroFila[]>()
    for (const c of pagos.cobros) cobros.set(c.sale_id, [...(cobros.get(c.sale_id) ?? []), c])
    const cuotas = new Map<string, CuotaFila[]>()
    for (const q of pagos.cuotas) cuotas.set(q.sale_id, [...(cuotas.get(q.sale_id) ?? []), q])
    const hoy = toDateInputValue()
    return new Map<string, Situacion>(
      sales.map((s) => [
        s.id,
        situacionDeVenta({
          precio: s.gross_amount,
          cobros: cobros.get(s.id) ?? [],
          cuotas: cuotas.get(s.id) ?? [],
          reservaAbierta: s.payment_plans?.method === 'reserva' && !s.reservation_completed_at,
          hoy,
        }),
      ])
    )
  }, [sales, pagos])

  const resumen = useMemo(() => {
    const reales = filteredSales.filter((s) => cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s) }))
    const hoy = toDateInputValue()
    const hasta = periodRange.to ? toDateInputValue(periodRange.to) : hoy
    return {
      ventas: reales.length,
      vendido: reales.reduce((t, s) => t + Number(s.gross_amount ?? 0), 0),
      cobrado: reales.reduce((t, s) => t + (situaciones?.get(s.id)?.cobrado ?? 0), 0),
      serie: serieVentas(
        reales.map((s) => ({ fecha: s.sale_date, importe: Number(s.gross_amount ?? 0) })),
        periodRange.from ? toDateInputValue(periodRange.from) : null,
        hasta < hoy ? hasta : hoy
      ),
    }
  }, [filteredSales, periodRange, situaciones])

  const comisionesPorVenta = useMemo(() => {
    if (!misComisiones) return null
    const mapa = new Map<string, ComisionDeVenta>()
    const de = (id: string) => {
      const v = mapa.get(id) ?? { generada: 0, futura: misFuturas ? 0 : null }
      mapa.set(id, v)
      return v
    }
    for (const s of sales) de(s.id)
    for (const c of misComisiones) {
      if (!c.sale_id || c.status === 'cancelled') continue
      de(c.sale_id).generada += Number(c.commission_amount || 0) * (c.direction === 'negative' ? -1 : 1)
    }
    for (const f of misFuturas ?? []) {
      if (f.userId !== miId || f.exento) continue
      const v = de(f.saleId)
      v.futura = (v.futura ?? 0) + Number(f.amount)
    }
    return mapa
  }, [misComisiones, misFuturas, sales, miId])
  const miComision = useMemo(() => {
    const ids = new Set(filteredSales.map((s) => s.id))
    return {
      comision: misComisiones && comisionPorEstado(misComisiones.filter((c) => c.sale_id && ids.has(c.sale_id))),
      futura: misFuturas ? comisionFutura(misFuturas, miId, ids) : misFuturas,
    }
  }, [filteredSales, misComisiones, misFuturas, miId])

  const nombreDe = (id: string) => users.find((u) => u.id === id)?.full_name ?? '—'
  const filtrosEquipo = [closerFilter, setterFilter].filter((f) => f !== 'all')

  const handleExportCSV = () => {
    const headers = [
      'Fecha',
      'Contacto',
      'Email',
      'Teléfono',
      'Canal',
      'Plan',
      'Importe',
      esSetter ? 'Tu comisión' : 'Setter',
      'Closer',
      'Estado',
    ]
    const rows = filteredSales.map((s) => [
      formatDate(s.sale_date),
      s.contacts?.full_name ?? '',
      s.contacts?.email ?? '',
      s.contacts?.phone ?? '',
      channelOfSale(s),
      s.payment_plans?.name ?? '',
      formatCurrency(s.gross_amount),
      esSetter ? (comisionesPorVenta?.get(s.id)?.generada ?? '') : (s.setter?.full_name ?? ''),
      s.closer?.full_name ?? '',
      s.status,
    ])
    downloadCSV(`ventas_${periodFileTag(preset, dateFrom, dateTo)}.csv`, headers, rows)
  }

  const filtros = (
    <div className="flex flex-wrap gap-3 items-center">
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Nombre, email o teléfono…"
        className="w-full sm:w-72"
      />

      {esColab ? (
        <SelectorMes value={mesColab} onChange={setMesColab} />
      ) : (
        <>
          <Select value={preset} onValueChange={(v) => elegirPeriodo(v as PeriodPreset)}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Periodo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_PRESETS_STANDARD.map((p) => (
                <SelectItem key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {preset === 'custom' && (
            <DateRangeCalendarPopover
              from={dateFrom}
              to={dateTo}
              onFromChange={setDateFrom}
              onToChange={setDateTo}
              className="w-full sm:w-72"
            />
          )}
        </>
      )}

      <Select value={statusFilter} onValueChange={setStatusFilter}>
        <SelectTrigger className="w-full sm:w-40" aria-label="Estado">
          <SelectValue placeholder="Estado" />
        </SelectTrigger>
        <SelectContent className="bg-card border-border">
          <SelectItem value="all">Todos los estados</SelectItem>
          {Object.entries(STATUS_LABELS).map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {!esColab && !esSetter && !esCloser && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border bg-card px-3 text-sm shadow-sm sm:w-44"
            >
              <span className="truncate">
                {filtrosEquipo.length ? filtrosEquipo.map(nombreDe).join(', ') : 'Todo el equipo'}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="vidrio w-64 space-y-3 rounded-xl">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Closer</Label>
              <Select value={closerFilter} onValueChange={setCloserFilter}>
                <SelectTrigger aria-label="Closer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los closers</SelectItem>
                  {closers.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Setter</Label>
              <Select value={setterFilter} onValueChange={setSetterFilter}>
                <SelectTrigger aria-label="Setter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los setters</SelectItem>
                  {setters.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </PopoverContent>
        </Popover>
      )}

      {!esColab && (
        <Select value={productFilter} onValueChange={setProductFilter}>
          <SelectTrigger className="w-full sm:w-44" aria-label="Producto">
            <SelectValue placeholder="Producto" />
          </SelectTrigger>
          <SelectContent className="bg-card border-border">
            <SelectItem value="all">Todos los productos</SelectItem>
            {products.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{esSetter || esCloser ? 'Mis ventas' : 'Ventas'}</h1>
          <p className="text-muted-foreground text-sm mt-1">
            {esSetter
              ? 'Las ventas de tus agendas, lo cobrado y lo que ganas.'
              : esCloser || esColab
                ? 'Las ventas de tus leads'
                : 'Registro de todas las ventas'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleExportCSV}>
            <Download className="w-4 h-4 mr-2" />
            Exportar CSV
          </Button>
          {!esColab && (
            <Button onClick={() => router.push(`/${tenant}/ventas/registro/nueva`)}>
              <Plus className="w-4 h-4 mr-2" />
              Nueva Venta
            </Button>
          )}
        </div>
      </div>

      {!esColab && <PaymentInbox />}

      {/* Un solo filtro, encima de todo lo que rige. */}
      {esSetter && filtros}

      {!loading && sales.length > 0 && (
        <div
          className={
            (esSetter ? cobraComision : !esColab && salesByChannel.length > 0)
              ? 'grid gap-4 lg:grid-cols-[1.5fr_1fr]'
              : undefined
          }
        >
          <VendidoEnPeriodo
            periodo={(esColab ? 'mes elegido' : PERIOD_LABELS[preset]).toLowerCase()}
            vendido={resumen.vendido}
            cobrado={situaciones ? resumen.cobrado : null}
            ventas={resumen.ventas}
            serie={resumen.serie}
          />
          {esSetter && cobraComision && (
            <section className="dashboard-card min-w-0 p-5" aria-label="Tu comisión de estas ventas">
              {miComision.comision ? (
                <TuComision
                  titulo="Tu comisión de estas ventas"
                  comision={miComision.comision}
                  futura={miComision.futura}
                />
              ) : miComision.comision === null ? (
                <p role="alert" className="text-sm text-amber-400">
                  No se pudieron leer tus comisiones. Recarga la página.
                </p>
              ) : (
                <Skeleton className="h-40" />
              )}
            </section>
          )}
          {!esColab && !esSetter && salesByChannel.length > 0 && <DeDondeVienen canales={salesByChannel} />}
        </div>
      )}

      {!esSetter && filtros}

      {loading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : falloVentas ? (
        <div role="alert" className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          <span>No se pudieron leer las ventas. No significa que no haya.</span>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            Reintentar
          </Button>
        </div>
      ) : sales.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <ShoppingCart className="w-12 h-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-medium text-foreground mb-2">No hay ventas</h3>
          <p className="text-muted-foreground text-sm mb-4">
            {esSetter ? 'Aquí saldrán las ventas de las personas que agendaste.' : 'Crea tu primera venta'}
          </p>
          <Button onClick={() => router.push(`/${tenant}/ventas/registro/nueva`)}>
            <Plus className="w-4 h-4 mr-2" />
            Nueva Venta
          </Button>
          {/* Si hay clientes de Stripe sincronizados, este vacío tiene una explicación concreta y un
              sitio al que ir. Sin esto, "No hay ventas" se lee como "el importador no funciona". */}
          <StripePendientesAviso tenant={tenant} contexto="ventas" />
        </div>
      ) : (
        <>
          <SalesTable
            sales={filteredSales}
            situaciones={situaciones}
            origenDe={channelOfSale}
            comisiones={esSetter && cobraComision ? comisionesPorVenta : undefined}
            isAdmin={isAdmin}
            onDeleted={handleSaleDeleted}
          />
          <p className="text-xs text-muted-foreground">
            {filteredSales.length} de {sales.length} ventas
          </p>
        </>
      )}
    </div>
  )
}
