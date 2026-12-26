'use client'

import { reasignarCloserApi } from '@/lib/appointments/reasignar-cliente'
import { tenantUsersQuery } from '@/lib/users'
import { Skeleton } from '@/components/ui/skeleton'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
  type SortingState,
} from '@tanstack/react-table'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { AppointmentDetail } from '@/components/appointments/AppointmentDetail'
import { AgendasAnalysisView } from '@/components/appointments/AgendasAnalysisView'
import { AgendasMetricsView } from '@/components/appointments/AgendasMetricsView'
import { CalendarPopover, DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { GoogleCalendarSettings } from '@/components/crm/GoogleCalendarSettings'
import { FathomPersonalSettings } from '@/components/crm/FathomPersonalSettings'
import {
  Calendar,
  Search,
  Plus,
  X,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Table2,
  CalendarDays,
  Loader,
  Users as UsersIcon,
  Copy,
  Banknote,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Undo2,
} from 'lucide-react'
import { formatDateTime, formatDate, formatCurrency } from '@/lib/utils'
import { toast } from 'sonner'
import { SELECT_CITA, conFormulario } from '@/lib/appointments/columnas'
import { leerTodas } from '@/lib/supabase/paginate'
import { inicioReciente, necesitaHistorial } from '@/lib/appointments/ventana'
import type { AppointmentWithRelations, AppointmentStatus, User, Contact, Sale } from '@/lib/types/database'
import { guessContactTimezone, DEFAULT_TIMEZONE, TIMEZONE_OPTIONS } from '@/lib/timezone'
import {
  cumpleFiltros,
  SIN_FILTROS,
  TODAS,
  type CitaDesglosada,
  type Dimension,
  type FiltrosAgendas,
} from '@/components/appointments/DesgloseAgendas'
import { agendasUnicas, citasConCompra, fuenteDeAgenda } from '@/lib/metrics/resultado-agendas'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { MAX_REASIGNACION_MASIVA } from '@/lib/appointments/setter-masivo'
import { sugerirSetter } from '@/lib/appointments/sugerir-setter'
import { resolverScopeColaborador, contactIdsDeScope } from '@/lib/collaborators/scope'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import {
  DEFAULT_PERIOD,
  getPeriodRange,
  getPreviousPeriodRange,
  type PeriodRange,
  inPeriod,
  type PeriodPreset,
} from '@/lib/filters/period'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AgendaMovil } from '@/components/appointments/AgendaMovil'
import {
  CATEGORY_BADGE_CLASSES,
  CATEGORY_BLOCK_CLASSES,
  CATEGORY_LABELS,
  STATUS_LABELS,
  getAppointmentCategory,
  isNoShow,
  summarizeAttendance,
} from '@/lib/appointments/status'
import { appointmentLeadScore } from '@/lib/appointments/lead-score'
import { resolveAppointmentLeadOrigin } from '@/lib/appointments/lead-origin'
import { patronContiene } from '@/lib/search/like'
import { fechasDeCita } from '@/lib/metrics/fechas-cita'
import { cuentaComoVenta } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { medirAsistencia, medirCierre } from '@/lib/metrics/tasas-ventas'
import { useTipoNegocio } from '@/lib/hooks/useTipoNegocio'
import { useParamUrl, valorDeUrl } from '@/lib/hooks/useParamUrl'
import {
  collectMetaAttributionSignals,
  esSenalMeta,
  resolveMetaAttribution,
  utmLegible,
  type MetaAttributionCatalog,
} from '@/lib/meta/ad-attribution'
import type { LeadScore } from '@/lib/metrics/cualificacion'

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500'

const columnHelper = createColumnHelper<AppointmentWithRelations>()
const coreRowModel = getCoreRowModel()
const sortedRowModel = getSortedRowModel()
const filteredRowModel = getFilteredRowModel()

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const CALENDAR_HOURS = Array.from({ length: 14 }, (_, i) => 8 + i) // 8..21
const PX_PER_HOUR = 52 // debe coincidir con min-h de la celda de hora

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date)
  const day = d.getDay() // 0 = domingo
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

function startOfDay(date: Date): Date {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const LEAD_SCORE_DOT: Record<LeadScore['nivel'], string> = {
  alto: 'bg-emerald-400 ring-emerald-200/70',
  medio: 'bg-amber-400 ring-amber-200/70',
  bajo: 'bg-red-400 ring-red-200/70',
  // Visible siempre: con `bg-muted-foreground/50` la ausencia de datos desaparecía sobre el fondo.
  sin_datos: 'bg-zinc-400 ring-zinc-200/80',
}

const LEAD_SCORE_LABEL: Record<LeadScore['nivel'], string> = {
  alto: 'Cualificación alta',
  medio: 'Cualificación media',
  bajo: 'Cualificación baja',
  sin_datos: 'Cualificación sin datos',
}

function LeadScoreDot({ score, size = 'sm' }: { score: LeadScore; size?: 'sm' | 'md' }) {
  const detalle = score.puntuacion === null ? 'sin datos' : `${score.puntuacion}/100`
  return (
    <span
      role="img"
      aria-label={`${LEAD_SCORE_LABEL[score.nivel]}: ${detalle}`}
      title={`${LEAD_SCORE_LABEL[score.nivel]} · ${detalle}`}
      className={`inline-block shrink-0 rounded-full ring-1 ${size === 'md' ? 'h-2.5 w-2.5' : 'h-2 w-2'} ${LEAD_SCORE_DOT[score.nivel]}`}
    />
  )
}

type AtribucionContacto = {
  contact_id: string
  collaborator_id: string | null
  utm_source: string | null
  utm_medium: string | null
}
const enPeriodo = <T,>(filas: T[], fecha: (f: T) => string | null, rango: PeriodRange) =>
  filas.filter((f) => inPeriod(fecha(f), rango))
type CitaDeMetricas = Omit<AppointmentWithRelations, 'setter' | 'closer'> & CitaDesglosada

/** Columna del día para las citas que no son de ningún closer activo. */
const OTRAS_CITAS = 'otras'

export default function AppointmentsPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  // La sesión que el layout ya resolvió: dos consultas menos antes de poder pedir las agendas.
  const sesion = useSesion()
  const router = useRouter()
  const [appointments, setAppointments] = useState<AppointmentWithRelations[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentWithRelations | null>(null)
  // De dónde vino el contacto: se usa cuando su cita llegó sin fuente propia.
  const [fuenteDeContacto, setFuenteDeContacto] = useState<Map<string, AtribucionContacto>>(new Map())
  const [collaboratorOrigins, setCollaboratorOrigins] = useState<Record<string, { name: string | null }>>({})
  const [attributionLoaded, setAttributionLoaded] = useState(false)
  const [metaCatalog, setMetaCatalog] = useState<MetaAttributionCatalog>({ campaigns: [], ads: [] })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [currentUserRole, setCurrentUserRole] = useState<string>('')
  const [currentUserId, setCurrentUserId] = useState<string>('')
  const [currentUserScope, setCurrentUserScope] = useState<string>('own')
  const [currentUserName, setCurrentUserName] = useState<string>('')
  // Conflictos de closer: contacto ya atendido por un closer distinto al de su agenda más reciente.
  const [closerConflicts, setCloserConflicts] = useState<
    Record<string, { owning_closer_id: string; owning_closer_name: string; conflicting_appointment_id: string }>
  >({})
  const [reassigningConflictId, setReassigningConflictId] = useState<string | null>(null)

  // View switcher
  const [view, setView] = useParamUrl<'tabla' | 'calendario' | 'analisis' | 'metricas'>('vista', 'calendario', [
    'tabla',
    'calendario',
    'analisis',
    'metricas',
  ])
  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()))
  const [calMode, setCalMode] = useState<'week' | 'day'>('week')
  // En modo día, closers a mostrar como columnas (lanes) estilo GHL. Vacío = todos.
  const [dayCloserIds, setDayCloserIds] = useState<string[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  // Contactos que pagaron o reservaron y recibieron la devolución: marca visible para todo el equipo.
  const [devueltos, setDevueltos] = useState<Set<string>>(new Set())
  const [calendarUserFilter, setCalendarUserFilter] = useState<string>('all')

  // En móvil la semana completa obliga a hacer scroll horizontal a ciegas. Se abre hoy en modo día;
  // escritorio conserva la semana actual como vista operativa por defecto.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) {
      setCalMode('day')
      setWeekStart(startOfDay(new Date()))
    }
  }, [])

  const tipoNegocio = useTipoNegocio()

  // El calendario abre con lo reciente y lo futuro. El histórico se pide la primera vez que algo lo necesita
  // y ya no se suelta. Hasta que llega entero no se pinta: una métrica a medias parecería una cifra buena.
  const [desde] = useState(() => inicioReciente(new Date()))
  const haceFaltaHistorial = necesitaHistorial(view, weekStart, desde)
  // `view` llega de la URL después del primer pintado: se mira aquí para no descargar lo reciente dos veces.
  const [conHistorial, setConHistorial] = useState(
    () =>
      typeof window !== 'undefined' && !!valorDeUrl(window.location.search, 'vista', ['tabla', 'analisis', 'metricas'])
  )
  const [historialListo, setHistorialListo] = useState(false)
  const [errorCarga, setErrorCarga] = useState(false)
  const ultimaCarga = useRef(0)
  useEffect(() => {
    if (haceFaltaHistorial) setConHistorial(true)
  }, [haceFaltaHistorial])
  const faltanCitas = haceFaltaHistorial && !historialListo

  // Filters
  const [statusFilter, setStatusFilter] = useParamUrl<string>('estado', 'all')
  const [channelFilter, setChannelFilter] = useParamUrl<string>('canal', 'all')
  const [setterFilter, setSetterFilter] = useParamUrl<string>('setter', 'all')
  const [closerFilter, setCloserFilter] = useParamUrl<string>('closer', 'all')
  const [dateFrom, setDateFrom] = useParamUrl<string>('desde', '')
  const [dateTo, setDateTo] = useParamUrl<string>('hasta', '')
  const [search, setSearch] = useState('')
  // Aísla las agendas duplicadas (mismo contacto y misma hora) para poder limpiarlas.
  const [onlyDuplicates, setOnlyDuplicates] = useState(false)
  const [onlyFollowUp, setOnlyFollowUp] = useState(false)

  // New appointment modal
  const [showNewModal, setShowNewModal] = useState(false)
  // Foco de retorno al cerrar (criterio S1): el trigger es un Button referenciado, y al cerrar
  // (Escape, Cerrar o guardado) el foco vuelve a «Nueva agenda» en vez de terminar en BODY.
  const nuevaAgendaTriggerRef = useRef<HTMLButtonElement>(null)
  const [naContactSearch, setNaContactSearch] = useState('')
  const [naContactResults, setNaContactResults] = useState<Contact[]>([])
  const [naSelectedContact, setNaSelectedContact] = useState<Contact | null>(null)
  const [naSearchLoading, setNaSearchLoading] = useState(false)
  const [naShowNewContactForm, setNaShowNewContactForm] = useState(false)
  const [naNewContactName, setNaNewContactName] = useState('')
  const [naNewContactEmail, setNaNewContactEmail] = useState('')
  const [naNewContactPhone, setNaNewContactPhone] = useState('')
  const [naNewContactInstagram, setNaNewContactInstagram] = useState('')
  const [naDatetime, setNaDatetime] = useState('')
  const [naDurationMinutes, setNaDurationMinutes] = useState('30')
  const [naSetterId, setNaSetterId] = useState('')
  const [naCloserId, setNaCloserId] = useState('')
  const [naSaving, setNaSaving] = useState(false)
  // Calendly (bidireccional): huecos reales del closer
  const [naSlotDate, setNaSlotDate] = useState('') // YYYY-MM-DD
  const [naSlots, setNaSlots] = useState<{ start_time: string }[]>([])
  const [naSelectedSlot, setNaSelectedSlot] = useState('') // ISO UTC del hueco elegido
  const [naSlotsLoading, setNaSlotsLoading] = useState(false)
  const [naHasCalendly, setNaHasCalendly] = useState<boolean | null>(null) // null = aún sin comprobar
  const [naCalendlyMsg, setNaCalendlyMsg] = useState('')
  const [naManualMode, setNaManualMode] = useState(false) // elegir hora libre aunque el closer tenga Calendly
  const [userTimezone, setUserTimezone] = useState<string>('Europe/Madrid')
  // Timezone del CONTACTO (no del closer): es la que se manda a Calendly como zona del invitado,
  // para que el lead reciba la confirmación/ICS en su hora real y no en la de quien agenda.
  const [naContactTimezone, setNaContactTimezone] = useState<string>(DEFAULT_TIMEZONE)

  // Detecta la timezone del navegador al montar el componente (solo para mostrarle al closer los
  // huecos de Calendly en su propia hora al elegir uno, no se usa para lo que ve el contacto)
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    setUserTimezone(tz || 'Europe/Madrid')
  }, [])

  // Al elegir/crear el contacto, adivina su timezone real (por prefijo telefónico o país); el
  // selector de la UI permite corregirla a mano si la estimación falla.
  useEffect(() => {
    setNaContactTimezone(guessContactTimezone(naSelectedContact))
  }, [naSelectedContact])

  // Marca de devoluciones: solo se pregunta por los contactos de las agendas que este usuario ya ve.
  // Un fallo no rompe la pantalla: simplemente no hay marca (no se inventa ni se oculta nada más).
  const fetchDevueltos = useCallback(
    async (appts: AppointmentWithRelations[]) => {
      const ids = Array.from(new Set(appts.map((a) => a.contact_id).filter((id): id is string => !!id)))
      const out = new Set<string>()
      try {
        for (let i = 0; i < ids.length; i += 100) {
          const res = await fetch(`/api/${tenant}/evergreen/agendas/devueltas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contactIds: ids.slice(i, i + 100) }),
          })
          if (!res.ok) continue
          const d = (await res.json().catch(() => null)) as { devueltos?: string[] } | null
          for (const id of d?.devueltos ?? []) out.add(id)
        }
      } catch {
        /* sin marca */
      }
      setDevueltos(out)
    },
    [tenant]
  )

  // Batch: consulta los conflictos de closer para todos los contactos visibles de una sola vez
  // (no por fila) para no disparar N llamadas a la API.
  const fetchCloserConflicts = useCallback(
    async (appts: AppointmentWithRelations[]) => {
      const contactIds = Array.from(new Set(appts.map((a) => a.contact_id).filter((id): id is string => !!id)))
      if (contactIds.length === 0) {
        setCloserConflicts({})
        return
      }
      // Por tandas: con cientos de contactos la dirección no cabía y el aviso no salía nunca.
      const tandas = Array.from({ length: Math.ceil(contactIds.length / 100) }, (_, i) =>
        contactIds.slice(i * 100, (i + 1) * 100)
      )
      const partes = await Promise.all(
        tandas.map(async (ids) => {
          try {
            const res = await fetch(
              `/api/${tenant}/evergreen/appointments/closer-conflicts?contactIds=${ids.join(',')}`
            )
            return res.ok ? ((await res.json()).conflicts ?? {}) : {}
          } catch {
            // No bloquea la carga de la tabla si esta alerta secundaria falla.
            return {}
          }
        })
      )
      setCloserConflicts(Object.assign({}, ...partes))
    },
    [tenant]
  )

  const fetchMetaAttributionCatalog = useCallback(
    async (appts: AppointmentWithRelations[]) => {
      const signals = collectMetaAttributionSignals(appts)
      if (
        signals.campaignExternalIds.length === 0 &&
        signals.campaignInternalIds.length === 0 &&
        signals.adExternalIds.length === 0
      ) {
        setMetaCatalog({ campaigns: [], ads: [] })
        return
      }
      try {
        const response = await fetch(`/api/${tenant}/evergreen/appointments/attribution-catalog`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(signals),
        })
        const data = (await response.json().catch(() => ({}))) as Partial<MetaAttributionCatalog> & { error?: string }
        if (!response.ok) throw new Error(data.error || 'No se pudo cargar el catálogo')
        setMetaCatalog({ campaigns: data.campaigns ?? [], ads: data.ads ?? [] })
      } catch (error) {
        // La agenda sigue siendo utilizable: se conserva el identificador crudo y se marca como no
        // resuelto, en lugar de enseñar un nombre inventado o bloquear toda la pantalla.
        setMetaCatalog({ campaigns: [], ads: [] })
        toast.error('No se pudieron traducir las campañas y anuncios de Meta', {
          description: error instanceof Error ? error.message : undefined,
        })
      }
    },
    [tenant]
  )

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    // Si mientras tanto se pide otra carga, la vieja no pisa a la nueva.
    const carga = ++ultimaCarga.current
    setErrorCarga(false)

    // DOS VIAJES DE RED MENOS, EN SERIE. Aquí había un `auth.getUser()` (envuelto en un Promise.all de
    // un solo elemento, que no paraleliza nada) y después un `from('users')`, los dos releyendo lo que
    // app/[tenant]/layout.tsx acababa de traer para decidir si dejar entrar a esta pantalla. Y los dos
    // ANTES de poder pedir las agendas, que es el dato que la persona ha venido a ver.
    let role = ''
    let scope = 'own'
    const userId = sesion?.userId ?? null
    if (sesion) {
      const userData = sesion.user as { data_scope?: string; full_name?: string; roles?: { key?: string } | null }
      role = userData.roles?.key ?? ''
      scope = userData.data_scope ?? 'own'
      setCurrentUserRole(role)
      setCurrentUserScope(scope)
      setCurrentUserName(userData.full_name ?? '')
      setCurrentUserId(sesion.userId)
    }

    // SCOPE DE COLABORADOR (capa de datos): un colaborador activo ve SOLO las
    // agendas de SUS contactos atribuidos — no hay selector que quitar ni query
    // param que lo esquive (el backstop es la policy RLS enmendada). Se aplica
    // DESPUÉS del filtro por rol: si algún día un rol coincidiera, el scope del
    // colaborador es el más estrecho y gana.
    const scopeColab = sesion
      ? await resolverScopeColaborador(supabase, sesion.userId, tenantId)
      : { tipo: 'none' as const }
    let collaboratorContactIds: string[] = []
    if (scopeColab.tipo === 'collaborator') {
      const contactIds = await contactIdsDeScope(supabase, tenantId, scopeColab)
      collaboratorContactIds = contactIds ?? []
    }

    // Supabase limita por defecto cada SELECT a 1.000 filas. La pantalla no paginaba la consulta:
    // al crecer el histórico, citas válidas desaparecían sin error. Leemos por páginas con orden
    // determinista y conservamos exactamente los mismos filtros de rol/tenant en CADA página.
    // Los lotes de 500 evitan respuestas grandes y el bucle termina en cuanto llega el último.
    const APPOINTMENTS_PAGE_SIZE = 500
    const loadAllAppointments = async () => {
      const rows: AppointmentWithRelations[] = []
      for (let from = 0; ; from += APPOINTMENTS_PAGE_SIZE) {
        let query = supabase
          .from('appointments')
          .select(SELECT_CITA)
          .eq('tenant_id', tenantId)
          .order('appointment_datetime', { ascending: false })
          .order('id', { ascending: false })
        if (!conHistorial) query = query.gte('appointment_datetime', desde.toISOString())

        if (userId && role && !isLeadership(role as AppRole) && scope !== 'team') {
          if (role === 'closer') query = query.eq('closer_id', userId)
          else if (role === 'setter') query = query.eq('setter_id', userId)
        }
        if (scopeColab.tipo === 'collaborator') query = query.in('contact_id', collaboratorContactIds)

        const page = await query.range(from, from + APPOINTMENTS_PAGE_SIZE - 1)
        if (page.error) return { data: null, error: page.error }
        const batch = (page.data ?? []).map(conFormulario)
        rows.push(...batch)
        if (batch.length < APPOINTMENTS_PAGE_SIZE) return { data: rows, error: null }
      }
    }

    const loadAllContactAttributions = async () => {
      const rows: AtribucionContacto[] = []
      for (let from = 0; ; from += APPOINTMENTS_PAGE_SIZE) {
        const page = await supabase
          .from('contact_attributions')
          .select('contact_id, collaborator_id, utm_source, utm_medium')
          .eq('tenant_id', tenantId)
          .order('is_primary', { ascending: false })
          .order('last_touch_at', { ascending: false })
          .range(from, from + APPOINTMENTS_PAGE_SIZE - 1)
        if (page.error) return { data: null, error: page.error }
        const batch = (page.data ?? []) as AtribucionContacto[]
        rows.push(...batch)
        if (batch.length < APPOINTMENTS_PAGE_SIZE) return { data: rows, error: null }
      }
    }

    // Consulta auxiliar de ventas (pinta las citas con compra). Para un colaborador, acotada a SUS
    // contactos: sin esto, su navegador recibiría ventas de contactos ajenos y podría inferir los
    // importes del tenant entero (§17/§49 — también las fugas indirectas).
    const contactIdsVentas =
      scopeColab.tipo === 'collaborator' ? ((await contactIdsDeScope(supabase, tenantId, scopeColab)) ?? []) : null
    const leerVentas = () =>
      leerTodas(() => {
        const q = supabase
          .from('sales')
          .select(
            'id, contact_id, appointment_id, closer_id, setter_id, status, gross_amount, sale_date, reservation_completed_at, payment_plans(method)'
          )
          .eq('tenant_id', tenantId)
        return (contactIdsVentas ? q.in('contact_id', contactIdsVentas) : q).order('id')
      })

    const [appRes, usersRes, salesRes, attributionRes, collaboratorProfilesRes] = await Promise.all([
      loadAllAppointments(),
      tenantUsersQuery(supabase, tenantId, '*, roles(key)').eq('is_active', true),
      leerVentas(),
      loadAllContactAttributions(),
      supabase.from('collaborator_profiles').select('id, name').eq('tenant_id', tenantId),
    ])

    if (carga !== ultimaCarga.current) return
    if (appRes.error) {
      setErrorCarga(true)
      toast.error('Error al cargar agendas')
    } else {
      const appts = appRes.data as AppointmentWithRelations[]
      setAppointments(appts)
      if (conHistorial) setHistorialListo(true)
      fetchCloserConflicts(appts)
      fetchDevueltos(appts)
      fetchMetaAttributionCatalog(appts)
    }

    // Sin esto, un fallo de RLS en sales dejaba hasPurchased() calculado sobre un array vacío
    // en silencio: las citas con venta real dejaban de pintarse en verde ("compra") sin aviso.
    if (usersRes.error) toast.error('Error al cargar usuarios', { description: usersRes.error.message })
    if (salesRes.error) toast.error('Error al cargar ventas', { description: salesRes.error.message })
    if (attributionRes.error) {
      setAttributionLoaded(false)
      setCollaboratorOrigins({})
      toast.error('No se pudo cargar la procedencia de los leads', { description: attributionRes.error.message })
    } else {
      const profileNames = new Map(
        ((collaboratorProfilesRes.data ?? []) as { id: string; name: string | null }[]).map((profile) => [
          profile.id,
          profile.name,
        ])
      )
      const origins: Record<string, { name: string | null }> = {}
      const fuentes = new Map<string, AtribucionContacto>()
      for (const attribution of attributionRes.data ?? []) {
        if (attribution.utm_source && !fuentes.has(attribution.contact_id))
          fuentes.set(attribution.contact_id, attribution)
        if (!attribution.collaborator_id || origins[attribution.contact_id]) continue
        origins[attribution.contact_id] = { name: profileNames.get(attribution.collaborator_id) ?? null }
      }
      setCollaboratorOrigins(origins)
      setFuenteDeContacto(fuentes)
      setAttributionLoaded(true)
      if (collaboratorProfilesRes.error) {
        toast.error('No se pudieron cargar los nombres de colaboradores', {
          description: collaboratorProfilesRes.error.message,
        })
      }
    }
    setUsers(usersRes.data ?? [])
    setSales((salesRes.data as unknown as Sale[]) ?? [])
    setLoading(false)
  }, [sesion, tenantId, conHistorial, desde, fetchCloserConflicts, fetchDevueltos, fetchMetaAttributionCatalog])

  useEffect(() => {
    fetchData()
    // `sesion` está memorizada en el layout, así que esto no entra en bucle: solo se vuelve a cargar si
    // de verdad cambia la sesión (cambio de subcuenta, relogin) — o cambia fetchData, misma condición.
  }, [sesion, fetchData])

  // «Agendar» desde la ficha de un contacto (?nueva=<id>): abre la nueva agenda con esa persona ya elegida.
  useEffect(() => {
    const url = new URL(window.location.href)
    const contactoId = url.searchParams.get('nueva')
    if (!contactoId) return
    let vivo = true
    ;(async () => {
      const { data, error } = await createClient()
        .from('contacts')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('id', contactoId)
        .maybeSingle()
      if (!vivo) return
      // Se gasta al usarla: recargar la página no debe volver a abrir el formulario.
      url.searchParams.delete('nueva')
      window.history.replaceState(null, '', url)
      if (error || !data) {
        toast.error('No se pudo abrir la agenda de ese contacto', { description: error?.message })
        return
      }
      setNaSelectedContact(data)
      setShowNewModal(true)
    })()
    return () => {
      vivo = false
    }
  }, [tenantId])

  // Desde la línea de tiempo de un contacto (?appointmentId=<id>): abre la ficha de esa cita.
  useEffect(() => {
    const url = new URL(window.location.href)
    const citaId = url.searchParams.get('appointmentId')
    if (!citaId) return
    let vivo = true
    ;(async () => {
      const { data, error } = await createClient()
        .from('appointments')
        .select(SELECT_CITA)
        .eq('tenant_id', tenantId)
        .eq('id', citaId)
        .maybeSingle()
      if (!vivo) return
      url.searchParams.delete('appointmentId')
      window.history.replaceState(null, '', url)
      if (error || !data) {
        toast.error('No se pudo abrir esa cita', { description: error?.message })
        return
      }
      setSelectedAppointment(conFormulario(data))
      setSheetOpen(true)
    })()
    return () => {
      vivo = false
    }
  }, [tenantId])

  useEffect(() => {
    if (!showNewModal) return
    if (naContactSearch.trim().length < 2) {
      setNaContactResults([])
      return
    }
    setNaSearchLoading(true)
    const timer = setTimeout(async () => {
      const supabase = createClient()
      const patron = patronContiene(naContactSearch)
      if (!patron) {
        setNaContactResults([])
        setNaSearchLoading(false)
        return
      }
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .eq('tenant_id', tenantId)
        .or(`full_name.ilike.${patron},email.ilike.${patron},phone.ilike.${patron}`)
        .limit(10)
      // Un fallo de búsqueda no es "no hay contactos": se dice para que no se cree uno duplicado.
      if (error) toast.error('No se pudieron buscar contactos', { description: error.message })
      setNaContactResults(data ?? [])
      setNaSearchLoading(false)
    }, 300)
    return () => clearTimeout(timer)
  }, [naContactSearch, showNewModal, tenantId])

  // Carga los huecos reales del Calendly del closer para la fecha elegida.
  useEffect(() => {
    if (!showNewModal || !naCloserId || !naSlotDate) {
      setNaSlots([])
      return
    }
    let cancelled = false
    setNaSlotsLoading(true)
    setNaSelectedSlot('')
    setNaCalendlyMsg('')
    ;(async () => {
      try {
        const res = await fetch(
          `/api/${tenant}/evergreen/calendly/availability?closerId=${naCloserId}&date=${naSlotDate}`
        )
        const json = await res.json()
        if (cancelled) return
        if (!res.ok) {
          setNaHasCalendly(null)
          setNaCalendlyMsg(json.error || 'No se pudieron cargar los huecos')
          setNaSlots([])
        } else if (json.hasCalendly === false) {
          setNaHasCalendly(false)
          setNaCalendlyMsg(json.reason || 'Este closer no tiene Calendly')
          setNaSlots([])
        } else {
          setNaHasCalendly(true)
          setNaSlots(json.slots || [])
          if (json.eventType?.duration) setNaDurationMinutes(String(json.eventType.duration))
        }
      } catch {
        if (!cancelled) {
          setNaCalendlyMsg('Error de red al cargar huecos')
          setNaSlots([])
        }
      } finally {
        if (!cancelled) setNaSlotsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [showNewModal, naCloserId, naSlotDate, tenant])

  const resetNewAppointmentForm = () => {
    setNaContactSearch('')
    setNaContactResults([])
    setNaSelectedContact(null)
    setNaShowNewContactForm(false)
    setNaNewContactName('')
    setNaNewContactEmail('')
    setNaNewContactPhone('')
    setNaNewContactInstagram('')
    setNaDatetime('')
    setNaDurationMinutes('30')
    setNaSetterId('')
    setNaCloserId('')
    setNaSlotDate('')
    setNaSlots([])
    setNaSelectedSlot('')
    setNaSlotsLoading(false)
    setNaHasCalendly(null)
    setNaCalendlyMsg('')
    setNaManualMode(false)
  }

  const handleCreateContactInline = async () => {
    const name = naNewContactName.trim()
    if (!name) {
      toast.error('Ponle un nombre al contacto')
      return
    }
    if (!naNewContactEmail.trim() && !naNewContactPhone.trim()) {
      toast.error('Añade al menos un email o un teléfono')
      return
    }
    const parts = name.split(' ')
    const firstName = parts[0]
    const lastName = parts.slice(1).join(' ') || null

    // Vía API con service-role: contacts solo tiene política RLS de SELECT, un INSERT directo
    // desde el cliente lo bloqueaba en silencio para roles no-admin (0 filas, sin error).
    const res = await fetch(`/api/${tenant}/evergreen/contacts/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        first_name: firstName,
        last_name: lastName,
        email: naNewContactEmail.trim() || null,
        phone: naNewContactPhone.trim() || null,
        instagram: naNewContactInstagram.trim() || null,
      }),
    })
    const json = await res.json().catch(() => ({}))

    if (!res.ok || !json.contact) {
      toast.error('Error al crear el contacto', { description: json?.error })
      return
    }

    toast.success('Contacto creado correctamente')
    setNaSelectedContact(json.contact)
    setNaShowNewContactForm(false)
    setNaContactSearch('')
    setNaContactResults([])
  }

  const handleCreateAppointment = async () => {
    if (!naSelectedContact) {
      toast.error('Selecciona o crea un contacto')
      return
    }

    const parsedDuration = parseInt(naDurationMinutes, 10)
    const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 30

    // Caso 1: el closer tiene Calendly y no se ha activado el modo manual → creamos también en
    // Calendly (bidireccional).
    if (naCloserId && naHasCalendly === true && !naManualMode) {
      if (!naSelectedContact.email) {
        toast.error('El contacto necesita un email para agendar en Calendly')
        return
      }
      if (!naSelectedSlot) {
        toast.error('Elige un hueco disponible de Calendly')
        return
      }
      setNaSaving(true)
      try {
        const res = await fetch(`/api/${tenant}/evergreen/appointments/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contactId: naSelectedContact.id,
            closerId: naCloserId,
            setterId: naSetterId || null,
            startTime: naSelectedSlot,
            durationMinutes: duration,
            timezone: naContactTimezone,
          }),
        })
        const json = await res.json()
        if (!res.ok) {
          toast.error('No se pudo crear en Calendly', { description: json.error || json.detail })
          setNaSaving(false)
          return
        }
        if (json.warning) toast.warning(json.warning, { description: json.detail })
        else toast.success('Cita creada en Calendly y en la app')
      } catch {
        toast.error('Error de red al crear la cita')
        setNaSaving(false)
        return
      }
      setNaSaving(false)
      setShowNewModal(false)
      resetNewAppointmentForm()
      fetchData()
      return
    }

    // Caso 2: sin closer con Calendly → cita manual solo en la app (fallback).
    if (naCloserId && naHasCalendly === false) {
      toast.info('Este closer no tiene Calendly: la cita se crea solo en la app')
    }
    if (!naDatetime) {
      toast.error('Indica fecha y hora')
      return
    }
    setNaSaving(true)
    // Vía endpoint service-role: la RLS de INSERT en appointments solo deja a admin/director, así que
    // un setter/closer/manager no puede insertar la agenda manual directamente desde el cliente.
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: naSelectedContact.id,
          closerId: naCloserId || null,
          setterId: naSetterId || null,
          startTime: new Date(naDatetime).toISOString(),
          durationMinutes: duration,
          timezone: naContactTimezone,
          manual: true,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || json?.error) throw new Error(json?.error || 'No se pudo crear la agenda')
    } catch (err) {
      setNaSaving(false)
      toast.error('Error al crear la agenda', { description: err instanceof Error ? err.message : undefined })
      return
    }
    setNaSaving(false)

    toast.success('Agenda creada correctamente')
    setShowNewModal(false)
    resetNewAppointmentForm()
    fetchData()
  }

  const setters = useMemo(
    () => users.filter((u) => (u as { roles?: { key?: string } }).roles?.key === 'setter'),
    [users]
  )
  // Un admin también puede coger llamadas (ej: [tenant]), así que se ofrece igual que un closer
  // a la hora de asignar/crear agendas.
  const closers = useMemo(
    () =>
      users.filter((u) => {
        const key = (u as { roles?: { key?: string } }).roles?.key
        return key === 'closer' || key === 'admin'
      }),
    [users]
  )

  const metaAttributionFor = useCallback(
    (appointment: AppointmentWithRelations) => resolveMetaAttribution(appointment, metaCatalog),
    [metaCatalog]
  )

  const leadOriginFor = useCallback(
    (appointment: AppointmentWithRelations) => {
      const collaborator = collaboratorOrigins[appointment.contact_id]
      const meta = metaAttributionFor(appointment)
      const origin = resolveAppointmentLeadOrigin({
        setterId: appointment.setter_id,
        setterName: appointment.setter?.full_name,
        contactSetSource: appointment.contacts?.set_source,
        collaboratorName: collaborator?.name,
        hasCollaboratorAttribution: !!collaborator,
        attributionLoaded,
        source: appointment.source,
        externalSource: appointment.external_source,
        utmSource: appointment.utm_source,
        utmMedium: appointment.utm_medium,
        // Un anuncio o campaña de Meta resuelto es la evidencia más fuerte de que es de ads.
        evidenciaAnuncio: Boolean(meta.ad.externalId || meta.ad.name || meta.campaign.name || meta.campaign.externalId),
      })
      const metaDetail = meta.ad.name
        ? `Anuncio: ${meta.ad.name}`
        : meta.campaign.name
          ? `Campaña: ${meta.campaign.name}`
          : meta.ad.externalId
            ? `Ad ID sin nombre: ${meta.ad.externalId}`
            : meta.campaign.externalId
              ? `Campaign ID sin nombre: ${meta.campaign.externalId}`
              : null
      return metaDetail ? { ...origin, detail: `${origin.detail} · ${metaDetail}` } : origin
    },
    [attributionLoaded, collaboratorOrigins, metaAttributionFor]
  )

  // Posibles duplicadas: mismo contacto con más de una agenda EL MISMO DÍA. Es el patrón que dejan
  // las reagendas y los webhooks repetidos de Calendly/GHL (dos citas de la misma persona el mismo
  // día, a horas distintas), y el que infla shows/no-shows en los KPIs. Dos citas en días distintos
  // son legítimas (dos llamadas), así que no se marcan.
  const duplicateIds = useMemo(() => {
    const groups = new Map<string, string[]>()
    for (const a of appointments) {
      if (!a.contact_id || !a.appointment_datetime) continue
      const d = new Date(a.appointment_datetime)
      const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
      const key = `${a.contact_id}|${day}`
      const arr = groups.get(key)
      if (arr) arr.push(a.id)
      else groups.set(key, [a.id])
    }
    const dupes = new Set<string>()
    for (const ids of groups.values()) if (ids.length > 1) ids.forEach((id) => dupes.add(id))
    return dupes
  }, [appointments])

  const tableDateRange = useMemo(() => getPeriodRange('custom', dateFrom, dateTo), [dateFrom, dateTo])

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (onlyDuplicates && !duplicateIds.has(a.id)) return false
      if (onlyFollowUp && !a.needs_followup) return false
      if (statusFilter === 'sin_marcar') {
        if (medirAsistencia([a]).sinMarcar === 0) return false
      } else if (statusFilter !== 'all' && a.status !== statusFilter) return false
      if (channelFilter === 'instagram' && a.utm_source !== 'instagram-setting') return false
      if (channelFilter === 'facebook' && a.utm_source !== 'facebook-setting') return false
      if (channelFilter === 'other' && ['instagram-setting', 'facebook-setting'].includes(a.utm_source || ''))
        return false
      if (setterFilter === '__none__' ? a.setter_id != null : setterFilter !== 'all' && a.setter_id !== setterFilter)
        return false
      if (closerFilter === '__none__' ? a.closer_id != null : closerFilter !== 'all' && a.closer_id !== closerFilter)
        return false
      if ((dateFrom || dateTo) && !inPeriod(a.appointment_datetime, tableDateRange)) return false
      const normalizedSearch = normalizeText(search.trim())
      if (normalizedSearch) {
        const contact = a.contacts
        if (
          !normalizeText(contact?.full_name || '').includes(normalizedSearch) &&
          !normalizeText(contact?.email || '').includes(normalizedSearch) &&
          !phoneMatches(contact?.phone, search)
        )
          return false
      }
      return true
    })
  }, [
    appointments,
    statusFilter,
    channelFilter,
    setterFilter,
    closerFilter,
    dateFrom,
    dateTo,
    tableDateRange,
    search,
    onlyDuplicates,
    duplicateIds,
    onlyFollowUp,
  ])

  const hasTableFilters =
    search.trim() !== '' ||
    statusFilter !== 'all' ||
    channelFilter !== 'all' ||
    setterFilter !== 'all' ||
    closerFilter !== 'all' ||
    !!dateFrom ||
    !!dateTo ||
    onlyDuplicates ||
    onlyFollowUp

  const clearTableFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setChannelFilter('all')
    setSetterFilter('all')
    setCloserFilter('all')
    setDateFrom('')
    setDateTo('')
    setOnlyDuplicates(false)
    setOnlyFollowUp(false)
  }

  // Días de la semana actual (Lun..Dom)
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])
  const pxPerHour = calMode === 'day' ? 88 : PX_PER_HOUR

  // Columnas del calendario:
  //  · semana → una por día (7)
  //  · día    → una LANE por closer seleccionado (estilo GHL); cada columna muestra las agendas de
  //             ese closer ese día. Vacío = todos los closers.
  type CalColumn = { key: string; label: string; sub: string; date: Date; closerId: string | null; today: boolean }
  const calColumns = useMemo<CalColumn[]>(() => {
    if (calMode === 'day') {
      const d = weekStart
      const today = isSameDay(d, new Date())
      const chosen = dayCloserIds.length ? closers.filter((c) => dayCloserIds.includes(c.id)) : closers
      if (chosen.length === 0)
        return [{ key: 'all', label: 'Sin closer asignado', sub: '', date: d, closerId: null, today }]
      const cols = chosen.map((c) => ({ key: c.id, label: c.full_name, sub: 'Closer', date: d, closerId: c.id, today }))
      // Una cita sin closer (o de alguien que ya no lo es) no tenía columna y desaparecía del día.
      const sueltas =
        !dayCloserIds.length &&
        appointments.some(
          (a) => isSameDay(d, new Date(a.appointment_datetime)) && !closers.some((c) => c.id === a.closer_id)
        )
      return sueltas
        ? [...cols, { key: OTRAS_CITAS, label: 'Sin closer activo', sub: '', date: d, closerId: OTRAS_CITAS, today }]
        : cols
    }
    return weekDays.map((d, i) => ({
      key: String(i),
      label: DAY_NAMES[(d.getDay() + 6) % 7],
      sub: String(d.getDate()),
      date: d,
      closerId: null,
      today: isSameDay(d, new Date()),
    }))
  }, [calMode, weekStart, weekDays, dayCloserIds, closers, appointments])

  // Agendas visibles en el calendario, filtradas por closer/setter seleccionado (solo liderazgo).
  // Una cita 'rescheduled' (reagendada) normalmente tiene una réplica ACTIVA en el hueco nuevo, y
  // por eso se oculta: mostrar ambas dibujaba dos eventos con el mismo nombre (la vieja + la nueva).
  // PERO si por un fallo de sincronización esa réplica no existe (p.ej. Calendly entregó solo el
  // invitee.canceled del reschedule y no llegó/erró el invitee.created de la nueva hora), ocultarla
  // hacía DESAPARECER la agenda del calendario aunque siguiera en la tabla. Por eso solo ocultamos
  // una 'rescheduled' cuando hay otra cita activa (no reagendada ni cancelada) para el mismo contacto.
  const calendarAppointments = useMemo(() => {
    const contactosConReplicaActiva = new Set(
      appointments
        .filter((a) => a.contact_id && a.status !== 'rescheduled' && a.status !== 'cancelled_lead')
        .map((a) => a.contact_id)
    )
    const visible = appointments.filter(
      (a) => a.status !== 'rescheduled' || !contactosConReplicaActiva.has(a.contact_id)
    )
    if (calMode === 'day' || calendarUserFilter === 'all') return visible
    return visible.filter((a) => a.closer_id === calendarUserFilter || a.setter_id === calendarUserFilter)
  }, [appointments, calendarUserFilter, calMode])

  // Agrupa las agendas de la semana visible por día, con posición/altura proporcional a la duración
  const calendarGrid = useMemo(() => {
    const weekEnd = addDays(weekStart, calMode === 'day' ? 1 : 7)
    const firstHour = CALENDAR_HOURS[0]
    type Slot = { appt: AppointmentWithRelations; top: number; height: number; colIndex: number; colCount: number }
    const grid = new Map<number, Slot[]>()
    for (const appt of calendarAppointments) {
      const dt = new Date(appt.appointment_datetime)
      if (dt < weekStart || dt >= weekEnd) continue
      const dayIdx = calColumns.findIndex(
        (col) =>
          isSameDay(col.date, dt) &&
          (col.closerId === null ||
            col.closerId === appt.closer_id ||
            (col.closerId === OTRAS_CITAS && !closers.some((c) => c.id === appt.closer_id)))
      )
      if (dayIdx === -1) continue
      const minutesFromStart = (dt.getHours() - firstHour) * 60 + dt.getMinutes()
      const durationMinutes = appt.duration_minutes ?? 60
      // Clamp al contenedor del grid: una cita fuera del rango visible (p.ej. 07:30 cuando la
      // rejilla empieza a las 08:00) recibía top negativo o mayor que la altura y se pintaba
      // fuera de su columna, por encima de la cabecera o de la fila siguiente.
      const gridHeight = pxPerHour * CALENDAR_HOURS.length
      const top = Math.min(Math.max((minutesFromStart / 60) * pxPerHour, 0), gridHeight - 20)
      const height = Math.min(Math.max((durationMinutes / 60) * pxPerHour, 20), gridHeight - top)
      const arr = grid.get(dayIdx) ?? []
      arr.push({ appt, top, height, colIndex: 0, colCount: 1 })
      grid.set(dayIdx, arr)
    }
    // Reparte en columnas lado a lado las agendas que se solapan (estilo Google Calendar) para que
    // TODAS se vean, aunque coincidan a la misma hora (p.ej. una cancelada y otra nueva).
    grid.forEach((arr) => {
      arr.sort((a, b) => a.top - b.top || a.height - b.height)
      let cluster: Slot[] = []
      let clusterBottom = -1
      const flush = () => {
        if (!cluster.length) return
        const colEnds: number[] = [] // fondo (top+height) del último item de cada columna
        for (const it of cluster) {
          let c = colEnds.findIndex((end) => it.top >= end - 0.01)
          if (c === -1) {
            c = colEnds.length
            colEnds.push(0)
          }
          colEnds[c] = it.top + it.height
          it.colIndex = c
        }
        cluster.forEach((it) => {
          it.colCount = colEnds.length
        })
        cluster = []
      }
      for (const it of arr) {
        if (cluster.length && it.top >= clusterBottom - 0.01) {
          flush()
          clusterBottom = -1
        }
        cluster.push(it)
        clusterBottom = Math.max(clusterBottom, it.top + it.height)
      }
      flush()
    })
    return grid
  }, [calendarAppointments, weekStart, calMode, calColumns, pxPerHour, closers])

  // Datos para la vista de análisis IA
  const analyzedAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.ai_analyzed_at)
      .sort((a, b) => new Date(b.ai_analyzed_at as string).getTime() - new Date(a.ai_analyzed_at as string).getTime())
  }, [appointments])

  const pendingAnalysisAppointments = useMemo(() => {
    return appointments.filter(
      (a) => !a.ai_analyzed_at && (a.transcript_status === 'procesando' || a.transcript_status === 'error')
    )
  }, [appointments])

  const aiKpis = useMemo(() => {
    const analyzed = analyzedAppointments
    const count = analyzed.length
    const callScores = analyzed.map((a) => a.ai_call_score).filter((v): v is number => v !== null && v !== undefined)
    const leadScores = analyzed.map((a) => a.ai_lead_score).filter((v): v is number => v !== null && v !== undefined)
    const avgCall = callScores.length ? callScores.reduce((s, v) => s + v, 0) / callScores.length : null
    const avgLead = leadScores.length ? leadScores.reduce((s, v) => s + v, 0) / leadScores.length : null
    return { count, avgCall, avgLead }
  }, [analyzedAppointments])

  // Contactos / agendas con una VENTA activa. Sirve para pintar la agenda y el calendario en
  // verde con estado "Comprado" cuando la persona ya ha comprado. Enlazamos por appointment_id
  // (venta ligada a la cita) y, como respaldo, por contact_id (el contacto compró en cualquier cita).
  const purchased = useMemo(() => {
    const byContact = new Set<string>()
    const byAppointment = new Set<string>()
    for (const s of sales) {
      if (s.status !== 'active') continue
      if (s.contact_id) byContact.add(s.contact_id)
      if (s.appointment_id) byAppointment.add(s.appointment_id)
    }
    return { byContact, byAppointment }
  }, [sales])

  const hasPurchased = useCallback(
    (a: { id: string; contact_id: string | null }): boolean =>
      purchased.byAppointment.has(a.id) || (a.contact_id != null && purchased.byContact.has(a.contact_id)),
    [purchased]
  )

  // Solo admin/director pueden reasignar desde el aviso de conflicto de closer (afecta comisiones).
  // Declarado AQUÍ (y no junto a los otros flags de rol más abajo) para que el useMemo de columnas
  // pueda depender de ambos sin TDZ.
  const canReassignConflict = ['admin', 'director'].includes(currentUserRole)

  const handleReassignConflict = useCallback(
    async (appointmentId: string, closerId: string) => {
      setReassigningConflictId(appointmentId)
      try {
        const r = await reasignarCloserApi(tenant, appointmentId, closerId)
        if (r.cancelado) return
        toast.success('Closer reasignado', { description: r.aviso ?? undefined })
        await fetchData()
      } catch (err) {
        toast.error('No se pudo reasignar el closer', { description: err instanceof Error ? err.message : undefined })
      } finally {
        setReassigningConflictId(null)
      }
    },
    [tenant, fetchData]
  )

  // Periodo de la vista "Métricas": permite comparar el tramo elegido con el inmediatamente
  // anterior de igual duración (mes vs mes pasado, día vs día pasado...) para tener referencia.
  const [metricsPeriodPreset, setMetricsPeriodPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [metricsCustomFrom, setMetricsCustomFrom] = useState('')
  const [metricsCustomTo, setMetricsCustomTo] = useState('')
  const metricsRange = useMemo(
    () => getPeriodRange(metricsPeriodPreset, metricsCustomFrom, metricsCustomTo),
    [metricsPeriodPreset, metricsCustomFrom, metricsCustomTo]
  )
  const metricsPrevRange = useMemo(() => getPreviousPeriodRange(metricsRange), [metricsRange])

  const computeSetterMetrics = (source: CitaDeMetricas[]) =>
    setters.map((u) => {
      const agendas = source.filter((a) => a.setter_id === u.id)
      const asistencia = medirAsistencia(agendas)
      const shows = asistencia.asistidas
      const noShows = asistencia.noPresentadas
      const programadas = agendas.filter((a) => {
        const category = getAppointmentCategory(a.status, hasPurchased(a))
        return category === 'programada' || category === 'confirmada'
      }).length
      const seguimientos = agendas.filter((a) => a.needs_followup).length
      const showRate = asistencia.valor
      return {
        id: u.id,
        name: u.full_name,
        agendas: agendas.length,
        shows,
        noShows,
        programadas,
        seguimientos,
        showRate,
      }
    })

  const computeCloserMetrics = (apptSource: CitaDeMetricas[], salesSource: Sale[]) =>
    closers.map((u) => {
      const asignadas = apptSource.filter((a) => a.closer_id === u.id)
      const ventasCloser = salesSource.filter(
        (s) =>
          s.closer_id === u.id &&
          cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s as { payment_plans?: unknown }) })
      )
      const cierre = medirCierre(asignadas, ventasCloser)
      const showsAtendidos = cierre.asistidas
      const programadas = asignadas.filter((a) => {
        const category = getAppointmentCategory(a.status, hasPurchased(a))
        return category === 'programada' || category === 'confirmada'
      }).length
      const seguimientos = asignadas.filter((a) => a.needs_followup).length
      const cierres = ventasCloser.length
      const ingresos = ventasCloser.reduce((sum, s) => sum + (s.gross_amount || 0), 0)
      return {
        id: u.id,
        name: u.full_name,
        asignadas: asignadas.length,
        showsAtendidos,
        cierres,
        closeRate: cierre.sobreAsistidas,
        closeRateAgendas: cierre.sobreAgendas,
        closeRateOfertas: cierre.sobreOfertas,
        motivoOfertas: cierre.motivoOfertas,
        ingresos,
        programadas,
        seguimientos,
      }
    })

  // El desglose por colaboradora enseña datos de personas: solo dirección y manager, como en Atribución.
  const dimensiones = useMemo<Dimension[]>(
    () => [
      'fuente',
      'campana',
      'setter',
      'closer',
      ...(['admin', 'director', 'manager'].includes(currentUserRole) ? (['colaboradora'] as const) : []),
    ],
    [currentUserRole]
  )
  const [filtrosAgendas, setFiltrosAgendas] = useState<FiltrosAgendas>(SIN_FILTROS)
  // Solo se calcula en la pestaña que lo enseña: resolver la campaña de cada cita no sale gratis.
  const enMetricas = view === 'metricas'
  const desglosadas = useMemo(() => {
    if (!enMetricas) return []
    const unicas = agendasUnicas(appointments)
    const conCompra = citasConCompra(
      unicas,
      sales.filter((s) =>
        cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s as { payment_plans?: unknown }) })
      )
    )
    return unicas.map((a) => {
      const fechas = fechasDeCita(a.appointment_datetime)
      const { ad, campaign } = metaAttributionFor(a)
      const contacto = a.utm_source ? undefined : fuenteDeContacto.get(a.contact_id)
      const colaboradora = collaboratorOrigins[a.contact_id]
      return {
        ...a,
        compro: conCompra.has(a.id),
        mes: fechas?.mes ?? 'Sin fecha',
        dia: fechas?.dia ?? 'Sin fecha',
        hora: fechas?.hora ?? 'Sin fecha',
        fuente: fuenteDeAgenda({
          utmSource: a.utm_source ?? contacto?.utm_source,
          utmMedium: contacto ? contacto.utm_medium : a.utm_medium,
          utmTerm: a.utm_term,
          evidenciaAnuncio: Boolean(ad.externalId || ad.name || campaign.name || campaign.externalId),
        }),
        campana: campaign.name ?? utmLegible(a.utm_campaign) ?? 'Sin campaña',
        setter: a.setter?.full_name ?? 'Sin setter',
        closer: a.closer?.full_name ?? 'Sin closer',
        colaboradora: colaboradora ? (colaboradora.name ?? 'Colaboradora sin nombre') : 'Sin colaboradora',
      }
    })
  }, [enMetricas, appointments, sales, metaAttributionFor, fuenteDeContacto, collaboratorOrigins])
  const elegidas = useMemo(
    () => desglosadas.filter((a) => cumpleFiltros(a, filtrosAgendas)),
    [desglosadas, filtrosAgendas]
  )
  // Con un filtro puesto, solo cuentan las ventas de esas citas (o, sin cita enlazada, de esos contactos).
  const ventasElegidas = useMemo(() => {
    if (Object.values(filtrosAgendas).every((v) => v === TODAS)) return sales
    const citas = new Set(elegidas.map((a) => a.id))
    const contactos = new Set(elegidas.map((a) => a.contact_id))
    return sales.filter((s) =>
      s.appointment_id ? citas.has(s.appointment_id) : !!s.contact_id && contactos.has(s.contact_id)
    )
  }, [sales, elegidas, filtrosAgendas])

  const desglosadasDelPeriodo = useMemo(
    () =>
      metricsPeriodPreset === 'all' ? desglosadas : enPeriodo(desglosadas, (a) => a.appointment_datetime, metricsRange),
    [desglosadas, metricsPeriodPreset, metricsRange]
  )
  const metricsAppointments = useMemo(
    () => (metricsPeriodPreset === 'all' ? elegidas : enPeriodo(elegidas, (a) => a.appointment_datetime, metricsRange)),
    [elegidas, metricsPeriodPreset, metricsRange]
  )
  const metricsSales = useMemo(
    () =>
      metricsPeriodPreset === 'all' ? ventasElegidas : enPeriodo(ventasElegidas, (s) => s.sale_date, metricsRange),
    [ventasElegidas, metricsPeriodPreset, metricsRange]
  )
  const prevMetricsAppointments = useMemo(
    () => enPeriodo(elegidas, (a) => a.appointment_datetime, metricsPrevRange),
    [elegidas, metricsPrevRange]
  )
  const prevMetricsSales = useMemo(
    () => enPeriodo(ventasElegidas, (s) => s.sale_date, metricsPrevRange),
    [ventasElegidas, metricsPrevRange]
  )

  const setterMetrics = useMemo(
    () => computeSetterMetrics(metricsAppointments),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setters, metricsAppointments, purchased]
  )
  const closerMetrics = useMemo(
    () => computeCloserMetrics(metricsAppointments, metricsSales),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [closers, metricsAppointments, metricsSales, purchased]
  )
  const hasPrevPeriod = metricsPeriodPreset !== 'all' && metricsPrevRange.from !== null
  const prevSetterMetrics = useMemo(
    () => (hasPrevPeriod ? computeSetterMetrics(prevMetricsAppointments) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setters, prevMetricsAppointments, purchased, hasPrevPeriod]
  )
  const prevCloserMetrics = useMemo(
    () => (hasPrevPeriod ? computeCloserMetrics(prevMetricsAppointments, prevMetricsSales) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [closers, prevMetricsAppointments, prevMetricsSales, purchased, hasPrevPeriod]
  )

  // Notas, enlace y transcripción ya guardados en el servidor: se reflejan en la lista y en la agenda
  // abierta. Sin esto, reabrir la agenda enseñaba las notas viejas aunque estuvieran guardadas.
  const handleFieldsSaved = (id: string, campos: Partial<AppointmentWithRelations>) => {
    setAppointments((prev) => prev.map((a) => (a.id === id ? { ...a, ...campos } : a)))
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? { ...prev, ...campos } : prev))
    }
  }

  const handleStatusChange = (id: string, status: AppointmentStatus) => {
    setAppointments((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)))
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? { ...prev, status } : prev))
    }
  }

  const handleRescheduled = (id: string, patch: { appointment_datetime: string; duration_minutes: number }) => {
    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, ...patch, status: 'scheduled' as AppointmentStatus } : a))
    )
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? { ...prev, ...patch, status: 'scheduled' as AppointmentStatus } : prev))
    }
  }

  const handleFollowUpChange = (
    id: string,
    needsFollowup: boolean,
    followupStage?: AppointmentWithRelations['followup_stage']
  ) => {
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              needs_followup: needsFollowup,
              ...(followupStage !== undefined ? { followup_stage: followupStage } : {}),
            }
          : a
      )
    )
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) =>
        prev
          ? {
              ...prev,
              needs_followup: needsFollowup,
              ...(followupStage !== undefined ? { followup_stage: followupStage } : {}),
            }
          : prev
      )
    }
  }

  const handleCloserChanged = (id: string, closer: { id: string; full_name: string } | null) => {
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === id
          ? { ...a, closer_id: closer?.id ?? null, closer: closer as unknown as AppointmentWithRelations['closer'] }
          : a
      )
    )
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) =>
        prev
          ? { ...prev, closer_id: closer?.id ?? null, closer: closer as unknown as AppointmentWithRelations['closer'] }
          : prev
      )
    }
  }

  // Solo liderazgo reasigna (afecta a la atribución de comisiones); el endpoint lo vuelve a comprobar.
  const canReasignarSetter = isLeadership(currentUserRole as AppRole)
  const [setterGuardandoId, setSetterGuardandoId] = useState<string | null>(null)
  const reasignarSetter = async (appointmentId: string, value: string) => {
    const setterId = value === '__none__' ? null : value
    const actual = appointments.find((a) => a.id === appointmentId)
    if (!actual || (actual.setter_id ?? null) === setterId) return
    setSetterGuardandoId(appointmentId)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reassign-setter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId, setterId }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo reasignar el setter')
      const nuevo = setterId ? (setters.find((s) => s.id === setterId) ?? null) : null
      handleSetterChanged(appointmentId, nuevo ? { id: nuevo.id, full_name: nuevo.full_name } : null)
      toast.success('Setter reasignado')
    } catch (err) {
      toast.error('No se pudo reasignar el setter', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSetterGuardandoId(null)
    }
  }

  // El handler cambia en cada render; la columna lo lee por ref para no invalidar el useMemo de columnas.
  const reasignarSetterRef = useRef(reasignarSetter)
  reasignarSetterRef.current = reasignarSetter

  // Asignación masiva de setter (solo liderazgo): casillas en la tabla + barra de acción. Se combina
  // con el filtro «Sin setter asignado» para repartir de golpe las agendas que entraron sin atribución.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [bulkSetterId, setBulkSetterId] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)
  // Solo cuentan las seleccionadas que siguen visibles: un filtro nuevo nunca asigna agendas ocultas.
  const selectedVisible = useMemo(
    () => filteredAppointments.filter((a) => selectedIds.has(a.id)).map((a) => a.id),
    [filteredAppointments, selectedIds]
  )

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const handleBulkAssign = async () => {
    const setter = setters.find((s) => s.id === bulkSetterId)
    if (!setter || selectedVisible.length === 0 || selectedVisible.length > MAX_REASIGNACION_MASIVA) return
    setBulkSaving(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reassign-setter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentIds: selectedVisible, setterId: setter.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo asignar el setter')
      const hechas = new Set(selectedVisible)
      const nuevo = { id: setter.id, full_name: setter.full_name }
      setAppointments((prev) =>
        prev.map((a) =>
          hechas.has(a.id)
            ? { ...a, setter_id: setter.id, setter: nuevo as unknown as AppointmentWithRelations['setter'] }
            : a
        )
      )
      toast.success(`${data.updated ?? hechas.size} agendas asignadas a ${setter.full_name}`)
      setSelectedIds(new Set())
      setBulkSetterId('')
    } catch (err) {
      toast.error('No se pudo asignar el setter', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setBulkSaving(false)
    }
  }

  const handleSetterChanged = (id: string, setter: { id: string; full_name: string } | null) => {
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === id
          ? { ...a, setter_id: setter?.id ?? null, setter: setter as unknown as AppointmentWithRelations['setter'] }
          : a
      )
    )
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) =>
        prev
          ? { ...prev, setter_id: setter?.id ?? null, setter: setter as unknown as AppointmentWithRelations['setter'] }
          : prev
      )
    }
  }

  // Reprograma una agenda vía drag & drop en el calendario (mismo endpoint que el panel de detalle).
  // Optimista: actualiza el estado local al soltar y revierte si el servidor falla.
  const rescheduleAppointment = async (appt: AppointmentWithRelations, newStartISO: string) => {
    const prevDatetime = appt.appointment_datetime
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === appt.id ? { ...a, appointment_datetime: newStartISO, status: 'scheduled' as AppointmentStatus } : a
      )
    )
    const doReschedule = async (manualOnly: boolean) => {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: appt.id,
          startTime: newStartISO,
          durationMinutes: appt.duration_minutes || undefined,
          timezone: guessContactTimezone(appt.contacts),
          manualOnly,
        }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo reprogramar')
      return data
    }
    try {
      let data
      try {
        data = await doReschedule(false)
      } catch (calendlyErr) {
        // Si Calendly rechaza el movimiento (evento pasado, slot inválido, rate limit...) no
        // dejamos la agenda "atascada" revirtiéndola sin más: reintentamos SOLO en la plataforma
        // (lo que el equipo pide como "reprogramación libre") y avisamos que hay que moverla a
        // mano en Calendly si hace falta mantenerla sincronizada.
        data = await doReschedule(true)
        toast.warning('Agenda movida solo en la plataforma', {
          description: `Calendly rechazó el cambio (${calendlyErr instanceof Error ? calendlyErr.message : 'motivo desconocido'}) — muévela también a mano en Calendly/Google Calendar si aplica.`,
        })
        return
      }
      if (data?.calendlyCanceled === false) {
        toast.warning('Agenda reprogramada, pero el evento antiguo sigue en Calendly/Google Calendar', {
          description:
            'No se pudo cancelar el evento anterior automáticamente. Bórralo a mano para evitar un duplicado.',
        })
      } else {
        toast.success('Agenda reprogramada')
      }
    } catch (err) {
      // Revertir
      setAppointments((prev) => prev.map((a) => (a.id === appt.id ? { ...a, appointment_datetime: prevDatetime } : a)))
      toast.error('No se pudo reprogramar', { description: err instanceof Error ? err.message : undefined })
    }
  }

  const canDragAppointment = (appt: AppointmentWithRelations): boolean => {
    if (isLeadership(currentUserRole as AppRole)) return true
    // Con visibilidad de equipo (data_scope='team') puede reprogramar cualquier agenda del equipo,
    // igual que el backend. El resto (scope 'own'), solo las suyas.
    if (currentUserScope === 'team') return true
    return appt.closer_id === currentUserId || appt.setter_id === currentUserId
  }

  // Hora actual, para la línea "ahora" del calendario (se refresca cada minuto).
  const [nowTick, setNowTick] = useState<Date>(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNowTick(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])

  // Id de la agenda que se está arrastrando en el calendario (drag & drop para reprogramar).
  const [draggingId, setDraggingId] = useState<string | null>(null)
  // Origen del drag nativo, para distinguir un click real (micro-jitter de trackpad) de un arrastre intencional.
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null)
  const DRAG_MIN_DISTANCE_PX = 8

  // Orden de la vista "tabla": por defecto, las últimas agendas RESERVADAS primero
  // (created_at desc), no la fecha del evento — para ver rápido lo que va entrando.
  const [sorting, setSorting] = useState<SortingState>([{ id: 'created_at', desc: true }])

  const columns = useMemo(
    () => [
      columnHelper.accessor('created_at', {
        header: 'Reservado el',
        cell: ({ getValue }) => <span className="text-muted-foreground text-sm">{formatDateTime(getValue())}</span>,
      }),
      columnHelper.accessor('appointment_datetime', {
        header: 'Fecha/Hora',
        cell: ({ getValue }) => <span className="text-foreground text-sm">{formatDateTime(getValue())}</span>,
      }),
      columnHelper.display({
        id: 'contact',
        header: 'Contacto',
        cell: ({ row }) => (
          <button
            className="text-brand-400 hover:text-brand-300 text-sm font-medium"
            onClick={(e) => {
              e.stopPropagation()
              router.push(`/${tenant}/crm/contactos/${row.original.contact_id}`)
            }}
          >
            {row.original.contacts?.full_name || '—'}
          </button>
        ),
      }),
      columnHelper.display({
        id: 'setter',
        header: 'Setter',
        cell: ({ row }) =>
          canReasignarSetter ? (
            <div onClick={(e) => e.stopPropagation()}>
              <Select
                value={row.original.setter_id ?? '__none__'}
                onValueChange={(v) => void reasignarSetterRef.current(row.original.id, v)}
                disabled={setterGuardandoId === row.original.id}
              >
                <SelectTrigger className="h-8 w-[150px] text-sm" aria-label="Setter de la agenda">
                  <SelectValue placeholder="Sin setter" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Sin setter</SelectItem>
                  {setters.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!row.original.setter_id &&
                (() => {
                  const sug = sugerirSetter({
                    agendaCreadaEn: row.original.created_at,
                    mensajes: [],
                    mapaUsuariosGhl: new Map(),
                    settersActivos: setters.map((u) => u.id),
                  })
                  const nombre = sug ? setters.find((u) => u.id === sug.setterId)?.full_name : null
                  if (!sug || !nombre) return null
                  return (
                    <button
                      type="button"
                      className="text-brand-400 mt-1 block text-left text-xs underline"
                      title={sug.motivos.join('. ')}
                      onClick={() => void reasignarSetterRef.current(row.original.id, sug.setterId)}
                    >
                      Sugerida: {nombre} · Aplicar
                    </button>
                  )
                })()}
            </div>
          ) : (
            <span className="text-muted-foreground text-sm">{row.original.setter?.full_name || '—'}</span>
          ),
      }),
      columnHelper.display({
        id: 'closer',
        header: 'Closer',
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">{row.original.closer?.full_name || '—'}</span>
        ),
      }),
      columnHelper.accessor('status', {
        header: 'Estado',
        cell: ({ getValue, row }) => {
          const s = getValue()
          const category = getAppointmentCategory(s, hasPurchased(row.original))
          const conflict = row.original.contact_id ? closerConflicts[row.original.contact_id] : undefined
          return (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge className={`border text-xs gap-1 ${CATEGORY_BADGE_CLASSES[category]}`}>
                {category === 'compra' && <Banknote className="w-3 h-3" />}
                {CATEGORY_LABELS[category]}
              </Badge>
              {row.original.contact_id && devueltos.has(row.original.contact_id) ? (
                <Badge className="border text-xs gap-1 bg-red-500/10 text-red-400 border-red-500/30">
                  <Undo2 className="w-3 h-3" />
                  Devuelto
                </Badge>
              ) : null}
              {row.original.needs_followup ? (
                <Badge className="border text-xs bg-indigo-500/20 text-indigo-300 border-indigo-500/30">
                  Seguimiento
                </Badge>
              ) : null}
              {isNoShow(row.original.rescheduled_from_status) && (
                <Badge className="border text-xs bg-red-500/10 text-red-400 border-red-500/30">
                  Reagendar / No se presentó
                </Badge>
              )}
              {row.original.rescheduled_from_status === 'show' && (
                <Badge className="border text-xs bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
                  Reagenda / Show
                </Badge>
              )}
              {conflict && (
                <div className="flex items-center gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                  <Badge
                    className="border text-xs bg-amber-500/20 text-amber-400 border-amber-500/30"
                    title="Este contacto ya fue atendido por otro closer en una cita anterior"
                  >
                    ⚠ Ya atendido por {conflict.owning_closer_name}
                  </Badge>
                  {canReassignConflict && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-xs border-amber-700/60 text-amber-400 hover:bg-amber-500/10"
                      disabled={reassigningConflictId === conflict.conflicting_appointment_id}
                      onClick={() =>
                        handleReassignConflict(conflict.conflicting_appointment_id, conflict.owning_closer_id)
                      }
                    >
                      Reasignar a {conflict.owning_closer_name}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )
        },
      }),
      columnHelper.accessor('source', {
        header: 'Fuente',
        cell: ({ getValue }) => <span className="text-muted-foreground text-sm">{getValue() || '—'}</span>,
      }),
      // Origen del lead: la IA (Instagram/Facebook Setting) marca sus propios leads con
      // utm_source 'instagram-setting'/'facebook-setting' + utm_term conteniendo "IA".
      // El resto de UTMs se muestran como evidencia capturada. Sin UTM = sin atribuir: no basta para
      // afirmar orgánico, referido o directo.
      columnHelper.display({
        id: 'origin',
        header: 'Origen',
        cell: ({ row }) => {
          const a = row.original
          const meta = metaAttributionFor(a)
          const isIA =
            ['instagram-setting', 'facebook-setting'].includes(a.utm_source || '') &&
            (a.utm_term || '').toUpperCase().includes('IA')
          const utm = a.utm_source || a.utm_campaign
          const fullTooltip = [
            a.utm_source && `source: ${a.utm_source}`,
            a.utm_medium && `medium: ${a.utm_medium}`,
            a.utm_campaign && `campaign: ${a.utm_campaign}`,
            a.utm_content && `content: ${a.utm_content}`,
            a.utm_term && `term: ${a.utm_term}`,
          ]
            .filter(Boolean)
            .join(' · ')
          if (isIA) {
            return (
              <Badge
                className="border text-xs bg-violet-500/20 text-violet-300 border-violet-500/30"
                title={fullTooltip}
              >
                IA{a.utm_source === 'instagram-setting' ? ' (IG)' : a.utm_source === 'facebook-setting' ? ' (FB)' : ''}
              </Badge>
            )
          }
          const etiquetaUtm = utmLegible(a.utm_content) ?? utmLegible(a.utm_campaign) ?? utmLegible(a.utm_source)
          return utm ? (
            <Badge className="border text-xs bg-sky-500/20 text-sky-300 border-sky-500/30" title={fullTooltip}>
              UTM: {meta.ad.name ?? meta.campaign.name ?? etiquetaUtm ?? 'sin resolver'}
            </Badge>
          ) : (
            <Badge className="border text-xs bg-zinc-500/20 text-muted-foreground border-border/30">Sin UTM</Badge>
          )
        },
      }),
      columnHelper.display({
        id: 'meta_identity',
        header: 'Campaña / anuncio',
        cell: ({ row }) => {
          const meta = metaAttributionFor(row.original)
          const senalMeta = esSenalMeta(row.original.utm_source)
          const campaignLabel =
            meta.campaign.name ??
            (senalMeta ? utmLegible(row.original.utm_campaign) : null) ??
            (meta.campaign.externalId ? 'Campaña no identificada' : null)
          const adLabel =
            meta.ad.name ??
            (senalMeta ? utmLegible(row.original.utm_content) : null) ??
            (meta.ad.externalId ? 'Anuncio sin nombre' : null)
          if (!campaignLabel && !adLabel) return <span className="text-muted-foreground text-sm">—</span>
          const audit = [
            meta.campaign.externalId && `Campaign ID: ${meta.campaign.externalId}`,
            meta.ad.externalId && `Ad ID: ${meta.ad.externalId}`,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div className="max-w-64" title={audit || undefined}>
              {campaignLabel && <p className="truncate text-sm text-foreground">{campaignLabel}</p>}
              {adLabel && <p className="truncate text-xs text-muted-foreground">{adLabel}</p>}
            </div>
          )
        },
      }),
      columnHelper.accessor('utm_campaign', {
        header: 'UTM Campaign',
        cell: ({ getValue }) => <span className="text-muted-foreground text-sm">{getValue() || '—'}</span>,
      }),
      columnHelper.accessor('utm_medium', {
        header: 'UTM Medium',
        cell: ({ getValue }) => <span className="text-muted-foreground text-sm">{getValue() || '—'}</span>,
      }),
      columnHelper.accessor('utm_content', {
        header: 'UTM Content',
        cell: ({ getValue }) => <span className="text-muted-foreground text-sm">{getValue() || '—'}</span>,
      }),
    ],
    [
      canReasignarSetter,
      setterGuardandoId,
      setters,
      closerConflicts,
      devueltos,
      reassigningConflictId,
      canReassignConflict,
      handleReassignConflict,
      hasPurchased,
      metaAttributionFor,
      router,
      tenant,
    ]
  )

  const table = useReactTable({
    data: filteredAppointments,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: coreRowModel,
    getSortedRowModel: sortedRowModel,
    getFilteredRowModel: filteredRowModel,
  })

  // Orden cronológico de las citas visibles en el calendario (día/semana y filtros activos) para
  // moverse entre ellas desde el panel de detalle sin cerrarlo (clave en móvil, donde volver a
  // pulsar una tarjeta es incómodo). Antes recorría las 1026 citas de la subcuenta.
  const navAppointments = useMemo(() => {
    const visibles = new Map<string, AppointmentWithRelations>()
    for (const slots of calendarGrid.values()) {
      for (const slot of slots) visibles.set(slot.appt.id, slot.appt)
    }
    return [...visibles.values()].sort(
      (a, b) => new Date(a.appointment_datetime).getTime() - new Date(b.appointment_datetime).getTime()
    )
  }, [calendarGrid])
  const selectedNavIndex = selectedAppointment ? navAppointments.findIndex((a) => a.id === selectedAppointment.id) : -1

  // Closers/setters (y cold callers) pueden marcar asistencia/estado de SUS agendas; el endpoint
  // server-side valida que sea su propia agenda. Liderazgo puede con todas.
  const canChangeStatus = ['admin', 'director', 'manager', 'closer', 'setter', 'cold_caller'].includes(currentUserRole)
  // Borrar agendas es exclusivo de admin: es lo único que hace que dejen de contar en los KPIs.
  const isAdmin = currentUserRole === 'admin'
  // canReassignConflict y handleReassignConflict se declaran junto a hasPurchased (arriba):
  // el useMemo de columnas depende de ellos.

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Agendas</h1>
          <p className="text-muted-foreground text-sm mt-1">Todas las citas y reuniones</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <GoogleCalendarSettings tenant={tenant} />
          <FathomPersonalSettings tenant={tenant} />
          <Button ref={nuevaAgendaTriggerRef} onClick={() => setShowNewModal(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Nueva agenda
          </Button>
        </div>
      </div>

      {/* View switcher */}
      <div className="flex items-center gap-1 dashboard-card p-1 w-fit max-w-full overflow-x-auto">
        <button
          onClick={() => setView('tabla')}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === 'tabla' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Table2 className="w-4 h-4" />
          Tabla
        </button>
        <button
          onClick={() => setView('calendario')}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === 'calendario' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          Calendario
        </button>
        <button
          onClick={() => setView('analisis')}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === 'analisis' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Análisis IA
        </button>
        <button
          onClick={() => setView('metricas')}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === 'metricas' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <UsersIcon className="w-4 h-4" />
          Métricas equipo
        </button>
      </div>

      {faltanCitas &&
        (errorCarga ? (
          <div role="alert" className="rounded-lg border border-border px-4 py-10 text-center text-sm">
            <p className="text-foreground">No se pudieron cargar las citas anteriores.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => fetchData()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <div role="status" aria-label="Cargando el histórico de citas" className="space-y-3">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ))}

      {!faltanCitas && view === 'tabla' && (
        <>
          {/* Filters */}
          <div className="flex flex-wrap gap-3">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Buscar por nombre, email o teléfono..."
              className="flex-1 min-w-[200px]"
            />

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-40 border-border bg-card max-sm:w-[calc(50%-0.375rem)]">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los estados</SelectItem>
                <SelectItem value="sin_marcar">Pasadas sin marcar</SelectItem>
                {Object.entries(STATUS_LABELS).map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={channelFilter} onValueChange={setChannelFilter}>
              <SelectTrigger className="w-40 border-border bg-card max-sm:w-[calc(50%-0.375rem)]">
                <SelectValue placeholder="Canal" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los canales</SelectItem>
                <SelectItem value="instagram">Instagram</SelectItem>
                <SelectItem value="facebook">Facebook</SelectItem>
                <SelectItem value="other">Otros</SelectItem>
              </SelectContent>
            </Select>

            <Select value={setterFilter} onValueChange={setSetterFilter}>
              <SelectTrigger className="w-40 border-border bg-card max-sm:w-[calc(50%-0.375rem)]">
                <SelectValue placeholder="Setter" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los setters</SelectItem>
                <SelectItem value="__none__">Sin setter asignado</SelectItem>
                {setters.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={closerFilter} onValueChange={setCloserFilter}>
              <SelectTrigger className="w-40 border-border bg-card max-sm:w-[calc(50%-0.375rem)]">
                <SelectValue placeholder="Closer" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los closers</SelectItem>
                <SelectItem value="__none__">Sin closer asignado</SelectItem>
                {closers.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <DateRangeCalendarPopover
              from={dateFrom}
              to={dateTo}
              onFromChange={setDateFrom}
              onToChange={setDateTo}
              className="w-full sm:w-72"
            />

            {/* Duplicadas: solo aparece si hay alguna. El admin las abre y las borra desde el detalle. */}
            {duplicateIds.size > 0 && (
              <Button
                variant={onlyDuplicates ? 'default' : 'outline'}
                onClick={() => setOnlyDuplicates((v) => !v)}
                className={
                  onlyDuplicates
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'border-amber-700/60 text-amber-400 hover:bg-amber-500/10'
                }
                title="Mismo contacto con más de una agenda el mismo día"
              >
                <Copy className="w-4 h-4 mr-1.5" />
                Posibles duplicadas ({duplicateIds.size})
              </Button>
            )}

            {appointments.some((a) => a.needs_followup) && (
              <Button
                variant={onlyFollowUp ? 'default' : 'outline'}
                onClick={() => setOnlyFollowUp((v) => !v)}
                className={
                  onlyFollowUp
                    ? 'bg-indigo-600 hover:bg-indigo-500'
                    : 'border-indigo-700/60 text-indigo-300 hover:bg-indigo-500/10'
                }
                title="Agendas marcadas en seguimiento"
              >
                En seguimiento ({appointments.filter((a) => a.needs_followup).length})
              </Button>
            )}
            {hasTableFilters && (
              <Button
                variant="ghost"
                onClick={clearTableFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4 mr-1.5" /> Limpiar filtros
              </Button>
            )}
          </div>

          {onlyDuplicates && (
            <p className="text-xs text-amber-400/90">
              Mostrando contactos con más de una agenda el mismo día (revisa antes: dos llamadas reales también salen
              aquí). Abre la que sobra y{' '}
              {isAdmin
                ? 'bórrala con «Borrar duplicada» para que deje de contar en los KPIs.'
                : 'pide a un admin que la borre: solo dirección puede hacerlo.'}
            </p>
          )}

          {canReasignarSetter && selectedVisible.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-700/50 bg-brand-500/10 px-3 py-2">
              <span className="text-sm text-foreground">
                {selectedVisible.length}{' '}
                {selectedVisible.length === 1 ? 'agenda seleccionada' : 'agendas seleccionadas'}
              </span>
              <Select value={bulkSetterId} onValueChange={setBulkSetterId}>
                <SelectTrigger
                  className="w-48 bg-card border-border"
                  aria-label="Setter para las agendas seleccionadas"
                >
                  <SelectValue placeholder="Asignar a setter…" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {setters.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={handleBulkAssign}
                disabled={bulkSaving || !bulkSetterId || selectedVisible.length > MAX_REASIGNACION_MASIVA}
                className="bg-brand-600 hover:bg-brand-500"
              >
                {bulkSaving ? 'Asignando…' : 'Asignar'}
              </Button>
              <Button variant="ghost" onClick={() => setSelectedIds(new Set())} disabled={bulkSaving}>
                Quitar selección
              </Button>
              {selectedVisible.length > MAX_REASIGNACION_MASIVA && (
                <span className="text-xs text-amber-400/90">Máximo {MAX_REASIGNACION_MASIVA} por vez.</span>
              )}
            </div>
          )}

          {/* Table */}
          {loading ? (
            <div className="space-y-3">
              {[...Array(6)].map((_, i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-border overflow-x-auto">
              {/* En el móvil la cabecera no se pinta: el orden se elige aquí. */}
              <select
                aria-label="Ordenar"
                value={sorting[0] ? `${sorting[0].id}:${sorting[0].desc ? 'desc' : 'asc'}` : ''}
                onChange={(e) => {
                  const [id, dir] = e.target.value.split(':')
                  setSorting([{ id, desc: dir === 'desc' }])
                }}
                className="min-h-11 w-full border-b border-border bg-background px-3 text-foreground sm:hidden"
              >
                <option value="created_at:desc">Reservadas más recientes</option>
                <option value="created_at:asc">Reservadas más antiguas</option>
                <option value="appointment_datetime:desc">Cita: la última primero</option>
                <option value="appointment_datetime:asc">Cita: la más próxima primero</option>
              </select>
              <Table lista>
                <TableHeader>
                  {table.getHeaderGroups().map((hg) => (
                    <TableRow key={hg.id} className="border-border hover:bg-transparent">
                      {canReasignarSetter && (
                        <TableHead className="w-8">
                          <input
                            type="checkbox"
                            aria-label="Seleccionar todas las agendas visibles"
                            className="accent-brand-500"
                            checked={
                              table.getRowModel().rows.length > 0 &&
                              table.getRowModel().rows.every((r) => selectedIds.has(r.original.id))
                            }
                            onChange={(e) =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev)
                                for (const r of table.getRowModel().rows) {
                                  if (e.target.checked) next.add(r.original.id)
                                  else next.delete(r.original.id)
                                }
                                return next
                              })
                            }
                          />
                        </TableHead>
                      )}
                      {hg.headers.map((h) => {
                        const canSort = h.column.getCanSort()
                        const sortDir = h.column.getIsSorted()
                        return (
                          <TableHead key={h.id} className="text-muted-foreground">
                            {canSort ? (
                              <button
                                type="button"
                                onClick={h.column.getToggleSortingHandler()}
                                className="flex items-center gap-1 hover:text-foreground"
                              >
                                {flexRender(h.column.columnDef.header, h.getContext())}
                                {sortDir === 'asc' ? (
                                  <ArrowUp className="w-3 h-3" />
                                ) : sortDir === 'desc' ? (
                                  <ArrowDown className="w-3 h-3" />
                                ) : (
                                  <ArrowUpDown className="w-3 h-3 opacity-40" />
                                )}
                              </button>
                            ) : (
                              flexRender(h.column.columnDef.header, h.getContext())
                            )}
                          </TableHead>
                        )
                      })}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={columns.length + (canReasignarSetter ? 1 : 0)} className="text-center py-12">
                        <Calendar className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                        <p className="text-muted-foreground">No se encontraron agendas</p>
                      </TableCell>
                    </TableRow>
                  ) : (
                    table.getRowModel().rows.map((row) => (
                      <TableRow
                        key={row.id}
                        className="border-border hover:bg-card/50 cursor-pointer"
                        onClick={() => {
                          setSelectedAppointment(row.original)
                          setSheetOpen(true)
                        }}
                      >
                        {canReasignarSetter && (
                          <TableCell className="w-8" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label="Seleccionar agenda"
                              className="accent-brand-500"
                              checked={selectedIds.has(row.original.id)}
                              onChange={() => toggleSelected(row.original.id)}
                            />
                          </TableCell>
                        )}
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}

          <p className="text-xs text-muted-foreground">{filteredAppointments.length} agendas</p>
        </>
      )}

      {view === 'calendario' && (
        <div className={faltanCitas ? 'hidden' : 'space-y-4'}>
          {/* Navegación de semana: botones con etiqueta en escritorio e iconos grandes en móvil */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Toggle Día / Semana */}
              <div className="flex shrink-0 rounded-md border border-border overflow-hidden">
                <button
                  className={`px-3 py-1.5 text-sm ${calMode === 'day' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
                  onClick={() => {
                    setCalMode('day')
                    setWeekStart(startOfDay(new Date()))
                  }}
                >
                  Día
                </button>
                <button
                  className={`px-3 py-1.5 text-sm ${calMode === 'week' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
                  onClick={() => {
                    setCalMode('week')
                    setWeekStart((prev) => getMondayOfWeek(prev))
                  }}
                >
                  Semana
                </button>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="border-border px-2 text-foreground sm:px-3"
                aria-label={calMode === 'day' ? 'Día anterior' : 'Semana anterior'}
                onClick={() => setWeekStart((prev) => addDays(prev, calMode === 'day' ? -1 : -7))}
              >
                <ChevronLeft className="w-4 h-4 sm:mr-1" />
                <span className="hidden sm:inline">{calMode === 'day' ? 'Día anterior' : 'Semana anterior'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="border-border px-2.5 text-foreground sm:px-3"
                onClick={() => setWeekStart(calMode === 'day' ? startOfDay(new Date()) : getMondayOfWeek(new Date()))}
              >
                Hoy
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="border-border px-2 text-foreground sm:px-3"
                aria-label={calMode === 'day' ? 'Día siguiente' : 'Semana siguiente'}
                onClick={() => setWeekStart((prev) => addDays(prev, calMode === 'day' ? 1 : 7))}
              >
                <span className="hidden sm:inline sm:mr-1">
                  {calMode === 'day' ? 'Día siguiente' : 'Semana siguiente'}
                </span>
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            <div className="flex items-center gap-2 justify-between sm:justify-end">
              {calMode === 'week' && (isLeadership(currentUserRole as AppRole) || currentUserScope === 'team') && (
                <Select value={calendarUserFilter} onValueChange={setCalendarUserFilter}>
                  <SelectTrigger className="w-40 bg-card border-border sm:w-48">
                    <SelectValue placeholder="Todo el equipo" />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="all">Todo el equipo</SelectItem>
                    {closers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.full_name} (closer)
                      </SelectItem>
                    ))}
                    {setters.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.full_name} (setter)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <p className="text-xs text-muted-foreground whitespace-nowrap sm:text-sm">
                {calMode === 'day'
                  ? formatDate(weekStart.toISOString())
                  : `${formatDate(weekDays[0].toISOString())} — ${formatDate(weekDays[6].toISOString())}`}
              </p>
            </div>
          </div>

          {/* Modo día: elige qué closers ver como columnas (lanes). Vacío = todos. */}
          {calMode === 'day' && closers.length > 0 && (
            <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1">
              <span className="shrink-0 text-xs text-muted-foreground">Closers:</span>
              <button
                onClick={() => setDayCloserIds([])}
                className={`min-h-8 shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  dayCloserIds.length === 0
                    ? 'bg-brand-600 text-white border-brand-500'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                Todos
              </button>
              {closers.map((c) => {
                const on = dayCloserIds.includes(c.id)
                return (
                  <button
                    key={c.id}
                    onClick={() => setDayCloserIds((prev) => (on ? prev.filter((x) => x !== c.id) : [...prev, c.id]))}
                    className={`min-h-8 shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      on
                        ? 'bg-brand-600 text-white border-brand-500'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {c.full_name}
                  </button>
                )
              })}
            </div>
          )}

          {/* Grid semanal / diario */}
          <AgendaMovil
            citas={navAppointments.map((a) => {
              const categoria = getAppointmentCategory(a.status, hasPurchased(a))
              return {
                id: a.id,
                fecha: a.appointment_datetime,
                nombre: a.contacts?.full_name || 'Sin nombre',
                detalle: `${a.closer?.full_name || 'Sin closer'} · ${leadOriginFor(a).shortLabel}`,
                estado: CATEGORY_LABELS[categoria],
                claseEstado: CATEGORY_BADGE_CLASSES[categoria],
                tenue: categoria === 'cancelada',
              }
            })}
            onAbrir={(id) => {
              setSelectedAppointment(navAppointments.find((a) => a.id === id) ?? null)
              setSheetOpen(true)
            }}
          />
          <div className="max-sm:hidden rounded-lg border border-border overflow-x-auto overscroll-x-contain">
            <div style={{ minWidth: calMode === 'day' ? 60 + calColumns.length * 170 : 900 }}>
              {/* Cabecera: días (semana) o closers (día) */}
              <div
                className="grid border-b border-border"
                style={{ gridTemplateColumns: `60px repeat(${calColumns.length}, 1fr)` }}
              >
                <div className="p-2" />
                {calColumns.map((col) => (
                  <div
                    key={col.key}
                    className={`p-2 text-center border-l border-border ${col.today ? 'bg-brand-500/10' : ''}`}
                  >
                    <p className={`text-sm font-semibold truncate ${col.today ? 'text-brand-400' : 'text-foreground'}`}>
                      {col.label}
                    </p>
                    {col.sub && <p className="text-xs text-muted-foreground">{col.sub}</p>}
                  </div>
                ))}
              </div>

              {/* Cuerpo: columna de horas + columnas (días o closers) con eventos posicionados en absoluto */}
              <div className="grid" style={{ gridTemplateColumns: `60px repeat(${calColumns.length}, 1fr)` }}>
                {/* Columna de horas */}
                <div>
                  {CALENDAR_HOURS.map((hour) => (
                    <div
                      key={hour}
                      style={{ height: `${pxPerHour}px` }}
                      className="p-2 text-xs text-muted-foreground text-right pr-3 border-b border-border last:border-b-0"
                    >
                      {String(hour).padStart(2, '0')}:00
                    </div>
                  ))}
                </div>

                {/* Columnas (días o closers) */}
                {calColumns.map((col, dayIdx) => {
                  const dayAppointments = calendarGrid.get(dayIdx) ?? []
                  // Línea "ahora" (estilo Google Calendar): solo en la columna de hoy.
                  const firstHour = CALENDAR_HOURS[0]
                  const lastHour = CALENDAR_HOURS[CALENDAR_HOURS.length - 1] + 1
                  const nowHours = nowTick.getHours() + nowTick.getMinutes() / 60
                  const showNowLine = col.today && nowHours >= firstHour && nowHours <= lastHour
                  const nowTop = (nowHours - firstHour) * pxPerHour

                  return (
                    <div
                      key={dayIdx}
                      className="relative border-l border-border"
                      style={{ height: `${pxPerHour * CALENDAR_HOURS.length}px` }}
                      onDragOver={(e) => {
                        if (!draggingId) return
                        e.preventDefault()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (!draggingId) return
                        const id = draggingId
                        const origin = dragOriginRef.current
                        setDraggingId(null)
                        dragOriginRef.current = null
                        const appt = appointments.find((a) => a.id === id)
                        if (!appt) return
                        if (origin) {
                          const distance = Math.hypot(e.clientX - origin.x, e.clientY - origin.y)
                          if (distance < DRAG_MIN_DISTANCE_PX) {
                            // Micro-jitter de trackpad: era un click, no un arrastre. El navegador
                            // suprime el onClick nativo tras un dragstart, así que abrimos el detalle aquí.
                            setSelectedAppointment(appt)
                            setSheetOpen(true)
                            return
                          }
                        }
                        if (!canDragAppointment(appt)) {
                          toast.error('Solo puedes reprogramar tus propias agendas')
                          return
                        }
                        const rect = e.currentTarget.getBoundingClientRect()
                        const offsetY = e.clientY - rect.top
                        let hoursFromStart = offsetY / pxPerHour
                        // Snap a 15 minutos
                        hoursFromStart = Math.round(hoursFromStart * 4) / 4
                        const newDate = new Date(col.date)
                        newDate.setHours(firstHour, 0, 0, 0)
                        newDate.setMinutes(newDate.getMinutes() + hoursFromStart * 60)
                        rescheduleAppointment(appt, newDate.toISOString())
                      }}
                    >
                      {/* Líneas horizontales de fondo por hora */}
                      {CALENDAR_HOURS.map((hour) => (
                        <div
                          key={hour}
                          className="absolute left-0 right-0 border-b border-border"
                          style={{ top: `${(hour - CALENDAR_HOURS[0]) * pxPerHour}px`, height: `${pxPerHour}px` }}
                        />
                      ))}

                      {/* Barra "ahora" */}
                      {showNowLine && (
                        <div
                          className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
                          style={{ top: `${nowTop}px` }}
                        >
                          <div className="w-1.5 h-1.5 rounded-full bg-pink-500 -ml-[3px]" />
                          <div className="flex-1 h-[2px] bg-gradient-to-r from-pink-500 to-brand-500" />
                        </div>
                      )}

                      {dayAppointments.map(({ appt, top, height, colIndex, colCount }) => {
                        const category = getAppointmentCategory(appt.status, hasPurchased(appt))
                        const leadScore = appointmentLeadScore(appt)
                        const leadOrigin = leadOriginFor(appt)
                        const metaAttribution = metaAttributionFor(appt)
                        const isCancelled = category === 'cancelada'
                        const draggable = !isCancelled && canDragAppointment(appt)
                        // Contenido adaptativo a la altura real del bloque: el formato completo ocupa
                        // ~76px, así que en semana (52px/h) una card de 60 min no cabe y sus líneas
                        // se salían tapando la cita de abajo. xs = 1 línea, sm = 2 líneas, full = todo.
                        // La categoría la sigue comunicando el color del bloque y el tooltip.
                        const tier = height < 46 ? 'xs' : height < 84 ? 'sm' : 'full'
                        return (
                          <button
                            key={appt.id}
                            draggable={draggable}
                            onDragStart={(e) => {
                              setDraggingId(appt.id)
                              dragOriginRef.current = { x: e.clientX, y: e.clientY }
                              e.dataTransfer.effectAllowed = 'move'
                            }}
                            onDragEnd={() => {
                              setDraggingId(null)
                              dragOriginRef.current = null
                            }}
                            onClick={() => {
                              setSelectedAppointment(appt)
                              setSheetOpen(true)
                            }}
                            title={`${new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }).format(new Date(appt.appointment_datetime))} · ${appt.contacts?.full_name || '—'} · Closer: ${appt.closer?.full_name || 'Sin closer'} · ${leadOrigin.detail} · ${CATEGORY_LABELS[category]} · Lead score: ${leadScore.puntuacion === null ? 'sin datos' : `${leadScore.puntuacion}/100`}`}
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              left: `calc(${(colIndex / colCount) * 100}% + 2px)`,
                              width: `calc(${(1 / colCount) * 100}% - 4px)`,
                            }}
                            className={`absolute text-left border rounded overflow-hidden transition-colors ${
                              tier === 'xs' ? 'px-2 py-0.5' : tier === 'sm' ? 'px-2 py-1' : 'px-2 py-1.5'
                            } ${
                              draggable ? 'cursor-grab active:cursor-grabbing' : ''
                            } ${CATEGORY_BLOCK_CLASSES[category]} ${isCancelled ? 'z-10' : 'z-20'} ${appt.needs_followup ? 'ring-2 ring-indigo-400/70' : ''}`}
                          >
                            {tier !== 'full' ? (
                              <p className="text-2xs leading-none text-foreground flex items-center gap-1">
                                {category === 'compra' && (
                                  <Banknote className="w-3 h-3 text-green-400 shrink-0" aria-label="Venta" />
                                )}
                                {appt.contact_id && devueltos.has(appt.contact_id) && (
                                  <Undo2 className="w-3 h-3 text-red-400 shrink-0" aria-label="Devuelto" />
                                )}
                                <span className="min-w-0 truncate">
                                  {new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' }).format(
                                    new Date(appt.appointment_datetime)
                                  )}{' '}
                                  {appt.contacts?.full_name || '—'}
                                </span>
                                {tier === 'xs' && (
                                  <span className="ml-auto flex shrink-0 items-center gap-1">
                                    <span className="text-[9px] font-semibold tracking-wide text-muted-foreground">
                                      {leadOrigin.shortLabel}
                                    </span>
                                    <LeadScoreDot score={leadScore} size="md" />
                                  </span>
                                )}
                              </p>
                            ) : null}
                            {tier !== 'xs' ? (
                              <p className="text-3xs text-brand-300 flex items-center gap-1">
                                <span className="min-w-0 truncate">{appt.closer?.full_name || 'Sin closer'}</span>
                                <span
                                  className="ml-auto shrink-0 rounded border border-border/70 bg-background/30 px-1 py-0.5 text-[9px] font-semibold leading-none tracking-wide text-muted-foreground"
                                  title={leadOrigin.detail}
                                >
                                  {leadOrigin.shortLabel}
                                </span>
                                <LeadScoreDot score={leadScore} size="md" />
                              </p>
                            ) : null}
                            {tier === 'full' ? (
                              <>
                                {(metaAttribution.ad.name || metaAttribution.campaign.name) && (
                                  <p
                                    className="text-3xs text-muted-foreground truncate"
                                    title={metaAttribution.ad.name ?? metaAttribution.campaign.name ?? undefined}
                                  >
                                    {metaAttribution.ad.name ?? metaAttribution.campaign.name}
                                  </p>
                                )}
                                {appt.setter?.full_name && (
                                  <p className="text-3xs text-muted-foreground truncate">{appt.setter.full_name}</p>
                                )}
                                <div className="flex items-center gap-1 flex-wrap mt-1">
                                  <Badge
                                    className={`border text-3xs gap-1 whitespace-nowrap ${CATEGORY_BADGE_CLASSES[category]}`}
                                  >
                                    {category === 'compra' && <Banknote className="w-3 h-3" />}
                                    {CATEGORY_LABELS[category]}
                                  </Badge>
                                  {appt.needs_followup ? (
                                    <Badge className="border text-3xs bg-indigo-500/20 text-indigo-300 border-indigo-500/30 whitespace-nowrap">
                                      Seguimiento
                                    </Badge>
                                  ) : null}
                                  {appt.duration_minutes ? (
                                    <span className="text-3xs text-muted-foreground whitespace-nowrap">
                                      {appt.duration_minutes} min
                                    </span>
                                  ) : null}
                                </div>
                              </>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-muted-foreground"
            aria-label="Leyenda del calendario"
          >
            <span className="font-medium text-foreground">Lead score</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Alto
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              Medio
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-400" />
              Bajo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
              Sin datos
            </span>
            <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-foreground">SET</strong> setter
            </span>
            <span>
              <strong className="font-semibold text-foreground">COLAB</strong> colaborador
            </span>
            <span>
              <strong className="font-semibold text-foreground">ORG</strong> social orgánico
            </span>
            <span>
              <strong className="font-semibold text-foreground">WEB</strong> web/directo
            </span>
          </div>
        </div>
      )}

      {!faltanCitas && view === 'analisis' && (
        <AgendasAnalysisView
          aiKpis={aiKpis}
          pendingAnalysisAppointments={pendingAnalysisAppointments}
          analyzedAppointments={analyzedAppointments}
          onSelectAppointment={(appt) => {
            setSelectedAppointment(appt)
            setSheetOpen(true)
          }}
        />
      )}

      {!faltanCitas && view === 'metricas' && (
        <AgendasMetricsView
          metricsPeriodPreset={metricsPeriodPreset}
          onMetricsPeriodPresetChange={setMetricsPeriodPreset}
          metricsCustomFrom={metricsCustomFrom}
          metricsCustomTo={metricsCustomTo}
          onMetricsCustomFromChange={setMetricsCustomFrom}
          onMetricsCustomToChange={setMetricsCustomTo}
          setterMetrics={setterMetrics}
          prevSetterMetrics={prevSetterMetrics}
          closerMetrics={closerMetrics}
          prevCloserMetrics={prevCloserMetrics}
          hasPrevPeriod={hasPrevPeriod}
          tipoNegocio={tipoNegocio}
          sinMarcar={medirAsistencia(metricsAppointments).sinMarcar}
          citas={metricsAppointments}
          citasSinFiltrar={desglosadasDelPeriodo}
          dimensiones={dimensiones}
          filtros={filtrosAgendas}
          onFiltrosChange={setFiltrosAgendas}
        />
      )}

      {/* Detail Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="bg-card border-border text-foreground w-full sm:max-w-xl overflow-y-auto">
          {navAppointments.length > 1 && selectedNavIndex !== -1 && (
            <div className="mb-4 flex items-center justify-between gap-2 max-sm:mr-8">
              <Button
                variant="outline"
                size="sm"
                className="border-border text-foreground"
                disabled={selectedNavIndex <= 0}
                onClick={() => setSelectedAppointment(navAppointments[selectedNavIndex - 1])}
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                Anterior
              </Button>
              <span className="text-xs text-muted-foreground">
                Cita {selectedNavIndex + 1} de {navAppointments.length}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="border-border text-foreground"
                disabled={selectedNavIndex >= navAppointments.length - 1}
                onClick={() => setSelectedAppointment(navAppointments[selectedNavIndex + 1])}
              >
                Siguiente
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          )}
          <SheetHeader>
            {selectedAppointment && (
              <div className="space-y-1">
                <SheetTitle className="text-left text-2xl font-semibold text-foreground text-pretty">
                  <a
                    href={`/${tenant}/crm/contactos/${selectedAppointment.contact_id}`}
                    className="hover:text-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-sm"
                  >
                    {selectedAppointment.contacts?.full_name || 'Contacto sin nombre'}
                  </a>
                </SheetTitle>
                {selectedAppointment.contacts?.email && (
                  <a
                    href={`/${tenant}/crm/contactos/${selectedAppointment.contact_id}`}
                    className="block w-fit text-sm text-brand-400 hover:text-brand-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded-sm"
                  >
                    {selectedAppointment.contacts.email}
                  </a>
                )}
                <p className="text-xs text-muted-foreground">
                  Detalle de agenda · {formatDateTime(selectedAppointment.appointment_datetime)}
                </p>
              </div>
            )}
          </SheetHeader>
          {selectedAppointment && (
            <div className="mt-6">
              <AppointmentDetail
                // El Sheet NO se desmonta al cambiar de cita: solo cambia el prop. Sin esta key, todos
                // los useState(appointment.x) del panel se quedan con los valores de la cita ANTERIOR
                // —notas, URL de grabación, transcripción y el marcado del resultado— y al guardar se
                // escriben en la cita que está abierta ahora. La key fuerza el remontaje, que es lo que
                // reinicializa ese estado.
                key={selectedAppointment.id}
                appointment={selectedAppointment}
                leadOrigin={leadOriginFor(selectedAppointment)}
                metaAttribution={metaAttributionFor(selectedAppointment)}
                canChangeStatus={canChangeStatus}
                currentUserName={currentUserName}
                canDelete={isAdmin}
                canReassignCloser={isLeadership(currentUserRole as AppRole)}
                canReassignSetter={isLeadership(currentUserRole as AppRole)}
                closers={closers}
                setters={setters}
                onStatusChange={handleStatusChange}
                onFieldsSaved={handleFieldsSaved}
                onRescheduled={handleRescheduled}
                onFollowUpChange={handleFollowUpChange}
                onCloserChanged={handleCloserChanged}
                onSetterChanged={handleSetterChanged}
                onCancelled={() => {
                  setSheetOpen(false)
                  fetchData()
                }}
                onDeleted={(id) => {
                  // Quita la fila del estado local para que los KPIs de la pantalla se recalculen ya.
                  setAppointments((prev) => prev.filter((a) => a.id !== id))
                  setSheetOpen(false)
                  setSelectedAppointment(null)
                }}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* New Appointment Modal */}
      <Dialog
        open={showNewModal}
        onOpenChange={(o) => {
          if (!o) {
            setShowNewModal(false)
            resetNewAppointmentForm()
            // Devolver foco al trigger: Radix devuelve al elemento enfocado previo a abrir, pero
            // este Dialog se controla por estado con onClick (sin Trigger) y en algunas apariciones
            // el foco caía en BODY. Restauración explícita tras el commit del unmount.
            requestAnimationFrame(() => nuevaAgendaTriggerRef.current?.focus())
          }
        }}
      >
        <DialogContent className="max-w-lg w-full gap-4 p-5 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground font-semibold">Nueva agenda</DialogTitle>
          </DialogHeader>

          {/* Contact selection */}
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Contacto</p>

            {naSelectedContact ? (
              <div className="bg-muted border border-border rounded-lg p-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">{naSelectedContact.full_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {naSelectedContact.email || naSelectedContact.phone || 'Sin datos'}
                  </p>
                </div>
                <button
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setNaSelectedContact(null)}
                >
                  Cambiar
                </button>
              </div>
            ) : null}

            {naSelectedContact && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Zona horaria del contacto (esta es la que verá el lead en la confirmación de Calendly, no la tuya)
                </p>
                <select
                  value={naContactTimezone}
                  onChange={(e) => setNaContactTimezone(e.target.value)}
                  className={cls}
                >
                  {!TIMEZONE_OPTIONS.some((o) => o.value === naContactTimezone) && (
                    <option value={naContactTimezone}>{naContactTimezone}</option>
                  )}
                  {TIMEZONE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!naSelectedContact && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    placeholder="Buscar por nombre, email o teléfono..."
                    value={naContactSearch}
                    onChange={(e) => setNaContactSearch(e.target.value)}
                    className={`${cls} pl-9`}
                  />
                </div>

                {(naContactResults.length > 0 || naSearchLoading) && (
                  <div className="border border-border rounded-lg overflow-hidden">
                    {naSearchLoading ? (
                      <div className="p-3 text-center text-muted-foreground text-sm">Buscando...</div>
                    ) : (
                      naContactResults.map((c) => (
                        <button
                          key={c.id}
                          className="w-full text-left px-4 py-3 hover:bg-muted transition-colors border-b border-border last:border-0"
                          onClick={() => {
                            setNaSelectedContact(c)
                            setNaContactSearch('')
                            setNaContactResults([])
                          }}
                        >
                          <p className="text-foreground text-sm font-medium">{c.full_name}</p>
                          <p className="text-muted-foreground text-xs">{c.email || c.phone || 'Sin datos'}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}

                {!naShowNewContactForm && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full border-dashed border-border text-brand-400 hover:text-brand-300"
                    onClick={() => {
                      setNaShowNewContactForm(true)
                      setNaNewContactName(naContactSearch)
                    }}
                  >
                    + Crear nuevo contacto
                  </Button>
                )}

                {naShowNewContactForm && (
                  <div className="border border-border rounded-lg p-3 space-y-2">
                    <p className="text-sm font-medium text-foreground">Nuevo contacto</p>
                    <input
                      placeholder="Nombre completo *"
                      value={naNewContactName}
                      onChange={(e) => setNaNewContactName(e.target.value)}
                      className={cls}
                    />
                    <input
                      placeholder="Email"
                      type="email"
                      value={naNewContactEmail}
                      onChange={(e) => setNaNewContactEmail(e.target.value)}
                      className={cls}
                    />
                    <input
                      placeholder="Teléfono"
                      type="tel"
                      value={naNewContactPhone}
                      onChange={(e) => setNaNewContactPhone(e.target.value)}
                      className={cls}
                    />
                    <input
                      placeholder="Instagram (opcional)"
                      value={naNewContactInstagram}
                      onChange={(e) => setNaNewContactInstagram(e.target.value)}
                      className={cls}
                    />
                    <p className="text-xs text-muted-foreground">* Nombre obligatorio, y al menos email o teléfono.</p>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={handleCreateContactInline} disabled={!naNewContactName}>
                        Crear y seleccionar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setNaShowNewContactForm(false)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Setter / Closer */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Setter (opcional)</p>
              <select value={naSetterId} onChange={(e) => setNaSetterId(e.target.value)} className={cls}>
                <option value="">— sin setter —</option>
                {setters.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Closer</p>
              <select value={naCloserId} onChange={(e) => setNaCloserId(e.target.value)} className={cls}>
                <option value="">— sin closer —</option>
                {closers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Agenda: con closer → huecos reales de Calendly (o modo manual); sin closer → manual */}
          {naCloserId ? (
            <div className="space-y-3">
              {naHasCalendly === true && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={naManualMode}
                    onChange={(e) => {
                      setNaManualMode(e.target.checked)
                      setNaSelectedSlot('')
                    }}
                    className="accent-brand-500"
                  />
                  Elegir hora libre en la plataforma (sin crear evento en Calendly)
                </label>
              )}

              {naManualMode ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-foreground">Fecha y hora</p>
                    <input
                      type="datetime-local"
                      value={naDatetime}
                      onChange={(e) => setNaDatetime(e.target.value)}
                      className={cls}
                    />
                  </div>
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-foreground">Duración (min)</p>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      value={naDurationMinutes}
                      onChange={(e) => setNaDurationMinutes(e.target.value)}
                      className={cls}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-foreground">Día</p>
                      <CalendarPopover value={naSlotDate || null} onChange={setNaSlotDate} placeholder="Elige un día" />
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-foreground">Duración (min)</p>
                      <input
                        type="number"
                        min={5}
                        step={5}
                        value={naDurationMinutes}
                        onChange={(e) => setNaDurationMinutes(e.target.value)}
                        className={cls}
                      />
                    </div>
                  </div>

                  {!naSlotDate && (
                    <p className="text-xs text-muted-foreground">
                      Elige un día para ver los huecos disponibles en el Calendly del closer.
                    </p>
                  )}
                  {naSlotDate && naSlotsLoading && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin" /> Cargando huecos de Calendly…
                    </div>
                  )}
                  {naSlotDate && !naSlotsLoading && naHasCalendly === false && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-2">
                      <p className="text-xs text-amber-400">
                        {naCalendlyMsg || 'Este closer no tiene Calendly.'} La cita se creará solo en la app.
                      </p>
                      <input
                        type="datetime-local"
                        value={naDatetime}
                        onChange={(e) => setNaDatetime(e.target.value)}
                        className={cls}
                      />
                    </div>
                  )}
                  {naSlotDate && !naSlotsLoading && naCalendlyMsg && naHasCalendly === null && (
                    <p className="text-xs text-red-400">{naCalendlyMsg}</p>
                  )}
                  {naSlotDate &&
                    !naSlotsLoading &&
                    naHasCalendly === true &&
                    (naSlots.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No hay huecos disponibles ese día. Prueba otra fecha.
                      </p>
                    ) : (
                      <div className="grid grid-cols-4 gap-2 max-h-40 overflow-y-auto">
                        {naSlots.map((s) => {
                          const label = new Date(s.start_time).toLocaleTimeString('es-ES', {
                            hour: '2-digit',
                            minute: '2-digit',
                            timeZone: userTimezone,
                          })
                          const active = naSelectedSlot === s.start_time
                          return (
                            <button
                              key={s.start_time}
                              type="button"
                              onClick={() => setNaSelectedSlot(s.start_time)}
                              className={`rounded-lg border p-2 text-sm transition ${active ? 'border-brand-500 bg-brand-600/20 text-foreground' : 'border-border bg-muted text-foreground hover:border-brand-500/50'}`}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    ))}
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Fecha y hora</p>
                <input
                  type="datetime-local"
                  value={naDatetime}
                  onChange={(e) => setNaDatetime(e.target.value)}
                  className={cls}
                />
                <p className="text-xs text-muted-foreground">Sin closer: cita manual (no se envía a Calendly).</p>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Duración (min)</p>
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={naDurationMinutes}
                  onChange={(e) => setNaDurationMinutes(e.target.value)}
                  className={cls}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              onClick={() => {
                setShowNewModal(false)
                resetNewAppointmentForm()
              }}
              disabled={naSaving}
            >
              Cancelar
            </Button>
            <Button onClick={handleCreateAppointment} disabled={naSaving}>
              {naSaving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Creando...
                </>
              ) : (
                'Crear agenda'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
