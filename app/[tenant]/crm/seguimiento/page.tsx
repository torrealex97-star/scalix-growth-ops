'use client'

import { anexarMotivoDescualificacion } from '@/lib/agenda/notas'
import { tenantUsersQuery } from '@/lib/users'
import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { AppointmentDetail } from '@/components/appointments/AppointmentDetail'
import { ClipboardList, LayoutGrid, Table2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useSearchParams } from 'next/navigation'
import { readEnum } from '@/lib/filters/url-state'
import type { AppointmentWithRelations, AppointmentStatus } from '@/lib/types/database'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { appointmentLeadScore } from '@/lib/appointments/lead-score'
import type { LeadScore } from '@/lib/metrics/cualificacion'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { resolverScopeColaborador, contactIdsDeScope } from '@/lib/collaborators/scope'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { getCustomDateRange, inPeriod } from '@/lib/filters/period'
import { derivarEtapaSeguimiento } from '@/lib/agenda/seguimiento-pipeline'
import { ACTIVE_SALE_STATUSES } from '@/lib/analytics'
import { ETAPAS_TERMINADAS, cuboDe, type CuboSeguimiento } from '@/lib/agenda/cuando-volver'
import { FechaSeguimiento, TiraDeDias } from '@/components/crm/seguimiento/CuandoVolver'
import { Chips, FilaFicha, FilaVacia, MenuFila, Persona, Tabla, useFicha } from '@/components/cobros/tabla'
import { cn, getInitials } from '@/lib/utils'

// Etapas del pipeline interno de seguimiento (independiente de `status` y del `pipeline_stage`
// de las integraciones externas — ver migration-v58-followup-pipeline.sql).
const FOLLOWUP_STAGE_LABELS: Record<string, string> = {
  pendiente_recontacto: 'Pendiente de recontactar',
  en_seguimiento_pago: 'En seguimiento de pago',
  reagendado_pendiente: 'Reagendado pendiente',
  cerrado: 'Cerrado',
  descualificado: 'Descualificado',
}
const FOLLOWUP_STAGE_DOT: Record<string, string> = {
  sin_clasificar: 'bg-muted-foreground',
  pendiente_recontacto: 'bg-amber-500',
  en_seguimiento_pago: 'bg-indigo-500',
  reagendado_pendiente: 'bg-sky-500',
  cerrado: 'bg-emerald-500',
  descualificado: 'bg-red-500',
}
// Orden de las columnas del kanban: sin clasificar primero (lo nuevo entra ahí), luego el flujo
// natural del pipeline, cerrado/descualificado al final.
const KANBAN_STAGES = [
  'sin_clasificar',
  'pendiente_recontacto',
  'en_seguimiento_pago',
  'reagendado_pendiente',
  'cerrado',
  'descualificado',
] as const
type KanbanStage = (typeof KANBAN_STAGES)[number]
const ETIQUETA_ETAPA = { sin_clasificar: 'Sin clasificar', ...FOLLOWUP_STAGE_LABELS } as Record<KanbanStage, string>
// Las columnas y la tabla crecen de 20 en 20: con 551 filas no se montan todas en el DOM a la vez.
const KANBAN_PAGE_SIZE = 20
const TABLE_PAGE_SIZE = 20

type VentasActivas = { porCita: Set<string>; porContacto: Set<string> }

// Señales completas de una tarjeta para clasificarla: estado/resultado, venta activa, estado
// del contacto y evidencia de grabación en Fathom (prueba de que la llamada ocurrió).
type CitaParaEtapa = Pick<
  AppointmentWithRelations,
  | 'id'
  | 'contact_id'
  | 'followup_stage'
  | 'status'
  | 'result'
  | 'needs_followup'
  | 'fathom_meeting_id'
  | 'recording_url'
  | 'contacts'
>

function derivarEtapaDeTarjeta(a: CitaParaEtapa, ventas: VentasActivas) {
  return derivarEtapaSeguimiento({
    status: a.status,
    result: a.result,
    needs_followup: a.needs_followup,
    hasSale: ventas.porCita.has(a.id) || (a.contact_id != null && ventas.porContacto.has(a.contact_id)),
    contactLeadStatus: a.contacts?.lead_status ?? null,
    hasFathomEvidence: Boolean(a.fathom_meeting_id || a.recording_url),
  })
}

// Columna real de una tarjeta: la etapa guardada o, si nunca se movió a mano, la que le
// corresponde por su estado/resultado real (venta, descartada, no-show, asistida...).
function etapaSeguimientoDe(a: CitaParaEtapa, ventas: VentasActivas): KanbanStage | null {
  return (a.followup_stage ?? derivarEtapaDeTarjeta(a, ventas) ?? null) as KanbanStage | null
}

// Estados que suelen requerir seguimiento manual del equipo de ventas (además de las agendas
// marcadas explícitamente con needs_followup). Incluye las asistidas: una llamada celebrada sin
// venta ni descarte sigue en el pipeline hasta que el equipo la cierre o la descualifique.
const RELEVANT_STATUSES: AppointmentStatus[] = ['no_show', 'seguimiento', 'rescheduled', 'show', 'completed']

const STATUS_LABELS_LOCAL: Record<string, string> = {
  scheduled: 'Agendada',
  confirmed: 'Confirmada',
  show: 'Asistió',
  no_show: 'No asistió',
  cancelled: 'Cancelada',
  rescheduled: 'Reagendada',
  completed: 'Completada',
  cancelled_admin: 'Cancelada (admin)',
  cancelled_lead: 'Cancelada (lead)',
  seguimiento: 'En seguimiento',
  reserva: 'Reserva',
}

const fechaCorta = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }) : ''

/** Una línea para recordar a la persona: qué pasó en la cita y lo último que se anotó. */
function contextoDe(a: AppointmentWithRelations): string {
  const ultimaNota = (a.notes ?? '').trim().split('\n').pop()?.trim()
  return [STATUS_LABELS_LOCAL[a.status] || a.status, ultimaNota || fechaCorta(a.appointment_datetime)]
    .filter(Boolean)
    .join(' · ')
}

function timeAgo(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  const date = new Date(dateStr)
  const diffMs = Date.now() - date.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return 'ahora mismo'
  if (diffMin < 60) return `hace ${diffMin} min`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `hace ${diffHr} h`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 30) return `hace ${diffDay} día${diffDay === 1 ? '' : 's'}`
  const diffMonth = Math.floor(diffDay / 30)
  if (diffMonth < 12) return `hace ${diffMonth} mes${diffMonth === 1 ? '' : 'es'}`
  const diffYear = Math.floor(diffMonth / 12)
  return `hace ${diffYear} año${diffYear === 1 ? '' : 's'}`
}

const SCORE_STYLES: Record<LeadScore['nivel'], string> = {
  alto: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  medio: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  bajo: 'bg-red-500/15 text-red-300 border-red-500/30',
  sin_datos: 'bg-muted text-muted-foreground border-border',
}

export default function SeguimientoPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  // La vista se puede fijar desde la URL (?view=kanban). El menú del CRM entra directo al kanban,
  // que es el pipeline comercial, sin obligar a pulsar el toggle en cada visita. Se lee con el mismo
  // helper que el resto de filtros de la app en vez de parsear el parámetro a mano.
  const searchParams = useSearchParams()
  const [view, setView] = useState<'tabla' | 'kanban'>(() =>
    readEnum(searchParams.get('view'), ['tabla', 'kanban'] as const, 'tabla')
  )
  const [appointments, setAppointments] = useState<AppointmentWithRelations[]>([])
  const [ventas, setVentas] = useState<{ appointment_id: string | null; contact_id: string | null; status: string }[]>(
    []
  )
  const [users, setUsers] = useState<{ id: string; full_name: string; roles?: { key?: string } }[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentWithRelations | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [currentUserRole, setCurrentUserRole] = useState<string>('')
  const [currentUserName, setCurrentUserName] = useState<string>('')
  const [savingStageId, setSavingStageId] = useState<string | null>(null)
  const [draggingAppointmentId, setDraggingAppointmentId] = useState<string | null>(null)
  // La última movida va primera en su columna: si no, cae detrás de las 20 visibles y parece que se ha perdido.
  const [recienMovida, setRecienMovida] = useState<string | null>(null)
  const [dragOverStage, setDragOverStage] = useState<KanbanStage | null>(null)
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({})
  const [savingNotesId, setSavingNotesId] = useState<string | null>(null)
  const [visiblesPorEtapa, setVisiblesPorEtapa] = useState<Record<KanbanStage, number>>(
    () => Object.fromEntries(KANBAN_STAGES.map((stage) => [stage, KANBAN_PAGE_SIZE])) as Record<KanbanStage, number>
  )
  const [visiblesTabla, setVisiblesTabla] = useState(TABLE_PAGE_SIZE)

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [followupStageFilter, setFollowupStageFilter] = useState<string>('all')
  const [equipoFilter, setEquipoFilter] = useState<string>('all')
  const [dia, setDia] = useState<CuboSeguimiento | null>(null)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')

  const fetchData = async () => {
    const supabase = createClient()
    // DOS VIAJES DE RED MENOS, en serie y antes de poder pedir los seguimientos: los hacía ya el layout.
    let role = ''
    let scope = 'own'
    let userId = ''
    if (sesion) {
      userId = sesion.userId
      const userData = sesion.user as { data_scope?: string; full_name?: string; roles?: { key?: string } | null }
      role = userData.roles?.key ?? ''
      scope = userData.data_scope ?? 'own'
      setCurrentUserRole(role)
      setCurrentUserName(userData.full_name ?? '')
    }

    // COLABORADORA: solo los seguimientos/pipeline de los contactos atribuidos a ella (fail-closed, por lotes).
    const scopeColab = userId ? await resolverScopeColaborador(supabase, userId, tenantId) : null
    const contactIds = scopeColab ? await contactIdsDeScope(supabase, tenantId, scopeColab) : null

    // Ventas activas: una tarjeta con venta activa va a «Cerrado» aunque su resultado no se haya
    // marcado como venta. Para un colaborador, solo las de sus contactos atribuidos.
    const leerVentas = async () => {
      if (contactIds && contactIds.length === 0) return { data: [], error: null }
      let q = supabase
        .from('sales')
        .select('appointment_id, contact_id, status')
        .eq('tenant_id', tenantId)
        .in('status', ACTIVE_SALE_STATUSES)
      if (contactIds) q = q.in('contact_id', contactIds)
      return q
    }
    const salesRes = await leerVentas()
    const ventasData = (salesRes.data ?? []) as {
      appointment_id: string | null
      contact_id: string | null
      status: string
    }[]
    const citasConVenta = Array.from(
      new Set(ventasData.map((v) => v.appointment_id).filter((id): id is string => Boolean(id)))
    )

    // Los filtros de Supabase se ACUMULAN sobre el mismo objeto: la consulta se construye de nuevo en cada lote
    // (reutilizarla encadenaría varios `.in()` con AND y devolvería vacío a partir del segundo lote).
    const condicionesBase = () => {
      const condiciones = [`needs_followup.eq.true`, `status.in.(${RELEVANT_STATUSES.join(',')})`]
      // Una venta activa ligada a una cita siempre debe estar visible en «Cerrado».
      if (citasConVenta.length > 0) condiciones.push(`id.in.(${citasConVenta.join(',')})`)
      return condiciones.join(',')
    }
    const armar = (lote?: string[]) => {
      let q = supabase
        .from('appointments')
        .select('*, contacts(*), setter:setter_id(id, full_name), closer:closer_id(id, full_name)')
        .eq('tenant_id', tenantId)
        .or(condicionesBase())
        .order('appointment_datetime', { ascending: false })
        .order('id', { ascending: false })
      // Mismo criterio de scoping que /${tenant}/crm/agendas: liderazgo y quien tiene visibilidad
      // de equipo (data_scope='team') ven todo; el resto solo lo suyo.
      if (userId && role && !isLeadership(role as AppRole) && scope !== 'team') {
        if (role === 'closer') q = q.eq('closer_id', userId)
        else if (role === 'setter') q = q.eq('setter_id', userId)
      }
      return lote ? q.in('contact_id', lote) : q
    }

    const PAGE_SIZE = 500
    const leerCitas = async () => {
      const filas: AppointmentWithRelations[] = []
      const lotes: Array<string[] | undefined> = contactIds
        ? Array.from({ length: Math.ceil(contactIds.length / 60) }, (_, i) => contactIds.slice(i * 60, i * 60 + 60))
        : [undefined]
      if (contactIds && contactIds.length === 0) return { data: [], error: null }
      for (const lote of lotes) {
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error } = await armar(lote).range(from, from + PAGE_SIZE - 1)
          if (error) return { data: null, error }
          const batch = (data ?? []) as AppointmentWithRelations[]
          filas.push(...batch)
          if (batch.length < PAGE_SIZE) break
        }
      }
      filas.sort(
        (x, y) =>
          String(y.appointment_datetime ?? '').localeCompare(String(x.appointment_datetime ?? '')) ||
          String(y.id).localeCompare(String(x.id))
      )
      return { data: filas, error: null }
    }

    const [appRes, usersRes] = await Promise.all([
      leerCitas(),
      tenantUsersQuery(supabase, tenantId, 'id, full_name, roles(key)').eq('is_active', true),
    ])

    if (salesRes.error) {
      toast.error('Error al cargar ventas', { description: salesRes.error.message })
      setVentas([])
    } else {
      setVentas(ventasData)
    }
    if (appRes.error) {
      toast.error('Error al cargar agendas de seguimiento', { description: appRes.error.message })
    } else {
      setAppointments((appRes.data ?? []) as AppointmentWithRelations[])
    }
    if (usersRes.error) toast.error('Error al cargar usuarios', { description: usersRes.error.message })
    setUsers((usersRes.data ?? []) as { id: string; full_name: string; roles?: { key?: string } }[])
    setLoading(false)
  }

  useEffect(() => {
    fetchData()
    // `sesion` está memorizada en el layout: esto no entra en bucle, solo recarga si cambia de verdad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion])

  const setters = useMemo(() => users.filter((u) => u.roles?.key === 'setter'), [users])
  const closers = useMemo(() => users.filter((u) => u.roles?.key === 'closer' || u.roles?.key === 'admin'), [users])

  const ficha = useFicha()
  // Solo quien lleva alguna de estas citas: con una sola persona, el desplegable no aporta nada.
  const equipo = useMemo(() => {
    const porId = new Map<string, string>()
    for (const a of appointments)
      for (const u of [a.setter, a.closer]) if (u?.id && u.full_name) porId.set(u.id, u.full_name)
    return Array.from(porId, ([id, nombre]) => ({ id, nombre })).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))
  }, [appointments])

  const canChangeStatus = ['admin', 'director', 'manager', 'closer', 'setter', 'cold_caller'].includes(currentUserRole)
  const isAdmin = currentUserRole === 'admin'
  const dateRange = useMemo(() => getCustomDateRange(dateFrom, dateTo), [dateFrom, dateTo])

  const ventasActivas = useMemo<VentasActivas>(() => {
    const porCita = new Set<string>()
    const porContacto = new Set<string>()
    for (const venta of ventas) {
      if (!ACTIVE_SALE_STATUSES.includes(venta.status)) continue
      if (venta.appointment_id) porCita.add(venta.appointment_id)
      if (venta.contact_id) porContacto.add(venta.contact_id)
    }
    return { porCita, porContacto }
  }, [ventas])

  // Lo que deja pasar la fila de filtros; el día se aplica después para que la tira siga contando todos.
  const sinDia = useMemo(() => {
    return appointments.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false
      if (equipoFilter !== 'all' && a.setter_id !== equipoFilter && a.closer_id !== equipoFilter) return false
      if ((dateFrom || dateTo) && !inPeriod(a.appointment_datetime, dateRange)) return false
      if (search.trim()) {
        const q = normalizeText(search.trim())
        const c = a.contacts
        const texto = [c?.full_name, c?.email, c?.instagram, c?.phone, a.notes, a.result]
          .map((v) => normalizeText(String(v ?? '')))
          .join(' ')
        if (!texto.includes(q) && !phoneMatches(c?.phone, search)) return false
      }
      return true
    })
  }, [appointments, statusFilter, equipoFilter, dateFrom, dateTo, dateRange, search])

  const pendientes = useMemo(
    () => sinDia.filter((a) => !ETAPAS_TERMINADAS.includes(etapaSeguimientoDe(a, ventasActivas) ?? '')),
    [sinDia, ventasActivas]
  )
  const filtered = useMemo(
    () => (dia ? pendientes.filter((a) => cuboDe(a.followup_at) === dia) : sinDia),
    [dia, pendientes, sinDia]
  )

  const hasFilters =
    search.trim() !== '' || statusFilter !== 'all' || equipoFilter !== 'all' || dia !== null || !!dateFrom || !!dateTo

  const byStage = useMemo(() => {
    const map: Record<KanbanStage, AppointmentWithRelations[]> = {
      sin_clasificar: [],
      pendiente_recontacto: [],
      en_seguimiento_pago: [],
      reagendado_pendiente: [],
      cerrado: [],
      descualificado: [],
    }
    for (const a of filtered) {
      const stage = (etapaSeguimientoDe(a, ventasActivas) ?? 'sin_clasificar') as KanbanStage
      map[stage].push(a)
    }
    // Primero las que tienen fecha, de la más atrasada a la más lejana.
    for (const lista of Object.values(map))
      lista.sort(
        (x, y) =>
          Number(y.id === recienMovida) - Number(x.id === recienMovida) ||
          (x.followup_at ?? '9').localeCompare(y.followup_at ?? '9')
      )
    return map
  }, [filtered, ventasActivas, recienMovida])

  // Al marcar estado/resultado/seguimiento, la tarjeta se recoloca en vivo igual que en el
  // servidor (sin esperar a recargar).
  const etapaLocalDe = (a: AppointmentWithRelations): AppointmentWithRelations['followup_stage'] =>
    derivarEtapaDeTarjeta(a, ventasActivas) as AppointmentWithRelations['followup_stage']

  // Actualiza una cita en la lista. Si cambia de etapa, la sube al principio para que siga
  // visible en su nueva columna aunque la columna tenga la carga progresiva activada.
  const actualizarCitaEnLista = (id: string, cambiar: (a: AppointmentWithRelations) => AppointmentWithRelations) => {
    setAppointments((prev) => {
      const idx = prev.findIndex((a) => a.id === id)
      if (idx === -1) return prev
      const antes = prev[idx]
      const despues = cambiar(antes)
      if (etapaSeguimientoDe(antes, ventasActivas) === etapaSeguimientoDe(despues, ventasActivas)) {
        const copia = prev.slice()
        copia[idx] = despues
        return copia
      }
      return [despues, ...prev.slice(0, idx), ...prev.slice(idx + 1)]
    })
  }

  const mostrarMasEtapa = (stage: KanbanStage) => {
    setVisiblesPorEtapa((prev) => ({ ...prev, [stage]: prev[stage] + KANBAN_PAGE_SIZE }))
  }

  const mostrarMasTabla = () => {
    setVisiblesTabla((prev) => prev + TABLE_PAGE_SIZE)
  }

  const filasTabla = followupStageFilter === 'all' ? filtered : byStage[followupStageFilter as KanbanStage]
  const restantesTabla = Math.max(0, filasTabla.length - visiblesTabla)

  const moverA = (a: AppointmentWithRelations, stage: KanbanStage) =>
    void handleFollowupStageChange(a.id, stage === 'sin_clasificar' ? null : stage)
  const abrirCita = (a: AppointmentWithRelations) => {
    setSelectedAppointment(a)
    setSheetOpen(true)
  }

  const handleFollowupStageChange = async (
    appointmentId: string,
    followupStage: AppointmentWithRelations['followup_stage']
  ) => {
    // Al descualificar, pedimos el motivo (lead sin teléfono real, datos falsos, etc) — se guarda
    // en las notas de la agenda. Si cancela el prompt, no se aplica el cambio de etapa.
    let reason: string | undefined
    if (followupStage === 'descualificado') {
      const input = window.prompt('Motivo de la descualificación (ej. "Lead sin teléfono real", "Lead falso"):')
      if (input === null) return
      reason = input.trim()
    }

    setSavingStageId(appointmentId)
    setRecienMovida(appointmentId)
    // Optimista: refleja el cambio ya mismo y revierte si el servidor falla.
    const prev = appointments.find((a) => a.id === appointmentId)
    const prevStage = prev?.followup_stage ?? null
    const prevNotes = prev?.notes ?? null
    const prevCuando = prev?.followup_at ?? null
    const termina = !!followupStage && ETAPAS_TERMINADAS.includes(followupStage)
    actualizarCitaEnLista(appointmentId, (a) => ({
      ...a,
      followup_stage: followupStage,
      last_contacted_at: new Date().toISOString(),
      ...(termina ? { followup_at: null } : {}),
      ...(reason ? { notes: anexarMotivoDescualificacion(prevNotes, reason) } : {}),
    }))
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/followup-stage`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId, followupStage, previousStage: prevStage, reason }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo actualizar la etapa')
      // Las notas finales son las que calculó el servidor (con el motivo añadido), no la estimación local.
      if (typeof json?.notes === 'string') {
        setAppointments((cur) => cur.map((a) => (a.id === appointmentId ? { ...a, notes: json.notes } : a)))
        limpiarBorrador(appointmentId)
      }
      toast.success('Etapa de seguimiento actualizada')
      if (termina) window.dispatchEvent(new Event('growthops:seguimiento-cambiado'))
    } catch (err) {
      setAppointments((cur) =>
        cur.map((a) =>
          a.id === appointmentId ? { ...a, followup_stage: prevStage, notes: prevNotes, followup_at: prevCuando } : a
        )
      )
      toast.error('Error al actualizar la etapa', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSavingStageId(null)
    }
  }

  const handleKanbanDrop = (stage: KanbanStage) => {
    const appointmentId = draggingAppointmentId
    setDraggingAppointmentId(null)
    setDragOverStage(null)
    if (!appointmentId || !canChangeStatus || savingStageId) return

    const appointment = appointments.find((item) => item.id === appointmentId)
    const nextStage = stage === 'sin_clasificar' ? null : stage
    if (!appointment || appointment.followup_stage === nextStage) return
    void handleFollowupStageChange(appointmentId, nextStage)
  }

  // El borrador de la caja de notas solo vale mientras se escribe. Si se queda después de guardar (o de que
  // la nota cambie desde otro sitio), la caja sigue enseñando el texto viejo y al salir del campo lo vuelve
  // a guardar ENCIMA de lo nuevo: la nota «desaparece».
  const limpiarBorrador = (appointmentId: string) =>
    setNotesDraft((d) => {
      if (!(appointmentId in d)) return d
      const { [appointmentId]: _descartado, ...resto } = d
      void _descartado
      return resto
    })

  const handleSaveNotes = async (appointmentId: string) => {
    const draft = notesDraft[appointmentId]
    const current = appointments.find((a) => a.id === appointmentId)
    if (draft === undefined || draft === (current?.notes ?? '')) return
    setSavingNotesId(appointmentId)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId, patch: { notes: draft.trim() } }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || json?.error) throw new Error(json?.error || 'No se pudo guardar la nota')
      setAppointments((cur) => cur.map((a) => (a.id === appointmentId ? { ...a, notes: draft.trim() } : a)))
      limpiarBorrador(appointmentId)
      toast.success('Nota guardada')
    } catch (err) {
      toast.error('No se pudo guardar la nota', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSavingNotesId(null)
    }
  }

  // Notas, enlace y transcripción ya guardados: se reflejan en la lista y en la agenda abierta.
  const handleFieldsSaved = (id: string, campos: Partial<AppointmentWithRelations>) => {
    const recalcular = 'status' in campos || 'result' in campos || 'needs_followup' in campos
    const fusionar = (a: AppointmentWithRelations): AppointmentWithRelations => {
      if (a.id !== id) return a
      const next = { ...a, ...campos }
      if ('followup_stage' in campos) return next
      return recalcular ? { ...next, followup_stage: etapaLocalDe(next) } : next
    }
    actualizarCitaEnLista(id, fusionar)
    if ('notes' in campos) limpiarBorrador(id)
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? { ...prev, ...campos } : prev))
      if (recalcular && !('followup_stage' in campos)) {
        setSelectedAppointment((prev) => (prev ? { ...prev, followup_stage: etapaLocalDe(prev) } : prev))
      }
    }
  }

  const handleStatusChange = (id: string, status: AppointmentStatus) => {
    const cambiar = (a: AppointmentWithRelations): AppointmentWithRelations => {
      if (a.id !== id) return a
      const next = { ...a, status }
      return { ...next, followup_stage: etapaLocalDe(next) }
    }
    actualizarCitaEnLista(id, cambiar)
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? cambiar(prev) : prev))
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
    const cambiar = (a: AppointmentWithRelations): AppointmentWithRelations => {
      if (a.id !== id) return a
      const next = { ...a, needs_followup: needsFollowup }
      return {
        ...next,
        followup_stage: followupStage !== undefined ? followupStage : etapaLocalDe(next),
      }
    }
    actualizarCitaEnLista(id, cambiar)
    if (selectedAppointment?.id === id) {
      setSelectedAppointment((prev) => (prev ? cambiar(prev) : prev))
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-display font-bold text-foreground flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-brand-400" />
            Pipeline de seguimiento
          </h1>
          <p className="text-muted-foreground text-sm mt-1">A quién hay que volver a llamar, y cuándo.</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 shrink-0">
          <button
            type="button"
            onClick={() => setView('tabla')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === 'tabla' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <Table2 className="w-3.5 h-3.5" /> Tabla
          </button>
          <button
            type="button"
            onClick={() => setView('kanban')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === 'kanban' ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Kanban
          </button>
        </div>
      </div>

      {!loading && <TiraDeDias fechas={pendientes.map((a) => a.followup_at)} valor={dia} onCambio={setDia} />}

      {/* Filters */}
      <div className="flex flex-wrap gap-2.5">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Nombre, email o teléfono…"
          className="w-full sm:w-64"
        />
        {equipo.length > 1 && (
          <Select value={equipoFilter} onValueChange={setEquipoFilter}>
            <SelectTrigger aria-label="Persona del equipo" className="w-full border-border bg-card sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-border bg-card">
              <SelectItem value="all">Todo el equipo</SelectItem>
              {equipo.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.nombre}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger aria-label="Estado de la cita" className="w-full border-border bg-card sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-border bg-card">
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(STATUS_LABELS_LOCAL).map(([v, l]) => (
              <SelectItem key={v} value={v}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DateRangeCalendarPopover
          from={dateFrom}
          to={dateTo}
          onFromChange={setDateFrom}
          onToChange={setDateTo}
          label="Fecha de la cita"
          placeholder="Fecha de la cita"
          className="w-full sm:w-52"
        />
        {hasFilters && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('')
              setStatusFilter('all')
              setEquipoFilter('all')
              setDia(null)
              setDateFrom('')
              setDateTo('')
            }}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="mr-1 h-4 w-4" /> Limpiar filtros
          </Button>
        )}
      </div>

      {/* Table / Kanban */}
      {loading ? (
        <div className="space-y-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : view === 'kanban' ? (
        <div className="flex items-start gap-3.5 overflow-x-auto pb-2" style={{ scrollSnapType: 'x mandatory' }}>
          {KANBAN_STAGES.map((stage) => {
            const stageAppts = byStage[stage]
            const visibles = visiblesPorEtapa[stage]
            const restantes = Math.max(0, stageAppts.length - visibles)
            const label = ETIQUETA_ETAPA[stage]
            const isDropTarget = dragOverStage === stage
            return (
              <section
                key={stage}
                aria-label={`${label}, ${stageAppts.length} oportunidades`}
                onDragOver={(event) => {
                  if (!draggingAppointmentId) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setDragOverStage(stage)
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                  setDragOverStage((current) => (current === stage ? null : current))
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  handleKanbanDrop(stage)
                }}
                style={{ scrollSnapAlign: 'start' }}
                className={`min-w-72 flex-1 rounded-2xl border bg-foreground/[0.015] flex flex-col transition-colors ${
                  isDropTarget ? 'border-brand-500 bg-brand-500/5' : 'border-border'
                }`}
              >
                <div className="px-3 py-2.5 border-b border-border/60 flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${FOLLOWUP_STAGE_DOT[stage]}`} />
                    <h3 className="text-sm font-semibold text-foreground truncate">{label}</h3>
                  </div>
                  <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full shrink-0">
                    {stageAppts.length}
                  </span>
                </div>
                <div
                  className="p-2.5 space-y-2.5 flex-1 overflow-y-auto"
                  style={{ maxHeight: 'clamp(300px, calc(100vh - 430px), 70vh)' }}
                >
                  {stageAppts.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6">Sin agendas en esta etapa</p>
                  ) : (
                    stageAppts.slice(0, visibles).map((a) => {
                      const nombre = a.contacts?.full_name || 'Sin nombre'
                      const responsable = a.closer?.full_name || a.setter?.full_name
                      const enlace = ficha(a.contact_id, 'info')
                      return (
                        <article
                          key={a.id}
                          draggable={canChangeStatus && savingStageId !== a.id}
                          onDragStart={(event) => {
                            setDraggingAppointmentId(a.id)
                            event.dataTransfer.effectAllowed = 'move'
                            event.dataTransfer.setData('text/plain', a.id)
                          }}
                          onDragEnd={() => {
                            setDraggingAppointmentId(null)
                            setDragOverStage(null)
                          }}
                          className={cn(
                            'rounded-xl border border-border bg-card px-3 py-2.5 transition-colors hover:border-brand-500/50',
                            canChangeStatus && 'cursor-grab active:cursor-grabbing',
                            (draggingAppointmentId === a.id || savingStageId === a.id) && 'opacity-40'
                          )}
                        >
                          <div className="flex items-start gap-1">
                            <button
                              type="button"
                              onClick={() => abrirCita(a)}
                              className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                            >
                              <span className="block truncate text-sm font-semibold text-foreground">{nombre}</span>
                              <span
                                className="mt-0.5 block truncate text-xs text-muted-foreground"
                                title={a.notes ?? undefined}
                              >
                                {contextoDe(a)}
                              </span>
                            </button>
                            <div className="-mr-1.5 -mt-1 shrink-0">
                              <MenuFila
                                etiqueta={`Mover ${a.contacts?.full_name || 'contacto'} a otra etapa`}
                                acciones={[
                                  { texto: 'Abrir la cita', onClick: () => abrirCita(a) },
                                  enlace ? { texto: 'Ficha de la persona', href: enlace } : null,
                                  ...(canChangeStatus
                                    ? KANBAN_STAGES.filter((e) => e !== stage).map((e) => ({
                                        texto: `Mover a ${ETIQUETA_ETAPA[e].toLowerCase()}`,
                                        disabled: savingStageId === a.id,
                                        onClick: () => moverA(a, e),
                                      }))
                                    : []),
                                ]}
                              />
                            </div>
                          </div>
                          <div className="mt-2 flex min-h-6 items-center justify-between gap-2">
                            {!ETAPAS_TERMINADAS.includes(stage) || a.followup_at ? (
                              <FechaSeguimiento
                                id={a.id}
                                nombre={nombre}
                                cuando={a.followup_at}
                                puede={canChangeStatus}
                                onGuardado={(campos) => handleFieldsSaved(a.id, campos)}
                              />
                            ) : (
                              <span />
                            )}
                            {responsable && (
                              <span
                                title={responsable}
                                aria-label={`Lo lleva ${responsable}`}
                                role="img"
                                className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-3xs font-bold text-foreground"
                              >
                                {getInitials(responsable)}
                              </span>
                            )}
                          </div>
                        </article>
                      )
                    })
                  )}
                  {restantes > 0 && (
                    <button
                      type="button"
                      onClick={() => mostrarMasEtapa(stage)}
                      className="w-full rounded-md border border-border py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      Mostrar {Math.min(KANBAN_PAGE_SIZE, restantes)} más ({restantes} restantes)
                    </button>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        <div className="space-y-3">
          <Chips
            etiqueta="Etapa de seguimiento"
            valor={followupStageFilter}
            onCambio={setFollowupStageFilter}
            opciones={[
              { key: 'all', label: 'Todas', n: filtered.length },
              ...KANBAN_STAGES.map((e) => ({ key: e as string, label: ETIQUETA_ETAPA[e], n: byStage[e].length })),
            ]}
          />
          <Tabla
            minimo="min-w-[1080px]"
            columnas={['Persona', 'Cuándo volver', 'Etapa', 'Cita', 'Equipo', 'Notas', '']}
          >
            {filasTabla.length === 0 ? (
              <FilaVacia columnas={7}>
                {hasFilters || followupStageFilter !== 'all'
                  ? 'Nadie coincide con estos filtros.'
                  : 'No hay nadie pendiente de seguimiento.'}
              </FilaVacia>
            ) : (
              filasTabla.slice(0, visiblesTabla).map((a) => {
                const leadScore = appointmentLeadScore(a)
                const nombre = a.contacts?.full_name || 'Sin nombre'
                const stage = etapaSeguimientoDe(a, ventasActivas)
                const enlace = ficha(a.contact_id, 'info')
                return (
                  <FilaFicha key={a.id} href={enlace}>
                    <td className="max-w-56 p-3">
                      <Persona href={enlace} nombre={nombre} detalle={a.contacts?.phone || a.contacts?.email} />
                    </td>
                    <td className="p-3">
                      {(!ETAPAS_TERMINADAS.includes(stage ?? '') || a.followup_at) && (
                        <FechaSeguimiento
                          id={a.id}
                          nombre={nombre}
                          cuando={a.followup_at}
                          puede={canChangeStatus}
                          onGuardado={(campos) => handleFieldsSaved(a.id, campos)}
                        />
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {a.last_contacted_at ? `Hablado ${timeAgo(a.last_contacted_at)}` : 'Sin contacto anotado'}
                      </p>
                    </td>
                    <td className="p-3">
                      <Select
                        value={stage ?? 'sin_clasificar'}
                        disabled={!canChangeStatus || savingStageId === a.id}
                        onValueChange={(v) => moverA(a, v as KanbanStage)}
                      >
                        <SelectTrigger
                          aria-label={`Etapa de ${nombre}`}
                          className="h-8 w-52 border-border bg-transparent text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="border-border bg-card">
                          {KANBAN_STAGES.map((e) => (
                            <SelectItem key={e} value={e}>
                              <span className="flex items-center gap-2">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${FOLLOWUP_STAGE_DOT[e]}`} />
                                {ETIQUETA_ETAPA[e]}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="whitespace-nowrap p-3">
                      <p>
                        {STATUS_LABELS_LOCAL[a.status] || a.status}{' '}
                        <span className="text-xs text-muted-foreground">{fechaCorta(a.appointment_datetime)}</span>
                      </p>
                      <span
                        className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-3xs font-medium ${SCORE_STYLES[leadScore.nivel]}`}
                        title={leadScore.dimensiones.map((item) => item.motivo).join(' ')}
                      >
                        Score {leadScore.puntuacion === null ? 'sin datos' : `${leadScore.puntuacion}/100`}
                      </span>
                    </td>
                    <td className="p-3 text-xs text-muted-foreground">
                      {[a.closer?.full_name, a.setter?.full_name].filter(Boolean).map((n, i) => (
                        <p key={i} className={cn('truncate', i === 0 && 'text-sm text-foreground')}>
                          {n}
                        </p>
                      ))}
                    </td>
                    <td className="min-w-56 p-3">
                      <textarea
                        aria-label={`Notas de ${nombre}`}
                        value={notesDraft[a.id] ?? a.notes ?? ''}
                        onChange={(e) => setNotesDraft((d) => ({ ...d, [a.id]: e.target.value }))}
                        onBlur={() => handleSaveNotes(a.id)}
                        disabled={!canChangeStatus || savingNotesId === a.id}
                        rows={2}
                        placeholder={canChangeStatus ? 'Añadir nota…' : ''}
                        className="w-full resize-y rounded-lg border border-transparent bg-transparent p-1.5 text-xs text-foreground placeholder:text-muted-foreground hover:border-border focus:border-brand-500 focus:outline-none"
                      />
                    </td>
                    <td className="w-10 p-3">
                      <MenuFila
                        etiqueta={`Acciones de ${nombre}`}
                        acciones={[
                          { texto: 'Abrir la cita', onClick: () => abrirCita(a) },
                          enlace ? { texto: 'Ficha de la persona', href: enlace } : null,
                        ]}
                      />
                    </td>
                  </FilaFicha>
                )
              })
            )}
          </Tabla>
          {restantesTabla > 0 && (
            <button
              type="button"
              onClick={mostrarMasTabla}
              className="w-full rounded-md border border-border py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Mostrar {Math.min(TABLE_PAGE_SIZE, restantesTabla)} más ({restantesTabla} restantes)
            </button>
          )}
        </div>
      )}

      {/* Detail Sheet */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="bg-card border-border text-foreground w-full sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="text-foreground">Detalle de Agenda</SheetTitle>
            {selectedAppointment && (
              <p className="text-muted-foreground text-sm">{selectedAppointment.contacts?.full_name}</p>
            )}
          </SheetHeader>
          {selectedAppointment && (
            <div className="mt-6">
              <AppointmentDetail
                // Misma razón que en Agendas: el Sheet no se desmonta al cambiar de cita, así que sin
                // key el panel conserva el estado de la anterior y lo guarda en la que está abierta.
                key={selectedAppointment.id}
                appointment={selectedAppointment}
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
                  setAppointments((prev) => prev.filter((a) => a.id !== id))
                  setSheetOpen(false)
                  setSelectedAppointment(null)
                }}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}
