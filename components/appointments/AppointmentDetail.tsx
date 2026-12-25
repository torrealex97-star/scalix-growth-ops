'use client'

import { RESULTADOS_INTENTO, etiquetaCanal, etiquetaResultado } from '@/lib/crm/intentos'
import { reasignarCloserApi } from '@/lib/appointments/reasignar-cliente'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CalendarPopover } from '@/components/ui/calendar-popover'
import { ChevronRight, Loader2, MoreHorizontal, Phone, Pencil, Check, Video } from 'lucide-react'
import { formatDateTime, formatDate } from '@/lib/utils'
import { fireConfetti, cheerMessage } from '@/lib/confetti'
import { toast } from 'sonner'
import { MarcadoRapido } from '@/components/appointments/MarcadoRapido'
import { createClient } from '@/lib/supabase/client'
import type { AppointmentWithRelations, AppointmentStatus } from '@/lib/types/database'
import { STATUS_COLORS, STATUS_LABELS, isNoShow } from '@/lib/appointments/status'
import { getQualificationEntries, type Qualification } from '@/lib/appointments/qualification'
import { extraerRespuestas } from '@/lib/metrics/respuestas-formulario'
import { evaluarCualificacion, evaluarLeadScore } from '@/lib/metrics/cualificacion'
import { guessContactTimezone, TIMEZONE_OPTIONS } from '@/lib/timezone'
import { useTenant } from '@/lib/tenant-context'
import { resolveAppointmentLeadOrigin, type AppointmentLeadOrigin } from '@/lib/appointments/lead-origin'
import { esSenalMeta, utmLegible, type ResolvedMetaAttribution } from '@/lib/meta/ad-attribution'

// Campos IA (aún no están en el tipo Appointment global — se acceden vía cast local)
type AiAnalysis = {
  objections?: string[]
  next_steps?: string[]
  tasks?: string[]
}

type AppointmentWithAi = AppointmentWithRelations & {
  transcript?: string | null
  transcript_drive_url?: string | null
  transcript_status?: string | null
  ai_call_score?: number | null
  ai_lead_score?: number | null
  ai_suggested_stage?: string | null
  ai_summary?: string | null
  ai_analysis?: AiAnalysis | null
  ai_analyzed_at?: string | null
}

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus:border-brand-500'

const CANCELLED_STATUSES: AppointmentStatus[] = ['cancelled', 'cancelled_admin', 'cancelled_lead']

type ActivityRow = {
  id: string
  type: string
  direction: string | null
  result: string | null
  duration_min: number | null
  notes: string | null
  created_at: string
  author: string
}

const PESTANAS = [
  { id: 'preparar', nombre: 'Preparar' },
  { id: 'resultado', nombre: 'Resultado' },
  { id: 'datos', nombre: 'Datos' },
]
const PANEL = 'mt-5 space-y-5 data-[state=inactive]:hidden'
const TITULO = 'text-sm font-semibold text-foreground'
const PLIEGUE = 'group border-t border-border pt-4'
const RESUMEN =
  'flex cursor-pointer list-none items-center justify-between gap-3 rounded-sm [&::-webkit-details-marker]:hidden text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'
const OPCION =
  'block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50'

function fechaDeCita(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return 'Sin fecha'
  const texto = d.toLocaleString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function Filas({ filas }: { filas: { label: string; value: string | null | undefined }[] }) {
  return (
    <dl className="space-y-3">
      {filas.map((f) => (
        <div key={f.label} className="flex justify-between gap-4">
          <dt className="shrink-0 text-sm text-muted-foreground">{f.label}</dt>
          <dd className="min-w-0 break-words text-right text-sm text-foreground">{f.value || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

interface AppointmentDetailProps {
  appointment: AppointmentWithRelations
  leadOrigin?: AppointmentLeadOrigin
  metaAttribution?: ResolvedMetaAttribution
  canChangeStatus: boolean
  currentUserName?: string
  /** Solo admin: permite borrar la agenda si está duplicada (deja de contar en KPIs). */
  canDelete?: boolean
  /** Solo liderazgo (admin/director/manager): permite reasignar el closer desde el detalle. */
  canReassignCloser?: boolean
  /** Solo liderazgo (admin/director/manager): permite reasignar el setter desde el detalle. */
  canReassignSetter?: boolean
  /** Closers disponibles para el selector de reasignación. */
  closers?: { id: string; full_name: string }[]
  /** Setters disponibles para el selector de reasignación. */
  setters?: { id: string; full_name: string }[]
  onStatusChange?: (id: string, status: AppointmentStatus) => void
  onCancelled?: (id: string) => void
  onDeleted?: (id: string) => void
  onRescheduled?: (id: string, patch: { appointment_datetime: string; duration_minutes: number }) => void
  onFollowUpChange?: (
    id: string,
    needsFollowup: boolean,
    followupStage?: AppointmentWithRelations['followup_stage']
  ) => void
  onCloserChanged?: (id: string, closer: { id: string; full_name: string } | null) => void
  onSetterChanged?: (id: string, setter: { id: string; full_name: string } | null) => void
  /**
   * Avisa al padre de lo que YA está guardado (notas, enlace, transcripción). Sin esto la lista de la
   * pantalla seguía con el valor viejo: al cerrar y reabrir la agenda las notas aparecían vacías aunque
   * estuvieran en la base de datos, y el closer concluía que «no se guardan».
   */
  onFieldsSaved?: (
    id: string,
    campos: {
      notes?: string | null
      recording_url?: string | null
      transcript?: string | null
      transcript_drive_url?: string | null
      result?: string | null
      followup_stage?: AppointmentWithRelations['followup_stage']
    }
  ) => void
}

export function AppointmentDetail({
  appointment: appointmentProp,
  leadOrigin,
  metaAttribution,
  canChangeStatus,
  currentUserName,
  canDelete,
  canReassignCloser,
  canReassignSetter,
  closers,
  setters,
  onStatusChange,
  onCancelled,
  onDeleted,
  onRescheduled,
  onFollowUpChange,
  onCloserChanged,
  onSetterChanged,
  onFieldsSaved,
}: AppointmentDetailProps) {
  const tenant = useTenant()
  const appointment = appointmentProp as AppointmentWithAi
  const displayedLeadOrigin =
    leadOrigin ??
    resolveAppointmentLeadOrigin({
      setterId: appointment.setter_id,
      setterName: appointment.setter?.full_name,
      contactSetSource: appointment.contacts?.set_source,
      attributionLoaded: true,
      source: appointment.source,
      externalSource: appointment.external_source,
      utmSource: appointment.utm_source,
      utmMedium: appointment.utm_medium,
    })
  const [updating, setUpdating] = useState(false)
  const [updatingFollowUp, setUpdatingFollowUp] = useState(false)
  const [notes, setNotes] = useState(appointment.notes ?? '')
  const [recordingUrl, setRecordingUrl] = useState(appointment.recording_url ?? '')
  const [savingNote, setSavingNote] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [userTimezone, setUserTimezone] = useState<string>('Europe/Madrid')
  const [editingCloser, setEditingCloser] = useState(false)
  const [closerSaving, setCloserSaving] = useState(false)
  const [editingSetter, setEditingSetter] = useState(false)
  const [setterSaving, setSetterSaving] = useState(false)
  // Timezone del CONTACTO (no de quien reprograma): es la que se manda a Calendly como zona del
  // invitado, para que el lead vea/reciba la nueva hora en su horario real.
  const [rsContactTimezone, setRsContactTimezone] = useState<string>(() => guessContactTimezone(appointment.contacts))

  // Detecta la timezone del navegador al montar el componente (solo para mostrar los huecos de
  // Calendly en la hora del closer al elegir uno, no se usa para lo que ve el contacto)
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    setUserTimezone(tz || 'Europe/Madrid')
  }, [])

  // Reprogramar: selector de día + huecos de Calendly del closer (o hueco manual si no tiene).
  const [showReschedule, setShowReschedule] = useState(false)
  const [rsDate, setRsDate] = useState<string | null>(null)
  const [rsSlots, setRsSlots] = useState<{ start_time: string }[]>([])
  const [rsSelectedSlot, setRsSelectedSlot] = useState('')
  const [rsSlotsLoading, setRsSlotsLoading] = useState(false)
  const [rsHasCalendly, setRsHasCalendly] = useState<boolean | null>(null)
  const [rsMsg, setRsMsg] = useState('')
  const [rsManualDatetime, setRsManualDatetime] = useState('')
  const [rsManualMode, setRsManualMode] = useState(false) // reprogramar solo en la plataforma (sin Calendly)
  const [rescheduling, setRescheduling] = useState(false)

  // Grabación y transcripción
  const [driveUrl, setDriveUrl] = useState(appointment.transcript_drive_url ?? '')
  const [transcriptText, setTranscriptText] = useState(appointment.transcript ?? '')
  // Las listas no traen la transcripción (lib/appointments/columnas.ts). Hasta leerla, ni se edita ni se guarda: un
  // guardado con el cuadro vacío borraría la que hay.
  const [lecturaTranscripcion, setLecturaTranscripcion] = useState<'lista' | 'leyendo' | 'fallo'>(
    appointment.transcript === undefined ? 'leyendo' : 'lista'
  )
  useEffect(() => {
    if (lecturaTranscripcion !== 'leyendo') return
    let vivo = true
    void createClient()
      .from('appointments')
      .select('transcript')
      .eq('tenant_id', appointment.tenant_id)
      .eq('id', appointment.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!vivo) return
        if (error || !data) return setLecturaTranscripcion('fallo')
        setTranscriptText(data.transcript ?? '')
        setLecturaTranscripcion('lista')
      })
    return () => {
      vivo = false
    }
  }, [lecturaTranscripcion, appointment.id, appointment.tenant_id])
  const [analyzing, setAnalyzing] = useState(false)
  const [aiResult, setAiResult] = useState<{
    call_score: number | null
    lead_score: number | null
    suggested_stage: string | null
    summary: string | null
    objections: string[]
    next_steps: string[]
    tasksCreated: number
  } | null>(
    appointment.ai_analyzed_at
      ? {
          call_score: appointment.ai_call_score ?? null,
          lead_score: appointment.ai_lead_score ?? null,
          suggested_stage: appointment.ai_suggested_stage ?? null,
          summary: appointment.ai_summary ?? null,
          objections: appointment.ai_analysis?.objections ?? [],
          next_steps: appointment.ai_analysis?.next_steps ?? [],
          tasksCreated: 0,
        }
      : null
  )

  const dirty = notes !== (appointment.notes ?? '') || recordingUrl !== (appointment.recording_url ?? '')

  // Historial de llamadas (tabla `activities`, por contacto): permite ver todos los intentos de
  // contacto previos (de cualquier agenda de ese contacto) y registrar uno nuevo sin salir de aquí.
  const [activities, setActivities] = useState<ActivityRow[]>([])
  const [loadingActivities, setLoadingActivities] = useState(false)
  const [newActivityResult, setNewActivityResult] = useState('contactado')
  const [postingActivity, setPostingActivity] = useState(false)

  useEffect(() => {
    if (!appointment.contact_id) return
    let cancelled = false
    setLoadingActivities(true)
    ;(async () => {
      try {
        const res = await fetch(`/api/${tenant}/evergreen/contacts/${appointment.contact_id}/activities`)
        const json = await res.json()
        if (!cancelled && res.ok) setActivities(json.activities || [])
      } catch {
        // Historial secundario: si falla, no bloquea el resto del panel.
      } finally {
        if (!cancelled) setLoadingActivities(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [appointment.contact_id, tenant])

  const submitActivity = async () => {
    if (!appointment.contact_id) return
    setPostingActivity(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/contacts/${appointment.contact_id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'llamada',
          result: newActivityResult,
          notes: notes.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo registrar la llamada')
      setActivities((prev) => [{ ...data.activity, author: currentUserName || 'Tú' }, ...prev])
      toast.success('Llamada registrada')
    } catch (err) {
      toast.error('No se pudo registrar la llamada', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setPostingActivity(false)
    }
  }

  // Carga los huecos reales del Calendly del closer para el día elegido en el reprogramador.
  useEffect(() => {
    if (!showReschedule || !appointment.closer_id || !rsDate) {
      setRsSlots([])
      return
    }
    let cancelled = false
    setRsSlotsLoading(true)
    setRsSelectedSlot('')
    setRsMsg('')
    ;(async () => {
      try {
        const res = await fetch(
          `/api/${tenant}/evergreen/calendly/availability?closerId=${appointment.closer_id}&date=${rsDate}`
        )
        const json = await res.json()
        if (cancelled) return
        if (!res.ok) {
          setRsHasCalendly(null)
          setRsMsg(json.error || 'No se pudieron cargar los huecos')
          setRsSlots([])
        } else if (json.hasCalendly === false) {
          setRsHasCalendly(false)
          setRsMsg(json.reason || 'Este closer no tiene Calendly')
          setRsSlots([])
        } else {
          setRsHasCalendly(true)
          setRsSlots(json.slots || [])
        }
      } catch {
        if (!cancelled) {
          setRsMsg('Error de red al cargar huecos')
          setRsSlots([])
        }
      } finally {
        if (!cancelled) setRsSlotsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [showReschedule, rsDate, appointment.closer_id, tenant])

  const resetRescheduleForm = () => {
    setRsDate(null)
    setRsSlots([])
    setRsSelectedSlot('')
    setRsSlotsLoading(false)
    setRsHasCalendly(null)
    setRsMsg('')
    setRsManualDatetime('')
    setRsManualMode(false)
    setRsContactTimezone(guessContactTimezone(appointment.contacts))
  }

  // Modo manual (solo plataforma) si: no hay closer, el closer no tiene Calendly, o el usuario
  // lo activa a mano (p.ej. reprogramar una agenda ya pasada, que Calendly no permite).
  // Con Calendly exigimos un hueco real de la grilla; en manual, la fecha/hora escrita.
  const usesManualDatetime = rsManualMode || !appointment.closer_id || rsHasCalendly === false
  const startTimeToSend = usesManualDatetime
    ? rsManualDatetime
      ? new Date(rsManualDatetime).toISOString()
      : ''
    : rsSelectedSlot
  const canSubmitReschedule = !rescheduling && Boolean(startTimeToSend)

  const submitReschedule = async () => {
    if (!startTimeToSend) {
      toast.error(usesManualDatetime ? 'Indica la nueva fecha y hora' : 'Elige un hueco disponible en el calendario')
      return
    }
    setRescheduling(true)
    const postReschedule = async (manualOnly: boolean) => {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: appointment.id,
          startTime: startTimeToSend,
          durationMinutes: appointment.duration_minutes || undefined,
          timezone: rsContactTimezone,
          manualOnly,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo reprogramar')
      return data
    }
    // Si el closer tiene Calendly, SIEMPRE se intenta mover allí también (una hora manual
    // permite solapar con otra agenda; Calendly decide si ese hueco se puede crear y, si lo
    // crea, el evento se mueve también en Google Calendar). Solo si Calendly lo rechaza se
    // cae a «solo plataforma» y se avisa.
    const manualOnlyInicial = !appointment.closer_id || rsHasCalendly === false
    try {
      let data
      let soloPlataforma = manualOnlyInicial
      try {
        data = await postReschedule(manualOnlyInicial)
      } catch (calendlyErr) {
        if (manualOnlyInicial) throw calendlyErr
        data = await postReschedule(true)
        soloPlataforma = true
        toast.warning('Agenda movida solo en la plataforma', {
          description: `Calendly rechazó el cambio (${calendlyErr instanceof Error ? calendlyErr.message : 'motivo desconocido'}). Muévela también a mano en Google Calendar si hace falta.`,
        })
      }
      if (!soloPlataforma) {
        if (data?.calendlyCanceled === false) {
          toast.warning('Agenda reprogramada, pero el evento antiguo sigue en Calendly/Google Calendar', {
            description:
              'No se pudo cancelar el evento anterior automáticamente. Bórralo a mano para evitar un duplicado.',
          })
        } else {
          toast.success('Agenda reprogramada')
        }
      }
      onRescheduled?.(appointment.id, {
        appointment_datetime: startTimeToSend,
        duration_minutes: appointment.duration_minutes || 30,
      })
      onStatusChange?.(appointment.id, 'scheduled')
      setShowReschedule(false)
      resetRescheduleForm()
    } catch (err) {
      toast.error('No se pudo reprogramar', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setRescheduling(false)
    }
  }

  // `silent`: guardado automático al salir del campo. Sin confeti ni «deshacer»: es una red de seguridad
  // para que lo escrito no se pierda al cerrar la agenda sin pulsar Guardar.
  const saveNote = async (silent = false) => {
    if (savingNote) return
    setSavingNote(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: appointment.id,
          patch: { notes: notes.trim(), recording_url: recordingUrl.trim() },
        }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo guardar')
      // Lo guardado es lo recortado: se refleja en los campos y en la lista del padre para que `dirty`
      // vuelva a false y la agenda reabierta enseñe las notas.
      // Solo se reemplaza si el campo sigue igual que lo enviado: si el closer siguió escribiendo mientras
      // viajaba la petición, no se le pisa lo nuevo con el texto viejo recortado.
      const enviadoNotas = notes
      const enviadoUrl = recordingUrl
      setNotes((actual) => (actual === enviadoNotas ? enviadoNotas.trim() : actual))
      setRecordingUrl((actual) => (actual === enviadoUrl ? enviadoUrl.trim() : actual))
      onFieldsSaved?.(appointment.id, {
        notes: notes.trim() || null,
        recording_url: recordingUrl.trim() || null,
      })
      if (silent) {
        toast.success('Notas guardadas')
        return
      }
      fireConfetti()
      toast.success('¡Guardado! 🎉', {
        description: cheerMessage(currentUserName),
        action: data?.updatedAt
          ? {
              label: 'Deshacer',
              onClick: async () => {
                const undoRes = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    appointmentId: appointment.id,
                    expectedUpdatedAt: data.updatedAt,
                    patch: {
                      notes: appointment.notes ?? '',
                      recording_url: appointment.recording_url ?? '',
                    },
                  }),
                })
                const undoData = await undoRes.json().catch(() => ({}))
                if (!undoRes.ok) {
                  toast.error('No se pudo deshacer', { description: undoData?.error })
                  return
                }
                setNotes(appointment.notes ?? '')
                setRecordingUrl(appointment.recording_url ?? '')
                onFieldsSaved?.(appointment.id, {
                  notes: appointment.notes ?? null,
                  recording_url: appointment.recording_url ?? null,
                })
                toast.success('Cambio deshecho')
              },
            }
          : undefined,
      })
    } catch (err) {
      toast.error('No se pudo guardar', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSavingNote(false)
    }
  }

  const handleStatusChange = async (newStatus: string) => {
    setUpdating(true)
    // Vía endpoint server-side: la RLS de appointments solo deja UPDATE a admin/director; el endpoint
    // (service role) permite además que el setter/closer gestione SUS propias agendas.
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appointment.id, status: newStatus }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo actualizar')
      // Celebra los resultados positivos (se presentó / completada) con confeti + ánimo.
      if (newStatus === 'show' || newStatus === 'completed') {
        fireConfetti()
        toast.success('¡Estado actualizado! 🎉', { description: cheerMessage(currentUserName) })
      } else {
        toast.success('Estado actualizado')
      }
      onStatusChange?.(appointment.id, newStatus as AppointmentStatus)
      if (data && 'followup_stage' in data) {
        onFieldsSaved?.(appointment.id, {
          followup_stage: (data.followup_stage ?? null) as AppointmentWithRelations['followup_stage'],
        })
      }
    } catch (err) {
      toast.error('Error al actualizar el estado', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setUpdating(false)
    }
  }

  const handleCloserChange = async (value: string) => {
    const newCloserId = value === '__none__' ? null : value
    if (newCloserId === (appointment.closer_id ?? null)) {
      setEditingCloser(false)
      return
    }
    setCloserSaving(true)
    try {
      const r = await reasignarCloserApi(tenant, appointment.id, newCloserId)
      if (r.cancelado) return
      const newCloser = newCloserId ? (closers?.find((c) => c.id === newCloserId) ?? null) : null
      toast.success(
        r.sincronizado === 'ghl'
          ? 'Closer reasignado en la app y en GHL'
          : r.sincronizado === 'calendly'
            ? 'Closer reasignado: cita nueva en su calendario y anterior cancelada'
            : 'Closer reasignado',
        { description: r.aviso ?? undefined }
      )
      onCloserChanged?.(appointment.id, newCloser)
    } catch (err) {
      toast.error('No se pudo reasignar el closer', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setCloserSaving(false)
      setEditingCloser(false)
    }
  }

  const handleSetterChange = async (value: string) => {
    const newSetterId = value === '__none__' ? null : value
    if (newSetterId === (appointment.setter_id ?? null)) {
      setEditingSetter(false)
      return
    }
    setSetterSaving(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reassign-setter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appointment.id, setterId: newSetterId }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo reasignar el setter')
      const newSetter = newSetterId ? (setters?.find((s) => s.id === newSetterId) ?? null) : null
      toast.success('Setter reasignado')
      onSetterChanged?.(appointment.id, newSetter)
    } catch (err) {
      toast.error('No se pudo reasignar el setter', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSetterSaving(false)
      setEditingSetter(false)
    }
  }

  const handleFollowUpToggle = async () => {
    const next = !appointment.needs_followup
    setUpdatingFollowUp(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/follow-up`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appointment.id, needsFollowup: next }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo actualizar')
      toast.success(next ? 'Marcada en seguimiento' : 'Seguimiento quitado')
      onFollowUpChange?.(
        appointment.id,
        next,
        (data?.followup_stage ?? appointment.followup_stage ?? null) as AppointmentWithRelations['followup_stage']
      )
    } catch (err) {
      toast.error('Error al actualizar seguimiento', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setUpdatingFollowUp(false)
    }
  }

  const analyzeCall = async () => {
    const sourceUrl = driveUrl.trim() || recordingUrl.trim()
    if (!sourceUrl && !transcriptText.trim()) {
      toast.error('Añade un enlace de grabación o una transcripción para analizar')
      return
    }
    setAnalyzing(true)
    try {
      if (recordingUrl.trim() && recordingUrl.trim() !== (appointment.recording_url ?? '')) {
        const saveRecording = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId: appointment.id, patch: { recording_url: recordingUrl.trim() } }),
        })
        const recordingData = await saveRecording.json()
        if (!saveRecording.ok || recordingData?.error) {
          throw new Error(recordingData?.error || 'No se pudo guardar el enlace de grabación')
        }
        onFieldsSaved?.(appointment.id, { recording_url: recordingUrl.trim() })
      }
      // Con enlace de Drive (y sin transcripción pegada) → se procesa en segundo plano
      // (el worker soporta cualquier duración). La app solo lo encola.
      if (sourceUrl && !transcriptText.trim()) {
        const res = await fetch(`/api/${tenant}/evergreen/ai/queue-call`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appointmentId: appointment.id,
            driveUrl: sourceUrl,
            recordingUrl: recordingUrl.trim() || undefined,
          }),
        })
        const data = await res.json()
        if (!res.ok || !data.ok) throw new Error(data?.error || 'No se pudo encolar')
        toast.success('Grabación en cola de transcripción', {
          description: 'Se está procesando en segundo plano. Aparecerá en «Análisis IA» en unos minutos.',
        })
        setAnalyzing(false)
        return
      }
      // Transcripción pegada → análisis inmediato
      const res = await fetch(`/api/${tenant}/evergreen/ai/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: appointment.id,
          transcript: transcriptText.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        throw new Error(data?.error || 'No se pudo analizar la llamada')
      }
      if (data.transcript) setTranscriptText(data.transcript)
      setAiResult({
        call_score: data.analysis?.call_score ?? null,
        lead_score: data.analysis?.lead_score ?? null,
        suggested_stage: data.analysis?.suggested_stage ?? null,
        summary: data.analysis?.summary ?? null,
        objections: data.analysis?.objections ?? [],
        next_steps: data.analysis?.next_steps ?? [],
        tasksCreated: data.tasksCreated ?? 0,
      })
      toast.success('Llamada analizada correctamente')
    } catch (err) {
      toast.error('Error al analizar la llamada', {
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo',
      })
    } finally {
      setAnalyzing(false)
    }
  }

  const saveTranscriptFields = async () => {
    if (lecturaTranscripcion !== 'lista') return
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: appointment.id,
          patch: { transcript_drive_url: driveUrl.trim(), transcript: transcriptText.trim() },
        }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo guardar')
      onFieldsSaved?.(appointment.id, {
        transcript: transcriptText.trim() || null,
        transcript_drive_url: driveUrl.trim() || null,
      })
      toast.success('Guardado')
    } catch (err) {
      toast.error('No se pudo guardar', { description: err instanceof Error ? err.message : undefined })
    }
  }

  const handleCancelAppointment = async () => {
    if (!window.confirm('¿Seguro que quieres cancelar esta agenda?')) return
    const reason = window.prompt('Motivo de la cancelación (opcional):') ?? ''
    setCancelling(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appointment.id, reason: reason.trim() || undefined }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo cancelar la agenda')
      toast.success('Agenda cancelada')
      onStatusChange?.(appointment.id, 'cancelled_admin')
      onCancelled?.(appointment.id)
    } catch (err) {
      toast.error('Error al cancelar la agenda', {
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo',
      })
    } finally {
      setCancelling(false)
    }
  }

  // Borrado de duplicados (solo admin). Doble confirmación: es la acción que altera KPIs.
  const handleDeleteAppointment = async () => {
    const who = appointment.contacts?.full_name || 'este contacto'
    if (
      !window.confirm(
        `Vas a BORRAR la agenda de ${who} (${formatDateTime(appointment.appointment_datetime)}).\n\n` +
          'Úsalo solo si está duplicada: dejará de contar en los KPIs. Se guarda una copia por si hay que recuperarla.\n\n¿Continuar?'
      )
    )
      return
    const reason = window.prompt('Motivo (opcional, queda en el registro):') ?? ''
    setDeleting(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appointment.id, reason: reason.trim() || undefined }),
      })
      const data = await res.json()
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo borrar la agenda')
      toast.success('Agenda borrada. Ya no cuenta en los KPIs.')
      onDeleted?.(appointment.id)
    } catch (err) {
      toast.error('No se pudo borrar la agenda', {
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo',
      })
    } finally {
      setDeleting(false)
    }
  }

  const qualification = appointment.qualification as Qualification | null
  // LA COLUMNA `qualification` ESTÁ VACÍA EN LA PRÁCTICA: 0 de 559 citas en producción. Las respuestas
  // del formulario viven en `raw_payload` (473 de 559), que es lo que manda el proveedor. Por eso esta
  // sección no aparecía nunca: leía la columna estructurada que nadie rellena, y la persona tenía que
  // desplegar el JSON crudo para ver lo que el lead había contestado.
  //
  // Se leen las del payload y se suman las de la columna, por si algún día se rellena.
  const respuestasDelPayload = extraerRespuestas(appointment.raw_payload, appointment.external_source)
  const qualificationEntries = getQualificationEntries(qualification)
  // TODAS, sin elegir ni interpretar: quien llama sabe qué mirar. Si una pregunta está en los dos sitios, sale una vez.
  const entradasFormulario = [
    ...respuestasDelPayload.map((r) => ({ label: r.pregunta, value: r.respuesta })),
    ...qualificationEntries.filter((e) => !respuestasDelPayload.some((r) => r.pregunta === e.label)),
  ]

  // El veredicto de cualificación de MARKETING, con sus motivos. Es el que entra en el CPQBC, así que
  // enseñarlo aquí permite que quien llama vea lo mismo que cuenta el panel —y lo discuta si se equivoca.
  const veredicto = respuestasDelPayload.length > 0 ? evaluarCualificacion(respuestasDelPayload) : null
  const leadScore = respuestasDelPayload.length > 0 ? evaluarLeadScore(respuestasDelPayload) : null

  const isCancelled = CANCELLED_STATUSES.includes(appointment.status)

  const senalMeta = esSenalMeta(appointment.utm_source)
  const utmDeMeta = (v: string | null | undefined) => (senalMeta ? utmLegible(v) : null)

  const telefono = appointment.contacts?.phone?.replace(/[^\d+]/g, '') || null
  const instagram = appointment.contacts?.instagram?.trim().replace(/^@/, '') || null
  const viasDeContacto = [
    { label: 'Teléfono', texto: appointment.contacts?.phone, href: telefono && `tel:${telefono}` },
    {
      label: 'Email',
      texto: appointment.contacts?.email,
      href: appointment.contacts?.email && `mailto:${appointment.contacts.email}`,
    },
    {
      label: 'Instagram',
      texto: appointment.contacts?.instagram,
      href: instagram && /^[\w.]+$/.test(instagram) ? `https://instagram.com/${instagram}` : null,
    },
  ].filter((v) => v.texto)
  const filasOrigen = [
    { label: 'Procedencia', value: displayedLeadOrigin.detail },
    {
      label: 'Campaña',
      value:
        metaAttribution?.campaign.name ??
        utmDeMeta(appointment.utm_campaign) ??
        (metaAttribution?.campaign.externalId ? 'Campaña no identificada' : null),
    },
    {
      label: 'Conjunto',
      value:
        metaAttribution?.adSet.name ??
        utmDeMeta(appointment.utm_term) ??
        (metaAttribution?.adSet.externalId ? 'Conjunto sin nombre' : null),
    },
    {
      label: 'Anuncio',
      value:
        metaAttribution?.ad.name ??
        utmDeMeta(appointment.utm_content) ??
        (metaAttribution?.ad.externalId ? 'Anuncio sin nombre' : null),
    },
  ]
  const filasTecnicas = [
    { label: 'Campaign ID', value: metaAttribution?.campaign.externalId },
    { label: 'Ad Set ID', value: metaAttribution?.adSet.externalId },
    { label: 'Ad ID', value: metaAttribution?.ad.externalId },
    { label: 'Fuente', value: appointment.source },
    { label: 'Pipeline', value: appointment.pipeline_name },
    { label: 'Etapa Pipeline', value: appointment.pipeline_stage },
    { label: 'Calendario', value: appointment.calendar_name },
    { label: 'UTM Source', value: appointment.utm_source },
    { label: 'UTM Medium', value: appointment.utm_medium },
    { label: 'UTM Campaign', value: appointment.utm_campaign },
    { label: 'UTM Content', value: appointment.utm_content },
    { label: 'UTM Term', value: appointment.utm_term },
    { label: 'Creado', value: formatDate(appointment.created_at) },
  ]
  const hayMenu = !isCancelled || !!appointment.reschedule_url || canChangeStatus || !!canDelete

  // CADA MOMENTO, SU PESTAÑA (ficha C-19): antes de la llamada se prepara; desde su hora se marca el resultado.
  const yaTocaba =
    !isCancelled &&
    (!['scheduled', 'confirmed', 'rescheduled'].includes(appointment.status) ||
      new Date(appointment.appointment_datetime).getTime() <= Date.now())
  const [pestana, setPestana] = useState<string>(yaTocaba ? 'resultado' : 'preparar')
  const [menuAbierto, setMenuAbierto] = useState(false)
  const [cambiandoEstado, setCambiandoEstado] = useState(false)
  const [anotandoLlamada, setAnotandoLlamada] = useState(false)
  const enMenu = (accion: () => void) => () => {
    setMenuAbierto(false)
    accion()
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm">
            <span className="font-medium text-foreground">{fechaDeCita(appointment.appointment_datetime)}</span>
            <span className="text-muted-foreground"> · {appointment.closer?.full_name ?? 'Sin closer'}</span>
          </p>
          <Badge className={`shrink-0 border px-2 py-1 text-xs ${STATUS_COLORS[appointment.status]}`}>
            {STATUS_LABELS[appointment.status]}
          </Badge>
        </div>
        {isNoShow(appointment.rescheduled_from_status) && (
          <Badge className="border px-2 py-1 text-xs bg-red-500/10 text-red-400 border-red-500/30">
            Reagendar / No se presentó
          </Badge>
        )}
        {appointment.rescheduled_from_status === 'show' && (
          <Badge className="border px-2 py-1 text-xs bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
            Reagenda / Show
          </Badge>
        )}

        {/* Lo de cada día, a la vista. Lo poco frecuente y lo que no tiene vuelta atrás, en el menú. */}
        <div className="flex flex-wrap items-center gap-2">
          {appointment.meeting_url ? (
            <Button asChild size="sm" variant={yaTocaba ? 'outline' : 'default'}>
              <a href={appointment.meeting_url} target="_blank" rel="noopener noreferrer">
                <Video className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Unirse
              </a>
            </Button>
          ) : null}
          {canChangeStatus && !yaTocaba && !isCancelled && (
            <Button
              size="sm"
              variant={appointment.status === 'confirmed' ? 'secondary' : 'outline'}
              onClick={() => void handleStatusChange('confirmed')}
              disabled={updating || appointment.status === 'confirmed'}
              aria-pressed={appointment.status === 'confirmed'}
            >
              <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Confirmada
            </Button>
          )}
          {telefono && (
            <Button asChild size="sm" variant="outline">
              <a href={`tel:${telefono}`}>
                <Phone className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Llamar
              </a>
            </Button>
          )}
          {hayMenu && (
            <Popover open={menuAbierto} onOpenChange={setMenuAbierto}>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" aria-label="Más acciones">
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-60 border-border bg-card p-1">
                {!isCancelled && (
                  <button type="button" className={OPCION} onClick={enMenu(() => setShowReschedule(true))}>
                    Reprogramar
                  </button>
                )}
                {appointment.reschedule_url && (
                  <a
                    href={appointment.reschedule_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={OPCION}
                    onClick={() => setMenuAbierto(false)}
                  >
                    Reprogramar en Calendly ↗
                  </a>
                )}
                {canChangeStatus && (
                  <>
                    <button type="button" className={OPCION} onClick={enMenu(() => setCambiandoEstado(true))}>
                      Cambiar estado
                    </button>
                    <button
                      type="button"
                      className={OPCION}
                      disabled={updatingFollowUp}
                      onClick={enMenu(() => void handleFollowUpToggle())}
                    >
                      {appointment.needs_followup ? 'Quitar de seguimiento' : 'Marcar en seguimiento'}
                    </button>
                  </>
                )}
                {!isCancelled && (
                  <button
                    type="button"
                    className={`${OPCION} text-red-400`}
                    disabled={cancelling}
                    onClick={enMenu(() => void handleCancelAppointment())}
                  >
                    Cancelar agenda
                  </button>
                )}
                {/* Solo admin: borrar duplicados para que no cuenten en los KPIs. */}
                {canDelete && (
                  <button
                    type="button"
                    className={`${OPCION} text-red-400`}
                    disabled={deleting}
                    title="Borrar la agenda de la plataforma (solo si está duplicada)"
                    onClick={enMenu(() => void handleDeleteAppointment())}
                  >
                    Borrar duplicada
                  </button>
                )}
              </PopoverContent>
            </Popover>
          )}
          {(cancelling || deleting || updatingFollowUp) && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Guardando" />
          )}
        </div>
      </div>

      {canChangeStatus && cambiandoEstado && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3">
          <Select value={appointment.status} onValueChange={handleStatusChange} disabled={updating}>
            <SelectTrigger aria-label="Estado de la agenda" className="h-9 flex-1 bg-muted border-border text-sm">
              <SelectValue placeholder="Cambiar estado" />
            </SelectTrigger>
            <SelectContent className="bg-card border-border">
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value} className="text-foreground">
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => setCambiandoEstado(false)}>
            Cerrar
          </Button>
        </div>
      )}

      {/* Aviso discreto: sin meeting_url pero enlazada a Calendly */}
      {!appointment.meeting_url && appointment.external_source === 'calendly' && !isCancelled && (
        <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
          Falta conectar Calendly/ubicación Meet del closer. En cuanto Calendly confirme la reunión, el enlace aparecerá
          aquí automáticamente.
        </p>
      )}

      {/* Panel de reprogramación: día + huecos reales de Calendly del closer (o manual) */}
      {showReschedule && (
        <div className="border border-border rounded-lg p-3 space-y-3 bg-muted/40">
          <p className="text-sm font-medium text-foreground">Reprogramar agenda</p>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              Zona horaria del contacto (esta es la que verá el lead en la confirmación de Calendly, no la tuya)
            </p>
            <select value={rsContactTimezone} onChange={(e) => setRsContactTimezone(e.target.value)} className={cls}>
              {!TIMEZONE_OPTIONS.some((o) => o.value === rsContactTimezone) && (
                <option value={rsContactTimezone}>{rsContactTimezone}</option>
              )}
              {TIMEZONE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {/* Modo manual: solo cuando hay closer (sin closer ya es siempre manual). Útil para
              reprogramar agendas ya pasadas, que Calendly no permite reprogramar. */}
          {appointment.closer_id && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={rsManualMode}
                onChange={(e) => {
                  setRsManualMode(e.target.checked)
                  setRsSelectedSlot('')
                }}
                className="accent-brand-500"
              />
              Elegir otra hora manualmente (permite solapar con otra agenda)
            </label>
          )}

          {!appointment.closer_id || rsManualMode ? (
            <div className="space-y-2">
              <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                {rsManualMode
                  ? 'Elige la nueva hora aunque coincida con otra agenda. Si el closer tiene Calendly, se intentará mover también allí (y en Google Calendar); si Calendly no permite ese hueco, se moverá solo en la plataforma y se te avisará. En ese caso avisa al lead tú manualmente.'
                  : 'Sin closer asignado: elige la nueva fecha y hora manualmente. No hay Calendly ni Google Calendar que actualizar; avísale tú manualmente si hace falta.'}
              </p>
              <input
                type="datetime-local"
                value={rsManualDatetime}
                onChange={(e) => setRsManualDatetime(e.target.value)}
                className={cls}
              />
            </div>
          ) : (
            <>
              <CalendarPopover value={rsDate} onChange={setRsDate} placeholder="Elige un día" />
              {!rsDate && (
                <p className="text-xs text-muted-foreground">
                  Elige un día para ver los huecos disponibles del closer.
                </p>
              )}
              {rsDate && rsSlotsLoading && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Cargando huecos de Calendly…
                </div>
              )}
              {rsDate && !rsSlotsLoading && rsHasCalendly === false && (
                <div className="space-y-2">
                  <p className="text-xs text-amber-400">
                    {rsMsg || 'Este closer no tiene Calendly.'} Elige la hora manualmente.
                  </p>
                  <input
                    type="datetime-local"
                    value={rsManualDatetime}
                    onChange={(e) => setRsManualDatetime(e.target.value)}
                    className={cls}
                  />
                </div>
              )}
              {rsDate && !rsSlotsLoading && rsMsg && rsHasCalendly === null && (
                <p className="text-xs text-red-400">{rsMsg}</p>
              )}
              {rsDate &&
                !rsSlotsLoading &&
                rsHasCalendly === true &&
                (rsSlots.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No hay huecos disponibles ese día. Prueba otra fecha.</p>
                ) : (
                  <div className="grid grid-cols-4 gap-2 max-h-40 overflow-y-auto">
                    {rsSlots.map((s) => {
                      const label = new Date(s.start_time).toLocaleTimeString('es-ES', {
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: userTimezone,
                      })
                      const active = rsSelectedSlot === s.start_time
                      return (
                        <button
                          key={s.start_time}
                          type="button"
                          onClick={() => setRsSelectedSlot(s.start_time)}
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
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setShowReschedule(false)
                resetRescheduleForm()
              }}
              disabled={rescheduling}
            >
              Cancelar
            </Button>
            <Button size="sm" onClick={submitReschedule} disabled={!canSubmitReschedule}>
              {rescheduling ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Reprogramando…
                </>
              ) : (
                'Confirmar nueva hora'
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Las tres quedan montadas (`forceMount`): cambiar de pestaña no pierde lo marcado ni lo escrito. */}
      <Tabs value={pestana} onValueChange={setPestana}>
        <TabsList className="h-auto w-full justify-start gap-1 rounded-none border-b border-border bg-transparent p-0">
          {PESTANAS.map((p) => (
            <TabsTrigger
              key={p.id}
              value={p.id}
              className="-mb-px rounded-none border-b-2 border-transparent px-3 py-2 text-sm data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none focus-visible:bg-muted focus-visible:shadow-none! focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:rounded-none!"
            >
              {p.nombre}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="preparar" forceMount className={PANEL}>
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className={TITULO}>Contacto</h3>
              {appointment.contact_id && (
                <a
                  href={`/${tenant}/crm/contactos/${appointment.contact_id}`}
                  className="rounded-sm text-xs text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  Abrir ficha
                </a>
              )}
            </div>
            {viasDeContacto.length > 0 ? (
              <dl className="space-y-3">
                {viasDeContacto.map((v) => (
                  <div key={v.label} className="flex justify-between gap-4 text-sm">
                    <dt className="shrink-0 text-muted-foreground">{v.label}</dt>
                    <dd className="min-w-0 break-words text-right text-foreground">
                      {v.href ? (
                        <a
                          href={v.href}
                          {...(v.label === 'Instagram' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                          className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                        >
                          {v.texto}
                        </a>
                      ) : (
                        v.texto
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">Sin teléfono, email ni Instagram.</p>
            )}
          </section>

          <section className="space-y-3 border-t border-border pt-4">
            <h3 className={TITULO}>Respuestas del formulario</h3>
            {entradasFormulario.length > 0 ? (
              <dl className="space-y-3">
                {entradasFormulario.map((entry, i) => (
                  <div key={i} className="space-y-0.5">
                    <dt className="text-xs text-muted-foreground">{entry.label}</dt>
                    <dd className="whitespace-pre-wrap break-words text-sm text-foreground">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">Esta reserva no trae respuestas.</p>
            )}
          </section>

          {/* Historial de llamadas: todo el contacto (no solo esta agenda), para tener el contexto
              completo antes de llamar. */}
          {appointment.contact_id && (
            <section className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className={TITULO}>Llamadas anteriores</h3>
                {!anotandoLlamada && (
                  <Button size="sm" variant="ghost" onClick={() => setAnotandoLlamada(true)}>
                    Registrar llamada
                  </Button>
                )}
              </div>
              {anotandoLlamada && (
                <>
                  <div className="space-y-2">
                    <Select value={newActivityResult} onValueChange={setNewActivityResult}>
                      <SelectTrigger className="w-full h-8 bg-muted border-border text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        {RESULTADOS_INTENTO.map((o) => (
                          <SelectItem key={o.value} value={o.value} className="text-foreground">
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex justify-end">
                      <Button size="sm" onClick={submitActivity} disabled={postingActivity}>
                        {postingActivity ? 'Guardando…' : 'Registrar llamada'}
                      </Button>
                    </div>
                  </div>
                  {notes.trim() && (
                    <p className="text-xs text-muted-foreground">Se guardará con las notas de esta agenda.</p>
                  )}
                </>
              )}
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {loadingActivities && (
                  <p className="text-xs text-muted-foreground flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cargando historial…
                  </p>
                )}
                {!loadingActivities && activities.length === 0 && (
                  <p className="text-xs text-muted-foreground">Sin llamadas registradas todavía.</p>
                )}
                {activities.map((a) => (
                  <div key={a.id} className="border border-border rounded-lg p-2.5 bg-muted/30">
                    <div className="flex items-center justify-between gap-2">
                      <Badge className="border text-xs bg-brand-500/20 text-brand-400 border-brand-500/30">
                        {a.result ? etiquetaResultado(a.result) : etiquetaCanal(a.type)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(a.created_at)} · {a.author}
                      </span>
                    </div>
                    {a.notes && <p className="text-sm text-foreground mt-1.5">{a.notes}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}
        </TabsContent>

        <TabsContent value="resultado" forceMount className={PANEL}>
          {/* MARCADO DEL RESULTADO. Va arriba, antes de las acciones y de los datos del contacto, porque es
          lo que hay que rellenar al colgar: si estuviera al final del panel, no se rellenaría. De aquí
          salen Show Rate, Pitch Rate, Close Rate y BAMFAM; por eso lo ven los mismos que pueden
          cambiar el estado de la cita — es la misma autoridad sobre el mismo dato. */}
          {canChangeStatus && (
            <MarcadoRapido
              tenant={tenant}
              cita={appointment}
              onReagendar={() => setShowReschedule(true)}
              onMarcado={(id, cambios) => {
                // El padre mantiene la fila de la tabla; se le avisa con lo que de verdad ha cambiado en
                // vez de obligarle a recargar la lista entera.
                if (cambios.status) onStatusChange?.(id, cambios.status as AppointmentStatus)
                if (typeof cambios.needs_followup === 'boolean') onFollowUpChange?.(id, cambios.needs_followup)
                if ('result' in cambios)
                  onFieldsSaved?.(id, { result: (cambios.result as string | null | undefined) ?? null })
              }}
            />
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className={TITULO}>
                <label htmlFor={`notas-${appointment.id}`}>Notas</label>
              </h3>
              {dirty || savingNote ? (
                <Button size="sm" variant="ghost" onClick={() => saveNote()} disabled={savingNote}>
                  {savingNote ? 'Guardando…' : 'Guardar'}
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Se guardan solas</span>
              )}
            </div>
            <textarea
              id={`notas-${appointment.id}`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (dirty && !savingNote) void saveNote(true)
              }}
              rows={3}
              placeholder="Objeciones, próximos pasos, contexto…"
              className="w-full bg-muted border border-border rounded-lg p-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus:border-brand-500 resize-y"
            />
          </section>

          <details className={PLIEGUE} open={!!aiResult || undefined}>
            <summary className={RESUMEN}>
              <span className="flex items-center gap-2">
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
                Grabación, transcripción y análisis con IA
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {aiResult
                  ? 'Analizada'
                  : appointment.recording_url || transcriptText.trim()
                    ? 'Sin analizar'
                    : 'Sin añadir'}
              </span>
            </summary>
            <div className="space-y-4 pt-3">
              {/* URL de grabación */}
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Enlace de grabación</label>
                <input
                  type="url"
                  value={recordingUrl}
                  onChange={(e) => setRecordingUrl(e.target.value)}
                  onBlur={() => {
                    if (dirty && !savingNote) void saveNote(true)
                  }}
                  aria-label="Enlace externo de grabación"
                  placeholder="https://… (Drive, Zoom, Meet, Fathom)"
                  className="w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus:border-brand-500"
                />
                {appointment.recording_url && (
                  <a
                    href={appointment.recording_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-brand-400 hover:text-brand-300 mt-1 inline-block"
                  >
                    Abrir grabación ↗
                  </a>
                )}
              </div>

              {/* Transcripción (pegar manualmente) */}
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Transcripción (opcional)
                </label>
                <textarea
                  value={transcriptText}
                  onChange={(e) => setTranscriptText(e.target.value)}
                  onBlur={saveTranscriptFields}
                  disabled={lecturaTranscripcion !== 'lista'}
                  aria-label="Transcripción"
                  rows={4}
                  placeholder={
                    lecturaTranscripcion === 'leyendo' ? 'Cargando…' : 'Pega la transcripción si ya la tienes…'
                  }
                  className="w-full bg-muted border border-border rounded-lg p-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus:border-brand-500 resize-y"
                />
              </div>

              {lecturaTranscripcion === 'fallo' && (
                <p className="text-xs text-red-400" role="alert">
                  No se pudo leer la transcripción.{' '}
                  <button type="button" className="underline" onClick={() => setLecturaTranscripcion('leyendo')}>
                    Reintentar
                  </button>
                </p>
              )}

              <div className="flex justify-end">
                <Button size="sm" onClick={analyzeCall} disabled={analyzing || lecturaTranscripcion !== 'lista'}>
                  {analyzing ? 'Analizando…' : 'Analizar con IA'}
                </Button>
              </div>
              {aiResult && (
                <div className="bg-muted/50 border border-border rounded-lg p-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Valoración de la llamada</p>
                      <p className="text-lg font-semibold text-brand-400">
                        {aiResult.call_score !== null ? `${aiResult.call_score}/10` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Valoración del lead</p>
                      <p className="text-lg font-semibold text-brand-400">
                        {aiResult.lead_score !== null ? `${aiResult.lead_score}/10` : '—'}
                      </p>
                    </div>
                  </div>

                  {aiResult.suggested_stage && (
                    <div>
                      <p className="text-xs text-muted-foreground">Etapa sugerida</p>
                      <Badge className="border text-xs bg-brand-500/20 text-brand-400 border-brand-500/30 mt-1">
                        {aiResult.suggested_stage}
                      </Badge>
                    </div>
                  )}

                  {aiResult.summary && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Resumen</p>
                      <p className="text-sm text-foreground">{aiResult.summary}</p>
                    </div>
                  )}

                  {aiResult.objections.length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Objeciones</p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {aiResult.objections.map((o, i) => (
                          <li key={i} className="text-sm text-foreground">
                            {o}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiResult.next_steps.length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Próximos pasos</p>
                      <ul className="list-disc list-inside space-y-0.5">
                        {aiResult.next_steps.map((s, i) => (
                          <li key={i} className="text-sm text-foreground">
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {aiResult.tasksCreated > 0 && (
                    <p className="text-xs text-emerald-400">
                      Se han creado {aiResult.tasksCreated} tareas asignadas al comercial.
                    </p>
                  )}
                </div>
              )}
            </div>
          </details>
        </TabsContent>

        <TabsContent value="datos" forceMount className={PANEL}>
          <section className="space-y-3">
            <h3 className={TITULO}>Equipo</h3>
            <dl className="space-y-3">
              <div className="flex justify-between gap-4">
                <dt className="text-sm text-muted-foreground shrink-0 w-36">Closer</dt>
                <dd className="text-sm text-foreground text-right">
                  {canReassignCloser && editingCloser ? (
                    <Select
                      defaultValue={appointment.closer_id ?? '__none__'}
                      onValueChange={handleCloserChange}
                      disabled={closerSaving}
                      onOpenChange={(open) => {
                        if (!open) setEditingCloser(false)
                      }}
                    >
                      <SelectTrigger className="w-44 h-8 bg-muted border-border text-xs ml-auto">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="__none__" className="text-foreground">
                          — sin closer —
                        </SelectItem>
                        {(closers ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id} className="text-foreground">
                            {c.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : canReassignCloser ? (
                    <button
                      type="button"
                      onClick={() => setEditingCloser(true)}
                      disabled={closerSaving}
                      className="inline-flex items-center gap-1.5 rounded-sm hover:text-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60"
                      title="Cambiar closer"
                    >
                      {closerSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin inline" />
                      ) : (
                        <>
                          {appointment.closer?.full_name ? (
                            appointment.closer.full_name
                          ) : (
                            <span className="text-amber-500">Sin closer</span>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs text-brand-400">
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            {appointment.closer?.full_name ? 'Cambiar' : 'Asignar'}
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    (appointment.closer?.full_name ?? '—')
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-sm text-muted-foreground shrink-0 w-36">Setter</dt>
                <dd className="text-sm text-foreground text-right">
                  {canReassignSetter && editingSetter ? (
                    <Select
                      defaultValue={appointment.setter_id ?? '__none__'}
                      onValueChange={handleSetterChange}
                      disabled={setterSaving}
                      onOpenChange={(open) => {
                        if (!open) setEditingSetter(false)
                      }}
                    >
                      <SelectTrigger className="w-44 h-8 bg-muted border-border text-xs ml-auto">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="__none__" className="text-foreground">
                          — sin setter —
                        </SelectItem>
                        {(setters ?? []).map((s) => (
                          <SelectItem key={s.id} value={s.id} className="text-foreground">
                            {s.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : canReassignSetter ? (
                    <button
                      type="button"
                      onClick={() => setEditingSetter(true)}
                      disabled={setterSaving}
                      className="inline-flex items-center gap-1.5 rounded-sm hover:text-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-60"
                      title="Cambiar setter"
                    >
                      {setterSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin inline" />
                      ) : (
                        <>
                          {appointment.setter?.full_name ? (
                            appointment.setter.full_name
                          ) : (
                            <span className="text-amber-500">Sin setter</span>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs text-brand-400">
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            {appointment.setter?.full_name ? 'Cambiar' : 'Asignar'}
                          </span>
                        </>
                      )}
                    </button>
                  ) : (
                    (appointment.setter?.full_name ?? '—')
                  )}
                </dd>
              </div>
            </dl>
          </section>
          <section className="space-y-3 border-t border-border pt-4">
            <h3 className={TITULO}>De dónde viene</h3>
            <Filas filas={filasOrigen} />
          </section>
          {(veredicto || typeof leadScore?.puntuacion === 'number') && (
            <details className={PLIEGUE}>
              <summary className={RESUMEN}>
                <span className="flex items-center gap-2">
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                  {leadScore?.nivel ? `Por qué es un lead ${leadScore.nivel}` : 'Cualificación del lead'}
                </span>
                {typeof leadScore?.puntuacion === 'number' && (
                  <span className="text-xs text-muted-foreground">{leadScore.puntuacion}/100</span>
                )}
              </summary>
              <div className="pt-3">
                {veredicto && (
                  <div className="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                    <p className="text-foreground">
                      {/* `null` no es "no cualificada": es que el formulario no da para decidirlo. Pintarlo
                      como un "no" metería en el numerario de las no cualificadas a todo el que no contestó. */}
                      Cualificación de marketing:{' '}
                      <span className="font-medium">
                        {veredicto.cualificada === true
                          ? 'sí'
                          : veredicto.cualificada === false
                            ? 'no'
                            : 'no se puede saber con lo que contestó'}
                      </span>
                      <span className="ml-1 text-muted-foreground">(fiabilidad {veredicto.fiabilidad})</span>
                    </p>
                    {veredicto.motivos.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-muted-foreground">
                        {veredicto.motivos.map((m, i) => (
                          <li key={i}>· {m}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {leadScore?.puntuacion !== null && leadScore?.puntuacion !== undefined && (
                  <div className="mb-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium text-foreground">Lead score</p>
                      <span
                        className={
                          leadScore.nivel === 'alto'
                            ? 'font-semibold text-sky-400'
                            : leadScore.nivel === 'medio'
                              ? 'font-semibold text-amber-400'
                              : 'font-semibold text-rose-400'
                        }
                      >
                        {leadScore.puntuacion}/100
                      </span>
                    </div>
                    <p className="mt-0.5 text-muted-foreground">
                      Confianza {leadScore.confianza}; calculado solo con respuestas declaradas, sin IA.
                    </p>
                    <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
                      {leadScore.dimensiones.map((dimension) => (
                        <li key={dimension.clave}>
                          · {dimension.etiqueta}:{' '}
                          {dimension.puntuacion === null ? 'sin dato' : `${dimension.puntuacion}/10`}
                          {' — '}
                          {dimension.motivo}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </details>
          )}
          <details className={PLIEGUE}>
            <summary className={RESUMEN}>
              <span className="flex items-center gap-2">
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden="true"
                />
                Datos técnicos
              </span>
              <span className="text-xs text-muted-foreground">IDs, UTM, calendario, pipeline</span>
            </summary>
            <div className="pt-3">
              <Filas filas={filasTecnicas} />
            </div>
          </details>
        </TabsContent>
      </Tabs>
    </div>
  )
}
