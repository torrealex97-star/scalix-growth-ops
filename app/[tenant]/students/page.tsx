'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import {
  GraduationCap,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  LayoutGrid,
  Settings2,
  SlidersHorizontal,
  Table2,
} from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/utils'
import { npsScoreOf } from '@/lib/forms/feedback'
import { detalleMuestra, razon, type Razon } from '@/lib/metrics/razon'
import { addMonthsUTC, parseFechaDia } from '@/lib/sales/plan-cuotas'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { getPeriodRange, inPeriod, type PeriodPreset } from '@/lib/filters/period'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { StripePendientesAviso } from '@/components/os/StripePendientesAviso'
import { AttachSignedContractButton } from '@/components/contracts/AttachSignedContractButton'
import { StudentsJourneyKanban, type EstudianteKanban } from '@/components/students/StudentsJourneyKanban'
import {
  JOURNEY_POR_DEFECTO,
  SIN_PASO,
  agruparPasosPorCategoria,
  indexarProgreso,
  pasosDeCategoria,
  type PasoJourney,
} from '@/lib/students/journey'
import { StudentsJourneyStepsDialog } from '@/components/students/StudentsJourneyStepsDialog'
import { DialogoContacto, type AlumnoParaEscribir } from '@/components/students/DialogoContacto'
import { esBaja, hoyDeAlumno, sinEmpezar, type Hoy } from '@/lib/students/hoy'
import type { ClavePlantilla } from '@/lib/students/seguimiento'
import type { AlumnoAtencion } from '@/lib/students/seguimiento-servidor'
import { ROLES_ELEVADOS } from '@/lib/auth/rol-efectivo'
import type { AppRole } from '@/lib/auth/permissions'

type EngagementScore = 'bajo' | 'medio' | 'alto'
type PromiseFulfilled = 'si' | 'no' | 'en_proceso'

const ENGAGEMENT: { value: EngagementScore; label: string; color: string }[] = [
  { value: 'bajo', label: 'Bajo', color: 'bg-red-500/20 text-red-400 border-red-500/30' },
  { value: 'medio', label: 'Medio', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
  { value: 'alto', label: 'Alto', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
]
const engagementMeta = (s: string | null) => ENGAGEMENT.find((x) => x.value === s) ?? null

const PROMISE: { value: PromiseFulfilled; label: string; color: string }[] = [
  { value: 'si', label: 'Sí', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
  { value: 'en_proceso', label: 'En proceso', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
  { value: 'no', label: 'No', color: 'bg-red-500/20 text-red-400 border-red-500/30' },
]
const promiseMeta = (s: string | null) => PROMISE.find((x) => x.value === s) ?? null

type StudentContact = {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  engagement_score: EngagementScore | null
  ttfv_date: string | null
  nps: number | null
  promise_fulfilled: PromiseFulfilled | null
}

type StudentRow = {
  id: string
  sale_date: string
  /** Lo que se cobró por la matrícula. Solo se pide a la base para admin/dirección; el resto no lo recibe. */
  gross_amount?: number
  onboarding_date: string | null
  onboarding_scheduled_at: string | null
  onboarding_session_at: string | null
  first_coaching_date: string | null
  graduation_date: string | null
  status: string
  contacts: StudentContact | null
  products: { name: string; duration_months: number | null } | null
  payment_plans: { method: string | null; name: string | null } | null
  // Tracking del contrato de alumno (fusionado tras cargar): accesos + click en landing.
  accesos_enviados_at: string | null
  accesos_abiertos_at: string | null
  signed_pdf_url: string | null
  contract_id: string | null
  course_access_granted_at: string | null
  course_access_revoked_at: string | null
}

type RenewalStatus = 'ok' | 'proxima' | 'vencido' | 'sin_dato'

type ProgramProgress = {
  startDate: Date | null
  currentMonth: number | null
  totalMonths: number | null
  endDate: Date | null
  renewalStatus: RenewalStatus
  daysToEnd: number | null
}

function computeProgress(row: StudentRow): ProgramProgress {
  const startStr = row.onboarding_date || row.sale_date
  const totalMonths = row.products?.duration_months ?? null

  if (!startStr) {
    return {
      startDate: null,
      currentMonth: null,
      totalMonths,
      endDate: null,
      renewalStatus: 'sin_dato',
      daysToEnd: null,
    }
  }

  const startDate = parseFechaDia(startStr)
  if (isNaN(startDate.getTime())) {
    return {
      startDate: null,
      currentMonth: null,
      totalMonths,
      endDate: null,
      renewalStatus: 'sin_dato',
      daysToEnd: null,
    }
  }

  const now = new Date()
  const monthsElapsed =
    (now.getFullYear() - startDate.getFullYear()) * 12 +
    (now.getMonth() - startDate.getMonth()) +
    (now.getDate() >= startDate.getDate() ? 0 : -1)
  const currentMonth = Math.max(1, monthsElapsed + 1)

  if (!totalMonths) {
    return { startDate, currentMonth, totalMonths: null, endDate: null, renewalStatus: 'sin_dato', daysToEnd: null }
  }

  // Fin del programa: el día del mes se recorta al último día del mes destino
  // (30 ene + 12 meses = 28/29 feb, nunca 2 mar) y daysToEnd cuenta DÍAS DE
  // CALENDARIO (ambas fechas ancladas a medianoche UTC), sin sesgo horario.
  const endDate = parseFechaDia(addMonthsUTC(startDate, totalMonths))

  const msPerDay = 1000 * 60 * 60 * 24
  const hoyUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const daysToEnd = Math.round((endDate.getTime() - hoyUTC) / msPerDay)

  let renewalStatus: RenewalStatus = 'ok'
  if (daysToEnd <= 0) renewalStatus = 'vencido'
  else if (daysToEnd <= 30) renewalStatus = 'proxima'

  return { startDate, currentMonth, totalMonths, endDate, renewalStatus, daysToEnd }
}

type JourneyStage = 'graduado' | 'coaching' | 'onboarded' | 'agendado' | 'pendiente'

const JOURNEY_META: Record<JourneyStage, { label: string; color: string }> = {
  graduado: { label: 'Graduado', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
  coaching: { label: 'En Coaching', color: 'bg-blue-500/20 text-blue-400 border-blue-500/30' },
  onboarded: { label: 'Onboarded', color: 'bg-brand-500/20 text-brand-400 border-brand-500/30' },
  agendado: { label: 'Onboarding agendado', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
  pendiente: { label: 'Pendiente Onboarding', color: 'bg-zinc-500/20 text-foreground border-border/30' },
}

function journeyStage(row: StudentRow): JourneyStage {
  if (row.graduation_date) return 'graduado'
  if (row.first_coaching_date) return 'coaching'
  if (row.onboarding_date) return 'onboarded'
  if (row.onboarding_scheduled_at) return 'agendado'
  return 'pendiente'
}

// Onboarding/graduación reales: además de las fechas de la venta, el paso del journey cuenta
// (una alumna en Roleplay o Formación ya pasó el onboarding; Formación Finalizada es graduada).
function estadoAlumno(
  r: StudentRow,
  pasoPorId: Map<string, PasoJourney>,
  progreso: Record<string, string>
): { onboarded: boolean; graduado: boolean } {
  const paso = pasoPorId.get(progreso[r.id] ?? '')
  const graduado = !!r.graduation_date || !!paso?.is_terminal
  const categoriasPostOnboarding = ['Roleplay', 'Captación', 'Casos de éxito', 'Formación']
  const onboarded =
    !!r.onboarding_date ||
    !!r.first_coaching_date ||
    graduado ||
    (!!paso && categoriasPostOnboarding.includes(paso.category))
  return { onboarded, graduado }
}

function estaAgendado(r: StudentRow): boolean {
  return !!r.onboarding_scheduled_at || !!r.onboarding_date
}

// Vistas rápidas del funnel de onboarding (filtros del pipeline).
type OnbView = 'all' | 'sin_click' | 'click' | 'agendado' | 'onboarded'

function matchesOnbView(
  row: StudentRow,
  view: OnbView,
  pasoPorId: Map<string, PasoJourney>,
  progreso: Record<string, string>
): boolean {
  switch (view) {
    case 'all':
      return true
    // Accesos enviados pero SIN abrir la landing y sin agendar → hay que perseguirlos.
    case 'sin_click':
      return (
        !!row.accesos_enviados_at &&
        !row.accesos_abiertos_at &&
        !estaAgendado(row) &&
        !estadoAlumno(row, pasoPorId, progreso).onboarded
      )
    case 'click':
      return !!row.accesos_abiertos_at
    case 'agendado':
      return estaAgendado(row)
    case 'onboarded':
      return estadoAlumno(row, pasoPorId, progreso).onboarded
  }
}

const cls =
  'text-xs rounded-md border border-border bg-muted text-foreground px-2 py-1 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500'

const FUNNEL_TONE: Record<string, string> = {
  muted: 'text-foreground',
  sky: 'text-sky-400',
  amber: 'text-amber-400',
  brand: 'text-brand-400',
}

function FunnelStat({ label, value, sub, tone }: { label: string; value: number; sub: string; tone: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-bold mt-1 ${FUNNEL_TONE[tone] ?? 'text-foreground'}`}>{value}</p>
      <p className="text-2xs text-muted-foreground mt-0.5">{sub}</p>
    </div>
  )
}

// Punto de estado compacto para la columna Onboarding de la tabla.
function TrackDot({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      title={label}
      className={`inline-flex items-center gap-1 text-3xs px-1.5 py-0.5 rounded border ${
        on ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : 'bg-muted text-muted-foreground border-border'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
      {label}
    </span>
  )
}

/** Subtítulo de una razón del embudo: «66 % de enviados · 2 de 3», o «sin muestra» si no hay base (F22). */
function subRazon(r: Razon, base: string): string {
  return r.valor === null ? `sin ${base}` : `${formatPercent(r.valor, 0)} de ${base} · ${detalleMuestra(r)}`
}

const TONO_HOY: Record<Hoy['tono'], string> = {
  rojo: 'bg-red-500/10 text-red-400',
  ambar: 'bg-amber-500/10 text-amber-400',
  azul: 'bg-brand-500/10 text-brand-400',
  verde: 'bg-emerald-500/10 text-emerald-400',
  neutro: 'bg-muted text-muted-foreground',
}
const ETIQUETA_ACCION: Record<Hoy['accion'], string> = {
  escribir: 'Escribir',
  renovar: 'Proponer renovar',
  testimonio: 'Pedir testimonio',
  ficha: 'Ver ficha',
}
const BOTON_FILA =
  'inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9'

type VistaHoy = 'pendientes' | 'todos' | 'al_dia' | 'terminados'

const enVista = (h: Hoy | undefined, vista: VistaHoy) =>
  vista === 'todos' ||
  (!!h &&
    (vista === 'pendientes'
      ? h.pendiente
      : vista === 'terminados'
        ? h.grupo === 'terminado'
        : h.grupo === 'activo' && !h.pendiente))

function haceDias(iso: string): string {
  const n = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000))
  return n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : `Hace ${n} días`
}

/** Seguimiento por venta. `null` si no se pudo leer: la lista sigue sirviendo con lo que dicen las ventas. */
async function cargarSeguimiento(tenant: string): Promise<Map<string, AlumnoAtencion> | null> {
  try {
    const res = await fetch(`/api/${tenant}/evergreen/students/attention`, { cache: 'no-store' })
    if (!res.ok) return null
    const { alumnos, muestra_completa } = (await res.json()) as {
      alumnos: AlumnoAtencion[]
      muestra_completa: boolean
    }
    return muestra_completa ? new Map(alumnos.map((a) => [a.sale_id, a])) : null
  } catch {
    return null
  }
}

type PipelineJourney = { pasos: PasoJourney[]; progreso: Record<string, string> }

/**
 * Lee el pipeline (pasos de la subcuenta + paso de cada venta). Devuelve `null` si la fuente falla: la lista de alumnos
 * sigue sirviendo, y la pantalla puede decir «fuente ilegible» en vez de pintar un kanban vacío como si nadie tuviera paso.
 */
async function cargarJourney(tenant: string): Promise<PipelineJourney | null> {
  try {
    const res = await fetch(`/api/${tenant}/evergreen/students/journey`)
    if (!res.ok) return null
    const body = (await res.json()) as {
      steps?: PasoJourney[]
      progress?: { sale_id: string; step_id: string | null }[]
    }
    return { pasos: body.steps ?? [], progreso: indexarProgreso(body.progress ?? []) }
  } catch {
    return null
  }
}

/** Copia del progreso con la venta movida a otro paso (`stepId: null` la deja sin paso). */
function conPaso(progreso: Record<string, string>, saleId: string, stepId: string | null): Record<string, string> {
  const copia = { ...progreso }
  if (stepId) copia[saleId] = stepId
  else delete copia[saleId]
  return copia
}

export default function StudentsPage() {
  const tenantId = useTenantId()
  const tenant = useTenant()
  const sesion = useSesion()
  // El importe de la matrícula es dinero: solo lo ve quien administra la subcuenta (admin y dirección).
  // Quien trabaja el pipeline de alumnos (account manager / CSM, manager) no lo necesita, así que la
  // columna ni siquiera se pide a la base: no viaja al navegador. Se declara antes del primer
  // `useEffect` porque decide las columnas de esa consulta.
  const verImportes = !!sesion?.isSuperAdmin || ROLES_ELEVADOS.includes(sesion?.rol as AppRole)
  const columnasTabla = 5
  const [rows, setRows] = useState<StudentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null)
  const [filter, setFilter] = useState<EngagementScore | 'all'>('all')
  const [onbView, setOnbView] = useState<OnbView>('all')
  const [q, setQ] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  // El pipeline abre en «Todo el periodo» a propósito: el journey de un alumn@ no empieza el día 1 de cada mes, y con
  // el default global ('month') una subcuenta cuyas ventas son de meses anteriores abría el kanban con todo a cero.
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  // Journey: pipeline de pasos (onboarding, roleplays, formación finalizada…) y en qué paso va cada venta.
  const [view, setView] = useState<'listado' | 'kanban'>('listado')
  const [pasos, setPasos] = useState<PasoJourney[]>([])
  const [progreso, setProgreso] = useState<Record<string, string>>({})
  const [journeyError, setJourneyError] = useState(false)
  const [journeyFilter, setJourneyFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [stepFilter, setStepFilter] = useState<string>('all')
  const [savingStepId, setSavingStepId] = useState<string | null>(null)
  const [stepsOpen, setStepsOpen] = useState(false)
  // Seguimiento de cada alumno por venta (`undefined` cargando, `null` ilegible).
  const [seguimiento, setSeguimiento] = useState<Map<string, AlumnoAtencion> | null | undefined>(undefined)
  // Sin elegir nada se abre en quien necesita algo; si no hay nadie, en todos.
  const [vistaElegida, setVistaElegida] = useState<VistaHoy | null>(null)
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false)
  const [aEscribir, setAEscribir] = useState<{ alumno: AlumnoParaEscribir; plantilla: ClavePlantilla } | null>(null)
  const [creandoFichas, setCreandoFichas] = useState(false)

  useEffect(() => {
    let vigente = true
    void cargarSeguimiento(tenant).then((s) => vigente && setSeguimiento(s))
    return () => {
      vigente = false
    }
  }, [tenant, reloadKey])

  const range = useMemo(() => getPeriodRange(periodPreset, customFrom, customTo), [periodPreset, customFrom, customTo])

  useEffect(() => {
    let mounted = true
    async function load() {
      const supabase = createClient()
      // Columnas de la venta que se piden. `gross_amount` solo entra si esta persona puede ver dinero:
      // así el importe no llega al navegador de un account manager. Va como `'*'` porque el parser de
      // tipos de Supabase explota (TS2590) con una lista de columnas armada en runtime; la fila real
      // se tipa a mano con `StudentRow`.
      const columnasVenta =
        `id, sale_date, ${verImportes ? 'gross_amount, ' : ''}onboarding_date, onboarding_scheduled_at, onboarding_session_at, first_coaching_date, graduation_date, status, course_access_granted_at, course_access_revoked_at, contacts(id, full_name, email, phone, engagement_score, ttfv_date, nps, promise_fulfilled), products(name, duration_months), payment_plans(method, name)` as '*'
      // Ventas, tracking de contratos y pipeline del journey, en paralelo.
      const [salesRes, contractsRes, journey] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('sales')
            .select(columnasVenta)
            .eq('tenant_id', tenantId)
            .order('sale_date', { ascending: false })
            .order('id')
        ),
        supabase
          .from('contracts')
          .select('id, sale_id, contact_id, accesos_enviados_at, accesos_abiertos_at, signed_at, signed_pdf_url')
          .eq('tenant_id', tenantId)
          .eq('kind', 'venta')
          .neq('contract_party', 'tomador')
          .eq('is_reservation', false),
        cargarJourney(tenant),
      ])
      if (!mounted) return
      setJourneyError(journey === null)
      if (journey) {
        setPasos(journey.pasos)
        setProgreso(journey.progreso)
      }
      if (salesRes.error || contractsRes.error) {
        const err = salesRes.error ?? contractsRes.error
        toast.error('No se pudieron cargar los clientes', { description: err?.message })
        setLoadError(true)
        setLoading(false)
        return
      }
      // Índice del tracking del contrato de alumno por sale_id (y por contact_id como fallback).
      type CTrack = {
        id: string
        sale_id: string | null
        contact_id: string | null
        accesos_enviados_at: string | null
        accesos_abiertos_at: string | null
        signed_at: string | null
        signed_pdf_url: string | null
      }
      const bySale = new Map<string, CTrack>()
      const byContact = new Map<string, CTrack>()
      for (const c of (contractsRes.data as CTrack[]) || []) {
        if (c.sale_id && !bySale.has(c.sale_id)) bySale.set(c.sale_id, c)
        if (c.contact_id && !byContact.has(c.contact_id)) byContact.set(c.contact_id, c)
      }
      // Excluye las reservas (payment_plans.method === 'reserva'): no son alumnos todavía. Y las ventas canceladas:
      // una matrícula anulada no es un alumno y casi siempre es el alta duplicada de la misma compra (la cancelada
      // convivía con la buena y la misma persona salía en dos tarjetas). Mismo criterio que Ventas → Pagos.
      const allRows = (salesRes.data as unknown as StudentRow[]) || []
      const merged = allRows
        .filter((r) => r.payment_plans?.method !== 'reserva' && r.status !== 'cancelled')
        .map((r) => {
          const t = bySale.get(r.id) || (r.contacts?.id ? byContact.get(r.contacts.id) : undefined)
          return {
            ...r,
            accesos_enviados_at: t?.accesos_enviados_at ?? null,
            accesos_abiertos_at: t?.accesos_abiertos_at ?? null,
            signed_pdf_url: t?.signed_pdf_url ?? null,
            contract_id: t?.id ?? null,
          }
        })
      setRows(merged)
      setLoadError(false)
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
    // Idem: espera al tenantId del contexto antes de la primera lectura. `verImportes` va en las
    // dependencias porque decide las columnas que se piden: al cambiar, se recarga la lista.
  }, [tenantId, tenant, reloadKey, verImportes])

  const updateContact = async (
    contactId: string,
    patch: Partial<Pick<StudentContact, 'engagement_score' | 'nps' | 'promise_fulfilled' | 'ttfv_date'>>
  ) => {
    const prevContact = rows.find((r) => r.contacts?.id === contactId)?.contacts
    setRows((prev) =>
      prev.map((r) => (r.contacts?.id === contactId ? { ...r, contacts: { ...r.contacts!, ...patch } } : r))
    )
    // Ruta propia de alumnos: la del CRM no admite estos campos ni a customer success.
    const res = await fetch(`/api/${tenant}/evergreen/students/valoracion/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => ({}))
      setRows((prev) =>
        prev.map((r) =>
          r.contacts?.id === contactId
            ? {
                ...r,
                contacts: {
                  ...r.contacts,
                  engagement_score: prevContact?.engagement_score ?? null,
                  nps: prevContact?.nps ?? null,
                  promise_fulfilled: prevContact?.promise_fulfilled ?? null,
                  ttfv_date: prevContact?.ttfv_date ?? null,
                },
              }
            : r
        )
      )
      toast.error('No se pudo actualizar el contacto', { description: d?.error })
    }
  }

  const [accessSavingId, setAccessSavingId] = useState<string | null>(null)
  const setCourseAccess = async (saleId: string, action: 'grant' | 'revoke') => {
    setAccessSavingId(saleId)
    const prevRow = rows.find((r) => r.id === saleId)
    const now = new Date().toISOString()
    setRows((prev) =>
      prev.map((r) =>
        r.id === saleId
          ? {
              ...r,
              course_access_granted_at: action === 'grant' ? now : r.course_access_granted_at,
              course_access_revoked_at: action === 'revoke' ? now : null,
            }
          : r
      )
    )
    const res = await fetch(`/api/${tenant}/evergreen/students/course-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saleId, action }),
    })
    const d = await res.json().catch(() => ({}))
    setAccessSavingId(null)
    if (!res.ok) {
      // La fila se pintó de forma optimista: si el servidor no aplicó nada, se revierte para no
      // mostrar un acceso concedido que no existe en `sales` (mismo criterio que el resto de W4).
      setRows((prev) =>
        prev.map((r) =>
          r.id === saleId
            ? {
                ...r,
                course_access_granted_at: prevRow?.course_access_granted_at ?? null,
                course_access_revoked_at: prevRow?.course_access_revoked_at ?? null,
              }
            : r
        )
      )
      toast.error(action === 'grant' ? 'No se pudo conceder el acceso' : 'No se pudo revocar el acceso', {
        description: d?.error,
      })
      return
    }
    if (d.webhookConfigured === false) {
      toast.warning('Registrado, pero sin automatización conectada', {
        description:
          'Falta configurar el webhook de altas/bajas en Configuración › Integraciones para que tu plataforma ejecute el acceso real.',
      })
    } else if (d.webhookResult && !d.webhookResult.ok) {
      toast.warning('Registrado, pero la automatización de accesos no respondió OK', {
        description: d.webhookResult.error,
      })
    } else {
      toast.success(action === 'grant' ? 'Acceso concedido' : 'Acceso revocado')
    }
  }

  const updateSale = async (
    saleId: string,
    patch: Partial<Pick<StudentRow, 'onboarding_date' | 'first_coaching_date' | 'graduation_date'>>
  ) => {
    const prevRow = rows.find((r) => r.id === saleId)
    setRows((prev) => prev.map((r) => (r.id === saleId ? { ...r, ...patch } : r)))
    // Vía API con service-role: sales solo tiene políticas RLS de SELECT e INSERT — NINGÚN rol
    // puede hacer UPDATE directo desde el cliente (0 filas, sin error). Esto hacía que marcar el
    // onboarding/coaching/graduación pareciera guardarse pero nunca persistiera de verdad.
    const res = await fetch(`/api/${tenant}/evergreen/sales/${saleId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => ({}))
      setRows((prev) =>
        prev.map((r) =>
          r.id === saleId
            ? {
                ...r,
                onboarding_date: prevRow?.onboarding_date ?? null,
                first_coaching_date: prevRow?.first_coaching_date ?? null,
                graduation_date: prevRow?.graduation_date ?? null,
              }
            : r
        )
      )
      toast.error('No se pudo actualizar la matrícula', { description: d?.error })
    }
  }

  // Mueve a un alumno de paso del journey. Optimista: la tarjeta cambia ya y se revierte si el servidor falla.
  const moveJourneyStep = async (saleId: string, stepId: string | null) => {
    const previo = progreso[saleId] ?? null
    setSavingStepId(saleId)
    setProgreso((prev) => conPaso(prev, saleId, stepId))
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/journey`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saleId, stepId }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d?.error || 'No se pudo mover al cliente')
    } catch (err) {
      setProgreso((prev) => conPaso(prev, saleId, previo))
      toast.error('No se pudo mover al cliente de paso', {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setSavingStepId(null)
    }
  }

  const periodRows = useMemo(() => rows.filter((r) => inPeriod(r.sale_date, range)), [rows, range])

  // Pasos del journey visibles según los filtros de jornada y categoría.
  const journeys = useMemo(() => [...new Set(pasos.map((p) => p.journey))], [pasos])
  const pasosDelJourney = useMemo(
    () => (journeyFilter === 'all' ? pasos : pasos.filter((p) => p.journey === journeyFilter)),
    [pasos, journeyFilter]
  )
  const pasosVisibles = useMemo(
    () => pasosDeCategoria(pasosDelJourney, categoryFilter),
    [pasosDelJourney, categoryFilter]
  )
  // Agrupados por categoría: así se pintan el filtro, el selector de la tabla y el de la tarjeta del kanban.
  const gruposDelJourney = useMemo(() => agruparPasosPorCategoria(pasosDelJourney), [pasosDelJourney])
  const gruposVisibles = useMemo(() => agruparPasosPorCategoria(pasosVisibles), [pasosVisibles])
  const categorias = useMemo(() => gruposDelJourney.map((g) => g.category), [gruposDelJourney])
  const pasoPorId = useMemo(() => new Map(pasos.map((p) => [p.id, p])), [pasos])
  // El catálogo se edita por journey: con el filtro en «todos» se edita el primero, el que la pantalla pinta sin filtro.
  const journeyQueSeEdita = journeyFilter === 'all' ? (journeys[0] ?? JOURNEY_POR_DEFECTO) : journeyFilter
  // Cambiar el catálogo afecta a toda la subcuenta: mismo techo de rol que la ruta que lo guarda.
  const puedeEditarPasos = !!sesion?.isSuperAdmin || ['admin', 'director', 'manager'].includes(sesion?.rol ?? '')

  // Filtro del pipeline en un solo sitio: qué pasos dejan pasar y si «sin paso» entra. `sin_paso` no es un paso, son
  // las ventas que todavía no se han movido; con una jornada elegida siguen visibles (no son de otra jornada), pero con
  // una categoría elegida no, porque esa categoría no las incluye. `null` = sin filtro de journey.
  const filtroJourney = useMemo(() => {
    if (stepFilter === SIN_PASO) return { ids: new Set<string>(), conSinPaso: true }
    if (stepFilter !== 'all') return { ids: new Set([stepFilter]), conSinPaso: false }
    if (categoryFilter === 'all' && journeyFilter === 'all') return null
    return { ids: new Set(pasosVisibles.map((p) => p.id)), conSinPaso: categoryFilter === 'all' }
  }, [stepFilter, categoryFilter, journeyFilter, pasosVisibles])

  // Base de la pantalla: periodo, engagement, funnel de onboarding y búsqueda. Los contadores del selector de pasos se
  // calculan aquí y NO sobre `filtered`: contados después de aplicar el propio filtro de paso, elegir uno pondría a cero
  // todas las demás opciones del selector y dejaría de verse dónde hay gente.
  const baseFiltrada = useMemo(() => {
    let base = filter === 'all' ? periodRows : periodRows.filter((r) => r.contacts?.engagement_score === filter)
    if (onbView !== 'all') base = base.filter((r) => matchesOnbView(r, onbView, pasoPorId, progreso))
    const nq = normalizeText(q.trim())
    if (!nq) return base
    return base.filter(
      (r) =>
        normalizeText(r.contacts?.full_name || '').includes(nq) ||
        normalizeText(r.contacts?.email || '').includes(nq) ||
        normalizeText(r.products?.name || '').includes(nq)
    )
  }, [periodRows, filter, onbView, q, pasoPorId, progreso])

  const filtered = useMemo(() => {
    if (!filtroJourney) return baseFiltrada
    const { ids, conSinPaso } = filtroJourney
    return baseFiltrada.filter((r) => {
      const stepId = progreso[r.id]
      return stepId ? ids.has(stepId) : conSinPaso
    })
  }, [baseFiltrada, filtroJourney, progreso])

  // Funnel de onboarding: accesos enviados → click en landing → agendado → onboarded.
  const funnel = useMemo(() => {
    const enviados = periodRows.filter((r) => r.accesos_enviados_at).length
    const clicks = periodRows.filter((r) => r.accesos_abiertos_at).length
    const agendados = periodRows.filter(estaAgendado).length
    const onboarded = periodRows.filter((r) => estadoAlumno(r, pasoPorId, progreso).onboarded).length
    const sinClick = periodRows.filter((r) => matchesOnbView(r, 'sin_click', pasoPorId, progreso)).length
    return {
      enviados,
      clicks,
      agendados,
      onboarded,
      sinClick,
      // Sin accesos enviados no hay % que calcular: «0 %» se leía como que nadie hizo click (F22).
      clickPct: razon(clicks, enviados),
      agendadoPct: razon(agendados, enviados),
      // Onboarded puede venir de fecha o del journey: se mide sobre el total del periodo para no pasar del 100 %.
      onboardedPct: razon(onboarded, periodRows.length),
    }
  }, [periodRows, pasoPorId, progreso])

  const progressById = useMemo(() => {
    const map = new Map<string, ProgramProgress>()
    periodRows.forEach((r) => map.set(r.id, computeProgress(r)))
    return map
  }, [periodRows])

  const kpis = useMemo(() => {
    const total = periodRows.length
    const onboarded = periodRows.filter((r) => estadoAlumno(r, pasoPorId, progreso).onboarded).length
    const graduados = periodRows.filter((r) => estadoAlumno(r, pasoPorId, progreso).graduado).length
    const enCoaching = periodRows.filter(
      (r) => !!r.first_coaching_date && !estadoAlumno(r, pasoPorId, progreso).graduado
    ).length
    // Devoluciones = ventas devueltas/contracargo del periodo sobre las ventas reales (sin reservas ni canceladas).
    const devueltas = periodRows.filter((r) => r.status === 'refunded' || r.status === 'chargeback').length
    const engagementCounts: Record<EngagementScore, number> = { bajo: 0, medio: 0, alto: 0 }
    periodRows.forEach((r) => {
      const e = r.contacts?.engagement_score
      if (e) engagementCounts[e]++
    })
    return {
      total,
      onboardedPct: razon(onboarded, total),
      graduadosPct: razon(graduados, total),
      enCoachingPct: razon(enCoaching, total),
      devolucionesPct: razon(devueltas, total),
      engagementCounts,
    }
  }, [periodRows, pasoPorId, progreso])

  // Tarjetas del kanban: solo lo que la columna necesita (nombre, contacto, importe y paso), sin la fila entera.
  const tarjetas: EstudianteKanban[] = useMemo(
    () =>
      filtered.map((r) => ({
        id: r.id,
        nombre: r.contacts?.full_name || 'Sin nombre',
        email: r.contacts?.email ?? null,
        programa: r.products?.name ?? null,
        importe: verImportes ? Number(r.gross_amount) || 0 : null,
        stepId: progreso[r.id] ?? null,
        engagement: r.contacts?.engagement_score ?? null,
        contactId: r.contacts?.id ?? null,
      })),
    [filtered, progreso, verImportes]
  )

  // Cuántos alumnos caen en cada paso con los filtros de la pantalla (periodo, engagement, funnel, búsqueda). Se cuenta
  // sobre `baseFiltrada` para que el selector de pasos diga dónde hay gente aunque ya haya un paso elegido.
  const porPasoCount = useMemo(() => {
    const cuenta: Record<string, number> = { [SIN_PASO]: 0 }
    for (const r of baseFiltrada) {
      const clave = progreso[r.id] ?? SIN_PASO
      cuenta[clave] = (cuenta[clave] ?? 0) + 1
    }
    return cuenta
  }, [baseFiltrada, progreso])

  const sinPasoCount = porPasoCount[SIN_PASO] ?? 0

  const lectura = journeyError || seguimiento === null ? 'ilegible' : seguimiento === undefined ? 'leyendo' : 'leido'

  // Un motivo y una acción por alumno. Se calcula sobre el periodo entero para que las cifras no cambien al buscar.
  const hoyPorVenta = useMemo(() => {
    const ahora = new Date()
    const mapa = new Map<string, Hoy>()
    for (const r of periodRows) {
      const { onboarded, graduado } = estadoAlumno(r, pasoPorId, progreso)
      const s = seguimiento?.get(r.id)
      mapa.set(
        r.id,
        hoyDeAlumno({
          seguimiento: lectura,
          estadoVenta: r.status,
          fechaVenta: r.sale_date,
          onboarded,
          terminado: graduado,
          sesionOnboarding: r.onboarding_session_at,
          diasParaAcabar: progressById.get(r.id)?.daysToEnd ?? null,
          promesa: r.contacts?.promise_fulfilled ?? null,
          motivos: s?.evaluacion.motivos ?? [],
          contactos: s?.ultimos_contactos ?? [],
          ahora,
        })
      )
    }
    return mapa
  }, [periodRows, pasoPorId, progreso, seguimiento, lectura, progressById])

  // Mismo NPS que KPIs de alumnos (promotores − detractores), no una media de notas.
  const nps = useMemo(() => {
    const notas = periodRows.map((r) => r.contacts?.nps).filter((n): n is number => typeof n === 'number')
    return { valor: npsScoreOf(notas), respuestas: notas.length }
  }, [periodRows])

  const cifras = useMemo(() => {
    const ahora = new Date()
    let activos = 0
    let sinOnboarding = 0
    let renovar = 0
    for (const r of periodRows) {
      if (hoyPorVenta.get(r.id)?.grupo !== 'activo') continue
      activos++
      const { onboarded, graduado } = estadoAlumno(r, pasoPorId, progreso)
      const venta = { estadoVenta: r.status, fechaVenta: r.sale_date, onboarded, terminado: graduado, ahora }
      if (sinEmpezar(venta)) sinOnboarding++
      const quedan = progressById.get(r.id)?.daysToEnd
      if (quedan != null && quedan <= 30) renovar++
    }
    return { activos, sinOnboarding, renovar }
  }, [periodRows, hoyPorVenta, pasoPorId, progreso, progressById])

  const contarVista = (v: VistaHoy) => filtered.filter((r) => enVista(hoyPorVenta.get(r.id), v)).length
  const vista: VistaHoy = vistaElegida ?? (contarVista('pendientes') > 0 ? 'pendientes' : 'todos')
  const visibles = filtered.filter((r) => enVista(hoyPorVenta.get(r.id), vista))
  // Solo se cuenta con el seguimiento leído: sin él no se sabe a quién le falta la ficha.
  const sinFicha = seguimiento ? rows.filter((r) => !esBaja(r.status) && !seguimiento.has(r.id)).length : 0
  const filtrosActivos = [
    periodPreset !== 'all',
    filter !== 'all',
    onbView !== 'all',
    journeyFilter !== 'all',
    categoryFilter !== 'all',
    stepFilter !== 'all',
  ].filter(Boolean).length

  const crearFichas = async () => {
    setCreandoFichas(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/formations/auto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ todas: true }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d?.error || 'Inténtalo de nuevo')
      toast.success(d.creadas === 1 ? '1 ficha creada' : `${d.creadas} fichas creadas`)
      setSeguimiento(await cargarSeguimiento(tenant))
    } catch (e) {
      toast.error('No se pudieron crear las fichas', { description: (e as Error).message })
    } finally {
      setCreandoFichas(false)
    }
  }

  const escribirA = (r: StudentRow, plantilla: ClavePlantilla | null) => {
    const s = seguimiento?.get(r.id)
    setAEscribir({
      alumno: {
        formationId: s?.formation_id ?? null,
        saleId: r.id,
        nombre: r.contacts?.full_name || 'Cliente sin nombre',
        email: r.contacts?.email ?? null,
        telefono: r.contacts?.phone ?? null,
        programa: s?.programa ?? r.products?.name ?? '',
      },
      plantilla: plantilla ?? s?.sugerencia?.plantilla ?? 'primer_contacto',
    })
  }

  if (loadError) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-brand-400" /> Clientes
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Quién necesita algo hoy y qué hacer con cada uno</p>
        </div>
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-400"
        >
          <span>No se pudieron cargar los clientes. No se muestran KPIs a cero como si no hubiera datos.</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded border border-amber-500/40 px-2 py-1 text-xs hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-brand-400" /> Clientes
          </h1>
          <p className="text-muted-foreground text-sm mt-1">Quién necesita algo hoy y qué hacer con cada uno</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 shrink-0">
            <button
              type="button"
              onClick={() => setView('listado')}
              aria-pressed={view === 'listado'}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === 'listado' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Table2 className="w-3.5 h-3.5" /> Listado
            </button>
            <button
              type="button"
              onClick={() => setView('kanban')}
              aria-pressed={view === 'kanban'}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === 'kanban' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Kanban
            </button>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-border gap-px sm:grid-cols-3 lg:grid-cols-5">
        {(
          [
            ['Clientes activos', journeyError ? null : cifras.activos, 'text-foreground', null],
            [
              'Hay que escribirles',
              lectura === 'leido' ? [...hoyPorVenta.values()].filter((h) => h.pendiente).length : null,
              'text-red-400',
              null,
            ],
            ['Sin onboarding a las 48 h', lectura === 'leido' ? cifras.sinOnboarding : null, 'text-amber-400', null],
            ['Próximos a renovar', journeyError ? null : cifras.renovar, 'text-foreground', null],
            [
              'Satisfacción (NPS)',
              nps.valor,
              'text-foreground',
              nps.respuestas === 0
                ? 'sin respuestas'
                : `${nps.respuestas} ${nps.respuestas === 1 ? 'respuesta' : 'respuestas'}`,
            ],
          ] as [string, number | null, string, string | null][]
        ).map(([etiqueta, valor, color, detalle]) => (
          <div key={etiqueta} className="bg-card p-4 last:col-span-2 lg:last:col-span-1">
            <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
            <dd className={`mt-1 text-2xl font-semibold tabular-nums ${loading || !valor ? 'text-foreground' : color}`}>
              {loading || valor === null ? '—' : formatNumber(valor)}
            </dd>
            {detalle && !loading && <dd className="mt-1 text-2xs text-muted-foreground">{detalle}</dd>}
          </div>
        ))}
      </dl>

      {sinFicha > 0 && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">
              {sinFicha === 1 ? '1 cliente sin ficha.' : `${formatNumber(sinFicha)} clientes sin ficha.`}
            </span>{' '}
            Sin ella no salen en Atención, Calidad ni KPIs. Crearla no les envía nada.
          </p>
          <button type="button" onClick={() => void crearFichas()} disabled={creandoFichas} className={BOTON_FILA}>
            {creandoFichas ? 'Creando…' : sinFicha === 1 ? 'Crear su ficha' : 'Crear sus fichas'}
          </button>
        </div>
      )}
      {lectura === 'ilegible' && !loading && (
        <p role="status" className="text-xs text-amber-400">
          No se pudo leer el seguimiento de los alumnos: no se puede decir a quién hay que escribir. Recarga la página;
          si sigue igual, tu rol no tiene acceso a ese dato.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {view === 'listado' &&
          (
            [
              ['pendientes', 'Hay que escribirles'],
              ['todos', 'Todos'],
              ['al_dia', 'Al día'],
              ['terminados', 'Terminados'],
            ] as [VistaHoy, string][]
          ).map(([v, etiqueta]) => (
            <button
              key={v}
              type="button"
              onClick={() => setVistaElegida(v)}
              aria-pressed={vista === v}
              className={`min-h-11 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-8 ${vista === v ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground'}`}
            >
              {etiqueta} {loading || (lectura !== 'leido' && v !== 'todos') ? '' : formatNumber(contarVista(v))}
            </button>
          ))}
        <div className="flex w-full items-center gap-2 lg:ml-auto lg:w-auto">
          <SearchBox
            value={q}
            onChange={setQ}
            placeholder="Buscar cliente, email o programa"
            className="min-w-0 flex-1 lg:w-72"
          />
          <button
            type="button"
            onClick={() => setFiltrosAbiertos((v) => !v)}
            aria-expanded={filtrosAbiertos}
            aria-controls="alumnos-filtros"
            className={`${BOTON_FILA} gap-1.5`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Filtros{filtrosActivos > 0 ? ` · ${filtrosActivos}` : ''}
            <ChevronDown className={`h-3.5 w-3.5 ${filtrosAbiertos ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {filtrosAbiertos && (
        <div id="alumnos-filtros" className="space-y-4">
          <PeriodFilterBar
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
              setFilter('all')
              setOnbView('all')
              setJourneyFilter('all')
              setCategoryFilter('all')
              setStepFilter('all')
              setQ('')
            }}
            hasActiveFilters={
              periodPreset !== 'all' ||
              filter !== 'all' ||
              onbView !== 'all' ||
              journeyFilter !== 'all' ||
              categoryFilter !== 'all' ||
              stepFilter !== 'all' ||
              q.trim() !== ''
            }
          />

          {/* Pipeline del journey: jornada, categoría y paso. El kanban pinta una columna por paso visible. */}
          <div className="dashboard-card p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[180px]">
                <label htmlFor="journey-filtro" className="block text-2xs text-muted-foreground mb-1">
                  Journey
                </label>
                <select
                  id="journey-filtro"
                  value={journeyFilter}
                  onChange={(e) => {
                    setJourneyFilter(e.target.value)
                    setCategoryFilter('all')
                    setStepFilter('all')
                  }}
                  className={`${cls} w-full`}
                  disabled={journeyError || journeys.length === 0}
                >
                  <option value="all">Todos los journeys</option>
                  {journeys.map((j) => (
                    <option key={j} value={j}>
                      {j}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-[200px]">
                <label htmlFor="journey-paso" className="block text-2xs text-muted-foreground mb-1">
                  Paso
                </label>
                <select
                  id="journey-paso"
                  value={stepFilter}
                  onChange={(e) => setStepFilter(e.target.value)}
                  className={`${cls} w-full`}
                  disabled={journeyError || pasosVisibles.length === 0}
                >
                  <option value="all">Todos los pasos</option>
                  <option value={SIN_PASO}>Sin paso ({sinPasoCount})</option>
                  {gruposVisibles.map((grupo) => (
                    <optgroup key={grupo.category} label={grupo.category}>
                      {grupo.pasos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({porPasoCount[p.id] ?? 0})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all')
                    setStepFilter('all')
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border ${categoryFilter === 'all' ? 'bg-brand-600 text-white border-brand-600' : 'bg-card text-muted-foreground border-border'}`}
                >
                  Todas las categorías
                </button>
                {categorias.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(categoryFilter === cat ? 'all' : cat)
                      setStepFilter('all')
                    }}
                    aria-pressed={categoryFilter === cat}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border ${categoryFilter === cat ? 'bg-brand-600 text-white border-brand-600' : 'bg-card text-muted-foreground border-border'}`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {puedeEditarPasos && (
                <button
                  type="button"
                  onClick={() => setStepsOpen(true)}
                  disabled={journeyError}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                >
                  <Settings2 className="h-3.5 w-3.5" /> Editar pasos
                </button>
              )}
            </div>
            {journeyError && (
              <p role="alert" className="mt-3 text-xs text-amber-400">
                No se pudo leer el journey (fuente ilegible). Los alumnos siguen visibles, pero el pipeline y el kanban
                no.
              </p>
            )}
          </div>

          {/* Filtros del funnel de onboarding */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { v: 'all', label: 'Todos', n: periodRows.length },
                { v: 'sin_click', label: 'Sin abrir accesos', n: funnel.sinClick },
                { v: 'click', label: 'Han hecho click', n: funnel.clicks },
                { v: 'agendado', label: 'Onboarding agendado', n: funnel.agendados },
                { v: 'onboarded', label: 'Onboarded', n: funnel.onboarded },
              ] as { v: OnbView; label: string; n: number }[]
            ).map((o) => (
              <button
                key={o.v}
                onClick={() => setOnbView(o.v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${onbView === o.v ? 'bg-brand-600 text-white border-brand-600' : 'bg-card text-muted-foreground border-border'}`}
              >
                {o.label} ({o.n})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${filter === 'all' ? 'bg-brand-600 text-white border-brand-600' : 'bg-card text-muted-foreground border-border'}`}
            >
              Todos ({periodRows.length})
            </button>
            {ENGAGEMENT.map((e) => (
              <button
                key={e.value}
                onClick={() => setFilter(e.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${filter === e.value ? 'bg-brand-600 text-white border-brand-600' : 'bg-card text-muted-foreground border-border'}`}
              >
                {e.label} ({kpis.engagementCounts[e.value]})
              </button>
            ))}
          </div>
        </div>
      )}

      <StudentsJourneyStepsDialog
        open={stepsOpen}
        onOpenChange={setStepsOpen}
        tenant={tenant}
        journey={journeyQueSeEdita}
        pasos={pasos}
        onSaved={setPasos}
      />

      {view === 'kanban' ? (
        <StudentsJourneyKanban
          estudiantes={tarjetas}
          pasos={pasosVisibles}
          pasosTodos={pasosDelJourney}
          onMove={(saleId, stepId) => void moveJourneyStep(saleId, stepId)}
          savingId={savingStepId}
        />
      ) : (
        <div className="rounded-lg border border-border overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground border-b border-border">
                <th className="text-left font-medium p-3">Cliente</th>
                <th className="hidden text-left font-medium p-3 md:table-cell">Paso</th>
                <th className="hidden text-left font-medium p-3 md:table-cell">Por qué ahora</th>
                <th className="hidden text-left font-medium p-3 md:table-cell">Último contacto</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={columnasTabla} className="p-8 text-center text-muted-foreground">
                    Cargando…
                  </td>
                </tr>
              ) : visibles.length === 0 ? (
                <tr>
                  <td colSpan={columnasTabla} className="p-8 text-center text-muted-foreground">
                    {rows.length === 0
                      ? 'Sin clientes.'
                      : vista === 'pendientes' && filtrosActivos === 0 && !q
                        ? 'Nadie necesita nada ahora mismo.'
                        : 'Ningún cliente coincide.'}
                    {/* Una alumna aparece cuando tiene una venta registrada: si hay clientes de Stripe
                      sincronizados, el vacío se explica y se enlaza a donde se resuelve. */}
                    {rows.length === 0 && <StripePendientesAviso tenant={tenant} contexto="alumnas" />}
                  </td>
                </tr>
              ) : (
                visibles.map((r) => {
                  const stage = journeyStage(r)
                  const isOpen = expanded === r.id
                  const contact = r.contacts
                  const progress = progressById.get(r.id)
                  const hoy = hoyPorVenta.get(r.id)
                  const contactado = seguimiento?.get(r.id)?.ultimos_contactos[0]
                  const ultimoContacto = contactado
                    ? haceDias(contactado.contacted_at)
                    : seguimiento?.has(r.id)
                      ? 'Nunca'
                      : '—'
                  // En móvil la fila se queda en alumno, motivo y acción; el resto baja al detalle.
                  const motivo = hoy && (
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${TONO_HOY[hoy.tono]}`}>
                      {hoy.texto}
                    </span>
                  )
                  const selectorPaso = (
                    <select
                      aria-label={`Paso del journey de ${contact?.full_name ?? 'el cliente'}`}
                      value={progreso[r.id] ?? ''}
                      disabled={journeyError || savingStepId === r.id}
                      onChange={(e) => void moveJourneyStep(r.id, e.target.value || null)}
                      className={`${cls} max-w-[220px] min-h-11 sm:min-h-8 ${pasoPorId.get(progreso[r.id] ?? '')?.is_terminal ? 'border-emerald-500/40 text-emerald-400' : ''}`}
                    >
                      <option value="" className="bg-card">
                        Sin paso
                      </option>
                      {gruposDelJourney.map((grupo) => (
                        <optgroup key={grupo.category} label={grupo.category}>
                          {grupo.pasos.map((p) => (
                            <option key={p.id} value={p.id} className="bg-card text-foreground">
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  )
                  return (
                    <Fragment key={r.id}>
                      <tr className="border-b border-border/50 last:border-0 hover:bg-card/50">
                        <td className="p-3">
                          {/* La ficha (pagos, feedback, contacto) es la del CONTACTO de esta venta: el nombre lleva
                              directo a ella, abierta en la pestaña «Alumno». */}
                          {contact?.id ? (
                            <Link
                              href={`/${tenant}/crm/contactos/${contact.id}?tab=alumno`}
                              className="text-foreground hover:text-brand-300 hover:underline"
                            >
                              {contact.full_name}
                            </Link>
                          ) : (
                            <div className="text-foreground">—</div>
                          )}
                          <div className="text-xs text-muted-foreground">{r.products?.name ?? 'Sin programa'}</div>
                          <div className="mt-1.5 md:hidden">{motivo}</div>
                        </td>
                        <td className="hidden p-3 md:table-cell">{selectorPaso}</td>
                        <td className="hidden p-3 md:table-cell">{motivo}</td>
                        <td className="hidden p-3 text-xs text-muted-foreground md:table-cell">{ultimoContacto}</td>
                        <td className="p-3">
                          <div className="flex items-center justify-end gap-2">
                            {hoy && hoy.accion !== 'ficha' ? (
                              <button type="button" onClick={() => escribirA(r, hoy.plantilla)} className={BOTON_FILA}>
                                {ETIQUETA_ACCION[hoy.accion]}
                              </button>
                            ) : contact?.id ? (
                              <Link
                                href={`/${tenant}/crm/contactos/${contact.id}?tab=alumno`}
                                className={BOTON_FILA}
                                title="Abrir su ficha: contacto, journey, pagos y feedback"
                              >
                                Ver ficha
                              </Link>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setExpanded(isOpen ? null : r.id)}
                              aria-expanded={isOpen}
                              aria-label={`Detalle de ${contact?.full_name ?? 'el cliente'}`}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:h-9 sm:w-9"
                            >
                              {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-card/30 border-b border-border/50">
                          <td colSpan={columnasTabla} className="p-4">
                            <div className="mb-4 grid grid-cols-2 gap-4 border-b border-border/50 pb-4 md:grid-cols-4">
                              <div className="md:hidden">
                                <span className="text-xs text-muted-foreground block mb-1">Paso</span>
                                {selectorPaso}
                              </div>
                              <div className="md:hidden">
                                <span className="text-xs text-muted-foreground block mb-1">Último contacto</span>
                                <span className="text-sm text-foreground">{ultimoContacto}</span>
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">Situación</span>
                                <span
                                  className={`inline-block text-xs px-2 py-1 rounded-md border ${JOURNEY_META[stage].color}`}
                                >
                                  {JOURNEY_META[stage].label}
                                </span>
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">Accesos y onboarding</span>
                                <div className="flex flex-wrap gap-1">
                                  <TrackDot on={!!r.accesos_enviados_at} label="Enviado" />
                                  <TrackDot on={!!r.accesos_abiertos_at} label="Click" />
                                  <TrackDot on={!!r.onboarding_scheduled_at} label="Agenda" />
                                </div>
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">Programa</span>
                                {progress?.totalMonths && progress.currentMonth ? (
                                  <div className="min-w-[110px]">
                                    <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                                      <span>
                                        Mes {Math.min(progress.currentMonth, progress.totalMonths)} de{' '}
                                        {progress.totalMonths}
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-brand-500"
                                        style={{
                                          width: `${Math.min(100, Math.round((progress.currentMonth / progress.totalMonths) * 100))}%`,
                                        }}
                                      />
                                    </div>
                                    {(progress.renewalStatus === 'proxima' || progress.renewalStatus === 'vencido') && (
                                      <span
                                        className={`inline-block mt-1 text-3xs px-1.5 py-0.5 rounded border ${
                                          progress.renewalStatus === 'vencido'
                                            ? 'bg-red-500/20 text-red-400 border-red-500/30'
                                            : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                        }`}
                                      >
                                        {progress.renewalStatus === 'vencido' ? 'Vencido' : 'Renovación próxima'}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                                <p className="mt-1 text-2xs text-muted-foreground">
                                  {progress?.startDate ? formatDate(progress.startDate.toISOString()) : 'sin inicio'} →{' '}
                                  {progress?.endDate ? formatDate(progress.endDate.toISOString()) : 'sin fecha de fin'}
                                </p>
                              </div>
                              {verImportes && (
                                <div>
                                  <span className="text-xs text-muted-foreground block mb-1">Importe</span>
                                  <span className="text-sm text-foreground">
                                    {formatCurrency(Number(r.gross_amount) || 0)}
                                  </span>
                                </div>
                              )}
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">Engagement</span>
                                <select
                                  aria-label={`Engagement de ${contact?.full_name ?? 'el cliente'}`}
                                  value={contact?.engagement_score || ''}
                                  onChange={(e) =>
                                    contact &&
                                    updateContact(contact.id, {
                                      engagement_score: (e.target.value || null) as EngagementScore | null,
                                    })
                                  }
                                  className={`${cls} ${contact?.engagement_score ? engagementMeta(contact.engagement_score)?.color : ''}`}
                                >
                                  <option value="" className="bg-card">
                                    —
                                  </option>
                                  {ENGAGEMENT.map((e) => (
                                    <option key={e.value} value={e.value} className="bg-card text-foreground">
                                      {e.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">NPS (0 a 10)</span>
                                <input
                                  key={contact?.nps ?? 'vacio'}
                                  type="number"
                                  min={0}
                                  max={10}
                                  aria-label={`NPS de ${contact?.full_name ?? 'el cliente'}`}
                                  defaultValue={contact?.nps ?? ''}
                                  onBlur={(e) => {
                                    const nps = e.target.value === '' ? null : Number(e.target.value)
                                    if (contact && nps !== contact.nps) void updateContact(contact.id, { nps })
                                  }}
                                  className={`${cls} w-16 text-center`}
                                />
                              </div>
                              <div>
                                <span className="text-xs text-muted-foreground block mb-1">Promesa cumplida</span>
                                <select
                                  aria-label={`Promesa cumplida de ${contact?.full_name ?? 'el cliente'}`}
                                  value={contact?.promise_fulfilled || ''}
                                  onChange={(e) =>
                                    contact &&
                                    updateContact(contact.id, {
                                      promise_fulfilled: (e.target.value || null) as PromiseFulfilled | null,
                                    })
                                  }
                                  className={`${cls} ${contact?.promise_fulfilled ? promiseMeta(contact.promise_fulfilled)?.color : ''}`}
                                >
                                  <option value="" className="bg-card">
                                    —
                                  </option>
                                  {PROMISE.map((p) => (
                                    <option key={p.value} value={p.value} className="bg-card text-foreground">
                                      {p.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">Onboarding</label>
                                <input
                                  type="date"
                                  value={r.onboarding_date || ''}
                                  onChange={(e) => updateSale(r.id, { onboarding_date: e.target.value || null })}
                                  className={`${cls} w-full`}
                                />
                                {r.onboarding_scheduled_at && (
                                  <p className="text-2xs text-amber-400 mt-1">
                                    Agendó onboarding
                                    {r.onboarding_session_at
                                      ? ` · sesión ${new Date(r.onboarding_session_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                                      : ''}
                                  </p>
                                )}
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">1ª Coaching</label>
                                <input
                                  type="date"
                                  value={r.first_coaching_date || ''}
                                  onChange={(e) => updateSale(r.id, { first_coaching_date: e.target.value || null })}
                                  className={`${cls} w-full`}
                                />
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">Graduación</label>
                                <input
                                  type="date"
                                  value={r.graduation_date || ''}
                                  onChange={(e) => updateSale(r.id, { graduation_date: e.target.value || null })}
                                  className={`${cls} w-full`}
                                />
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">Primer resultado</label>
                                <input
                                  type="date"
                                  value={contact?.ttfv_date || ''}
                                  onChange={(e) =>
                                    contact && updateContact(contact.id, { ttfv_date: e.target.value || null })
                                  }
                                  className={`${cls} w-full`}
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 mt-4 pt-3 border-t border-border/50">
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">Contrato firmado</label>
                                {r.signed_pdf_url && r.contract_id ? (
                                  <button
                                    type="button"
                                    disabled={openingPdfId === r.contract_id}
                                    onClick={async () => {
                                      const contractId = r.contract_id
                                      if (!contractId) return
                                      setOpeningPdfId(contractId)
                                      try {
                                        const res = await fetch(
                                          `/api/${tenant}/evergreen/contracts/pdf-url?contractId=${contractId}`
                                        )
                                        const d = await res.json().catch(() => ({}))
                                        if (res.ok && d.url) window.open(d.url, '_blank', 'noopener,noreferrer')
                                        else toast.error('No se pudo abrir el contrato', { description: d?.error })
                                      } catch {
                                        toast.error('No se pudo abrir el contrato')
                                      } finally {
                                        setOpeningPdfId(null)
                                      }
                                    }}
                                    className="text-xs text-brand-400 hover:text-brand-300 underline disabled:opacity-60"
                                  >
                                    {openingPdfId === r.contract_id ? 'Abriendo…' : 'Ver contrato firmado'}
                                  </button>
                                ) : r.contract_id ? (
                                  <AttachSignedContractButton
                                    tenant={tenant}
                                    contractId={r.contract_id}
                                    onDone={() => window.location.reload()}
                                  />
                                ) : (
                                  <span className="text-xs text-muted-foreground">Sin contrato generado</span>
                                )}
                              </div>
                              <div>
                                <label className="text-xs text-muted-foreground block mb-1">
                                  Acceso a la plataforma
                                </label>
                                {r.course_access_revoked_at &&
                                (!r.course_access_granted_at ||
                                  r.course_access_revoked_at > r.course_access_granted_at) ? (
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-red-400">
                                      Revocado {formatDate(r.course_access_revoked_at)}
                                    </span>
                                    <button
                                      disabled={accessSavingId === r.id}
                                      onClick={() => setCourseAccess(r.id, 'grant')}
                                      className="text-xs px-2 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-50"
                                    >
                                      Conceder acceso
                                    </button>
                                  </div>
                                ) : r.course_access_granted_at ? (
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-emerald-400">
                                      Concedido {formatDate(r.course_access_granted_at)}
                                    </span>
                                    <button
                                      disabled={accessSavingId === r.id}
                                      onClick={() => setCourseAccess(r.id, 'revoke')}
                                      className="text-xs px-2 py-1 rounded-md border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-50"
                                    >
                                      Revocar acceso
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    disabled={accessSavingId === r.id}
                                    onClick={() => setCourseAccess(r.id, 'grant')}
                                    className="text-xs px-2 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-50"
                                  >
                                    Conceder acceso
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="text-xs text-muted-foreground mt-3">
                              Fecha de venta: {formatDate(r.sale_date)}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      <details className="group rounded-xl border border-border">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          Más cifras: onboarding, coaching, devoluciones y engagement
        </summary>
        <div className="space-y-4 p-4 pt-1">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">% Onboarded</p>
              <p className="text-2xl font-bold text-brand-400 mt-1">{formatPercent(kpis.onboardedPct.valor, 0)}</p>
              <p className="text-3xs text-muted-foreground mt-1">{detalleMuestra(kpis.onboardedPct)}</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">% Graduados</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">{formatPercent(kpis.graduadosPct.valor, 0)}</p>
              <p className="text-3xs text-muted-foreground mt-1">{detalleMuestra(kpis.graduadosPct)}</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">% En coaching</p>
              <p className="text-2xl font-bold text-blue-400 mt-1">{formatPercent(kpis.enCoachingPct.valor, 0)}</p>
              <p className="text-3xs text-muted-foreground mt-1">{detalleMuestra(kpis.enCoachingPct)}</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">% Devoluciones</p>
              <p className="text-2xl font-bold text-red-400 mt-1">{formatPercent(kpis.devolucionesPct.valor, 0)}</p>
              <p className="text-3xs text-muted-foreground mt-1">
                {detalleMuestra(kpis.devolucionesPct)} · ventas devueltas o con contracargo
              </p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground mb-1">Engagement</p>
              {Object.values(kpis.engagementCounts).some((n) => n > 0) ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-red-400">B {kpis.engagementCounts.bajo}</span>
                  <span className="text-amber-400">M {kpis.engagementCounts.medio}</span>
                  <span className="text-emerald-400">A {kpis.engagementCounts.alto}</span>
                </div>
              ) : (
                <p className="text-2xl font-bold text-foreground mt-1">—</p>
              )}
            </div>
          </div>

          {/* Funnel de onboarding */}
          <div className="dashboard-card p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-foreground">Funnel de onboarding</p>
              {funnel.sinClick > 0 && (
                <button
                  onClick={() => setOnbView(onbView === 'sin_click' ? 'all' : 'sin_click')}
                  className={`text-xs px-2 py-1 rounded-md border ${onbView === 'sin_click' ? 'bg-red-600 text-white border-red-600' : 'bg-red-500/10 text-red-400 border-red-500/30'}`}
                >
                  {funnel.sinClick} sin abrir accesos — perseguir
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <FunnelStat label="Accesos enviados" value={funnel.enviados} sub="base del funnel" tone="muted" />
              <FunnelStat
                label="Han hecho click"
                value={funnel.clicks}
                sub={subRazon(funnel.clickPct, 'enviados')}
                tone="sky"
              />
              <FunnelStat
                label="Onboarding agendado"
                value={funnel.agendados}
                sub={subRazon(funnel.agendadoPct, 'enviados')}
                tone="amber"
              />
              <FunnelStat
                label="Onboarded"
                value={funnel.onboarded}
                sub={subRazon(funnel.onboardedPct, 'clientes')}
                tone="brand"
              />
            </div>
            {funnel.onboarded > funnel.agendados && (
              <p className="mt-3 text-2xs text-muted-foreground">
                No todas las alumnas onboarded tienen cita de onboarding registrada: «Onboarded» se calcula con la fecha
                de onboarding o el paso del journey.
              </p>
            )}
          </div>
        </div>
      </details>

      {aEscribir && (
        <DialogoContacto
          tenant={tenant}
          alumno={aEscribir.alumno}
          plantillaInicial={aEscribir.plantilla}
          onClose={() => setAEscribir(null)}
          onGuardado={() => {
            setAEscribir(null)
            void cargarSeguimiento(tenant).then(setSeguimiento)
          }}
        />
      )}
    </div>
  )
}
