'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Estado, Tabla, type Tono } from '@/components/cobros/tabla'
import { Aviso, Plegado } from '@/components/marketing/graficas'
import type { DataHealthSummary } from '@/lib/types/tracking'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { formatDate, formatDateTime, formatNumber, formatPercent } from '@/lib/utils'
import type { SaludWebhook } from '@/lib/data-health/webhooks'

type EventRow = {
  id: string
  event_id: string
  event_name: string
  source: string
  occurred_at: string
  received_at: string
  processing_status: string
  rejection_reason: string | null
}

type DeliveryRow = {
  id: string
  destination: string
  status: string
  http_status: number | null
  latency_ms: number | null
  attempt_number: number
  last_error: string | null
  next_retry_at: string | null
  created_at: string
}
type DuplicateContact = { id: string; full_name: string | null; email: string | null; phone: string | null }
type DuplicateContactGroup = { key: string; primaryId: string; duplicateIds: string[]; contacts: DuplicateContact[] }
type DuplicateAppointmentGroup = { key: string; keepId: string; duplicateIds: string[] }
type SaludConector = {
  provider: string
  label: string
  comoEntra: string
  credenciales: { completas: boolean; faltan: string[] }
  webhook: { faltan: string[] }
  ultima: {
    job: string
    estado: string
    empezoEn: string
    duracionMs: number | null
    filasEscritas: number | null
  } | null
  incidencia: { mensaje: string; codigo: string | null; seReintentaSolo: boolean; job: string; cuando: string } | null
  cursor: { soportado: boolean; motivo: string }
  estado: 'al_dia' | 'en_curso' | 'fallando' | 'sin_credenciales' | 'nunca_ejecutada' | 'atrasado' | 'sin_filas'
  aviso?: string | null
}

type OperationalHealth = {
  conectores?: SaludConector[]
  conectoresPendientes?: string[]
  totals: { contacts: number; appointments: number }
  sources: Array<{
    id: string
    label: string
    configured: boolean
    records: number
    lastSeen: string | null
    status: 'connected' | 'needs_attention' | 'not_configured'
  }>
  integrity: {
    duplicateEmails: number
    duplicatePhones: number
    duplicateExternalAppointments: number
    duplicateContactTimes: number
    appointmentsWithoutContact: number
    leadChannelGaps: number
    salesWithoutSetter: number | null
  }
  saludWebhookGhl?: SaludWebhook
  saludWebhooksEntrantes?: Array<SaludWebhook & { proveedor: 'calendly' | 'stripe' }>
}

const EMPTY: DataHealthSummary = {
  events: 0,
  matched: 0,
  pending: 0,
  rejected: 0,
  identityReview: 0,
  deliveryAttempts: 0,
  accepted: 0,
  failed: 0,
  lastReceivedAt: null,
}

const ESTADO_EVENTO: Record<string, { texto: string; tono: Tono }> = {
  processed: { texto: 'Guardado', tono: 'verde' },
  matched: { texto: 'Persona encontrada', tono: 'verde' },
  accepted: { texto: 'Aceptado', tono: 'verde' },
  received: { texto: 'Recibido', tono: 'marca' },
  pending: { texto: 'Pendiente', tono: 'ambar' },
  retrying: { texto: 'Reintentando', tono: 'ambar' },
  rejected: { texto: 'Rechazado', tono: 'rojo' },
  failed: { texto: 'Ha fallado', tono: 'rojo' },
  deduplicated: { texto: 'Repetido', tono: 'gris' },
}

function EstadoEvento({ estado }: { estado: string }) {
  const e = ESTADO_EVENTO[estado] ?? { texto: estado, tono: 'gris' as const }
  return <Estado tono={e.tono}>{e.texto}</Estado>
}

const ESTADO_CONECTOR: Record<SaludConector['estado'], { texto: string; tono: Tono }> = {
  al_dia: { texto: 'Al día', tono: 'verde' },
  en_curso: { texto: 'En curso', tono: 'marca' },
  fallando: { texto: 'Fallando', tono: 'rojo' },
  // "Sin configurar" NO es un fallo: es una integración que esta subcuenta no usa.
  sin_credenciales: { texto: 'Sin configurar', tono: 'gris' },
  nunca_ejecutada: { texto: 'Nunca ha traído datos', tono: 'ambar' },
  atrasado: { texto: 'Sin ejecutar', tono: 'ambar' },
  sin_filas: { texto: 'Sin datos nuevos', tono: 'ambar' },
}

const ESTADO_FUENTE: Record<OperationalHealth['sources'][number]['status'], { texto: string; tono: Tono }> = {
  connected: { texto: 'Con datos', tono: 'verde' },
  needs_attention: { texto: 'Revisar', tono: 'ambar' },
  not_configured: { texto: 'Sin configurar', tono: 'gris' },
}

function FilaConector({ conector }: { conector: SaludConector }) {
  const estado = ESTADO_CONECTOR[conector.estado]
  const { ultima, incidencia } = conector
  return (
    <tr className="border-b border-border/50 align-top last:border-0">
      <td className="max-w-96 p-3">
        <p className="font-medium text-foreground">{conector.label}</p>
        {!conector.credenciales.completas && (
          // Nombres de claves, nunca valores: lo que falta se dice por su nombre para poder ir a por ello.
          <p className="mt-0.5 text-xs text-muted-foreground">
            Falta {conector.credenciales.faltan.join(', ')} en Integraciones.
          </p>
        )}
        {conector.credenciales.completas && conector.webhook.faltan.length > 0 && (
          // Avería DISTINTA de la anterior: sincroniza bien y lo que se cae es el aviso en tiempo real.
          <p className="mt-0.5 text-xs text-amber-400">
            Trae datos cada cierto tiempo, pero no al momento: falta {conector.webhook.faltan.join(', ')}.
          </p>
        )}
        {conector.aviso && <p className="mt-0.5 text-xs text-amber-400">{conector.aviso}</p>}
        {incidencia && (
          <>
            <p className="mt-0.5 text-xs text-red-400">{incidencia.mensaje}</p>
            {/* De QUÉ pasada viene: casi nunca es la última (Meta tiene tres). */}
            <p className="mt-0.5 text-xs text-muted-foreground">
              Incidencia en {incidencia.job} · {formatDateTime(incidencia.cuando)} ·{' '}
              {incidencia.seReintentaSolo ? 'se reintenta sola' : 'no se arregla sola: revisa Integraciones'}
            </p>
          </>
        )}
      </td>
      <td className="p-3">
        <Estado tono={estado.tono}>{estado.texto}</Estado>
      </td>
      <td className="whitespace-nowrap p-3 text-muted-foreground">
        {ultima ? formatDateTime(ultima.empezoEn) : '—'}
        {ultima && (
          <span className="block text-xs">
            {ultima.duracionMs === null
              ? 'se cortó'
              : ultima.filasEscritas !== null
                ? `${formatNumber(ultima.filasEscritas)} datos nuevos`
                : null}
          </span>
        )}
      </td>
    </tr>
  )
}

const TONO_COMPROBACION = { neutral: 'gris', good: 'verde', warn: 'ambar', bad: 'rojo' } as const
const TEXTO_COMPROBACION = { neutral: 'Sin datos', good: 'Bien', warn: 'Revisar', bad: 'Corregir' } as const

/** Una comprobación por fila: qué se mira, cuántos hay y si hay que hacer algo. */
function Metric({
  label,
  value,
  detail,
  tone = 'neutral',
}: {
  label: string
  value: string
  detail: string
  tone?: keyof typeof TONO_COMPROBACION
}) {
  return (
    <tr className="border-b border-border/50 last:border-0">
      <td className="p-3">
        <p className="font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </td>
      <td className="whitespace-nowrap p-3 tabular-nums">{value}</td>
      <td className="p-3">
        <Estado tono={TONO_COMPROBACION[tone]}>{TEXTO_COMPROBACION[tone]}</Estado>
      </td>
    </tr>
  )
}

const ETIQUETA_WEBHOOK: Record<'calendly' | 'stripe', string> = {
  calendly: 'Webhook de Calendly',
  stripe: 'Webhook de Stripe',
}

/** Métrica de un webhook entrante: horas desde la última recepción y tono según su estado. */
function MetricWebhook({ label, salud }: { label: string; salud: SaludWebhook }) {
  return (
    <Metric
      label={label}
      value={
        salud.horasDesde !== null
          ? `hace ${Math.round(salud.horasDesde)} h`
          : salud.estado === 'sin_configurar'
            ? '—'
            : salud.estado === 'desconocido'
              ? 'sin evidencia'
              : salud.estado === 'rechazo'
                ? 'firma rechazada'
                : 'sin recepciones'
      }
      detail={salud.mensaje}
      // Ámbar, no rojo: el silencio no demuestra una avería (puede no haber actividad). El rojo se reserva
      // para un fallo confirmado: envíos rechazados por firma inválida.
      tone={
        salud.estado === 'al_dia'
          ? 'good'
          : salud.estado === 'rechazo'
            ? 'bad'
            : salud.estado === 'sin_configurar'
              ? 'neutral'
              : 'warn'
      }
    />
  )
}

export function DataHealthPanel() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [summary, setSummary] = useState<DataHealthSummary>(EMPTY)
  const [events, setEvents] = useState<EventRow[]>([])
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [operational, setOperational] = useState<OperationalHealth | null>(null)
  // Estado del aviso «fuente ilegible + reintentar» de la sección Duplicados (se pintaba SOLO
  // si había grupos — un 500 y cero duplicados eran indistinguibles).
  const [dedupeError, setDedupeError] = useState<string | null>(null)
  const [contactGroups, setContactGroups] = useState<DuplicateContactGroup[]>([])
  const [appointmentGroups, setAppointmentGroups] = useState<DuplicateAppointmentGroup[]>([])
  const [mergingKey, setMergingKey] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setDedupeError(null)
    const sb = createClient()
    const operationalRequest = fetch(`/api/${tenant}/evergreen/settings/data-health`)
    const dedupeRequest = fetch(`/api/${tenant}/evergreen/settings/data-health/dedupe`)
    const [
      eventCount,
      matchedCount,
      pendingCount,
      rejectedCount,
      reviewCount,
      deliveryCount,
      acceptedCount,
      failedCount,
      latestEvents,
      latestDeliveries,
    ] = await Promise.all([
      sb.from('canonical_events').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
      sb
        .from('canonical_events')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .in('processing_status', ['matched', 'processed']),
      sb
        .from('canonical_events')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .in('processing_status', ['received', 'pending']),
      sb
        .from('canonical_events')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('processing_status', 'rejected'),
      sb
        .from('identity_matches')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('status', 'needs_review'),
      sb.from('delivery_attempts').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
      sb
        .from('delivery_attempts')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('status', 'accepted'),
      sb
        .from('delivery_attempts')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .in('status', ['failed', 'rejected']),
      sb
        .from('canonical_events')
        .select('id,event_id,event_name,source,occurred_at,received_at,processing_status,rejection_reason')
        .eq('tenant_id', tenantId)
        .order('received_at', { ascending: false })
        .limit(20),
      sb
        .from('delivery_attempts')
        .select('id,destination,status,http_status,latency_ms,attempt_number,last_error,next_retry_at,created_at')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(20),
    ])

    const operationalResponse = await operationalRequest
    const operationalPayload = await operationalResponse.json().catch(() => null)
    // UN ERROR DE CARGA NO ES UN ESTADO VACÍO (variante de commissions/future, PR #505): el 500 de
    // la ruta llega por el MISMO r.json() — si el cuerpo { error } se ignora y nos quedamos con
    // «respuesta legible», los duplicados se pintan como «no hay» y la salud operativa como
    // «todo al día». CONTRATO de GET /dedupe: 200 con { contactGroups, appointmentGroups } y
    // fallo con { error }; el estado se lee POR EL CONTRATO, no por la ausencia de grupos.
    const dedupeResponse = await dedupeRequest
    const dedupePayload = await dedupeResponse.json().catch(() => null)
    const legibleDedupe =
      dedupeResponse.ok &&
      dedupePayload != null &&
      Array.isArray(dedupePayload.contactGroups) &&
      Array.isArray(dedupePayload.appointmentGroups)
    if (legibleDedupe) {
      setDedupeError(null)
      setContactGroups(dedupePayload.contactGroups)
      setAppointmentGroups(dedupePayload.appointmentGroups)
    } else {
      setContactGroups([])
      setAppointmentGroups([])
      setDedupeError(
        typeof dedupePayload?.error === 'string'
          ? dedupePayload.error
          : dedupeResponse.ok
            ? 'la respuesta del servidor no es legible'
            : 'no se pudo contactar con el servidor'
      )
    }
    const firstError = [
      eventCount,
      matchedCount,
      pendingCount,
      rejectedCount,
      reviewCount,
      deliveryCount,
      acceptedCount,
      failedCount,
      latestEvents,
      latestDeliveries,
    ].find((r) => r.error)?.error
    // La salud operativa también se lee por contrato: un 200 con cuerpo roto NO pinta «todo al día».
    const legibleOperacional = operationalResponse.ok && operationalPayload != null && 'integrity' in operationalPayload
    if (firstError || !legibleOperacional) {
      setError(
        firstError?.message ||
          operationalPayload?.error ||
          (operationalResponse.ok ? 'la respuesta del servidor no es legible' : 'no se pudo contactar con el servidor')
      )
    } else {
      setOperational(operationalPayload as OperationalHealth)
      const recent = (latestEvents.data ?? []) as EventRow[]
      setEvents(recent)
      setDeliveries((latestDeliveries.data ?? []) as DeliveryRow[])
      setSummary({
        events: eventCount.count ?? 0,
        matched: matchedCount.count ?? 0,
        pending: pendingCount.count ?? 0,
        rejected: rejectedCount.count ?? 0,
        identityReview: reviewCount.count ?? 0,
        deliveryAttempts: deliveryCount.count ?? 0,
        accepted: acceptedCount.count ?? 0,
        failed: failedCount.count ?? 0,
        lastReceivedAt: recent[0]?.received_at ?? null,
      })
    }
    setLoading(false)
  }, [tenant, tenantId])

  useEffect(() => {
    void load()
  }, [load])

  async function mergeContactGroup(group: DuplicateContactGroup) {
    const primary = group.contacts.find((c) => c.id === group.primaryId)
    if (
      !window.confirm(
        `¿Fusionar ${group.duplicateIds.length} contacto(s) duplicado(s) en "${primary?.full_name || primary?.email || 'este contacto'}"? Se conservará todo el historial (ventas, agendas), solo se marcan los duplicados como fusionados.`
      )
    )
      return
    setMergingKey(group.key)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/settings/data-health/dedupe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'contacts', primaryId: group.primaryId, duplicateIds: group.duplicateIds }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo fusionar')
      toast.success(`${group.duplicateIds.length} contacto(s) fusionado(s)`)
      await load()
    } catch (error) {
      toast.error('No se pudo fusionar', { description: error instanceof Error ? error.message : String(error) })
    } finally {
      setMergingKey(null)
    }
  }

  async function cleanAppointmentGroup(group: DuplicateAppointmentGroup) {
    if (
      !window.confirm(
        `¿Eliminar ${group.duplicateIds.length} agenda(s) duplicada(s) (misma fuente e ID externo — reingesta del mismo webhook)? Se conserva la más antigua.`
      )
    )
      return
    setMergingKey(group.key)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/settings/data-health/dedupe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'appointments', keepId: group.keepId, duplicateIds: group.duplicateIds }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo limpiar')
      toast.success(`${group.duplicateIds.length} agenda(s) duplicada(s) eliminada(s)`)
      await load()
    } catch (error) {
      toast.error('No se pudo limpiar', { description: error instanceof Error ? error.message : String(error) })
    } finally {
      setMergingKey(null)
    }
  }

  const matchRate = summary.events ? (summary.matched / summary.events) * 100 : null
  const deliveryRate = summary.deliveryAttempts ? (summary.accepted / summary.deliveryAttempts) * 100 : null
  const stale = useMemo(
    () =>
      summary.lastReceivedAt ? Date.now() - new Date(summary.lastReceivedAt).getTime() > 24 * 60 * 60 * 1000 : false,
    [summary.lastReceivedAt]
  )

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Data Health</h1>
          <p className="mt-1 text-sm text-muted-foreground">Si los datos llegan, están completos y no se repiten</p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} /> Actualizar
        </Button>
      </header>

      {error && (
        <div role="alert">
          <Aviso titulo="No se ha podido comprobar el estado de los datos">{error}</Aviso>
        </div>
      )}
      {loading && !operational && !error && <Skeleton className="h-64" />}

      {operational && (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Qué hay que revisar</h2>
            {/* Captura de origen: los huecos se cuentan, no se rellenan con un valor inventado. */}
            <Tabla columnas={['Comprobación', 'Cuántos', 'Estado']} minimo="">
              <Metric
                label="Contactos sin canal"
                value={String(operational.integrity.leadChannelGaps)}
                detail="No se sabe de dónde han venido"
                tone={operational.integrity.leadChannelGaps ? 'warn' : 'good'}
              />
              <Metric
                label="Ventas sin setter"
                value={
                  operational.integrity.salesWithoutSetter == null
                    ? '—'
                    : String(operational.integrity.salesWithoutSetter)
                }
                detail={
                  operational.integrity.salesWithoutSetter == null
                    ? 'No se pudo comprobar'
                    : 'Di a quién corresponde cada una'
                }
                tone={
                  operational.integrity.salesWithoutSetter == null
                    ? 'warn'
                    : operational.integrity.salesWithoutSetter
                      ? 'bad'
                      : 'good'
                }
              />
              <Metric
                label="Emails duplicados"
                value={String(operational.integrity.duplicateEmails)}
                detail="Contactos con el mismo correo"
                tone={operational.integrity.duplicateEmails ? 'warn' : 'good'}
              />
              <Metric
                label="Teléfonos duplicados"
                value={String(operational.integrity.duplicatePhones)}
                detail="Contactos con el mismo teléfono"
                tone={operational.integrity.duplicatePhones ? 'warn' : 'good'}
              />
              <Metric
                label="Agendas repetidas"
                value={String(operational.integrity.duplicateExternalAppointments)}
                detail="La misma cita ha entrado dos veces"
                tone={operational.integrity.duplicateExternalAppointments ? 'bad' : 'good'}
              />
              <Metric
                label="Mismo contacto y misma hora"
                value={String(operational.integrity.duplicateContactTimes)}
                detail="Puede ser una cita cambiada de hora"
                tone={operational.integrity.duplicateContactTimes ? 'warn' : 'good'}
              />
              <Metric
                label="Agendas sin contacto"
                value={String(operational.integrity.appointmentsWithoutContact)}
                detail="No se sabe de quién son"
                tone={operational.integrity.appointmentsWithoutContact ? 'bad' : 'good'}
              />
            </Tabla>
          </section>

          {/* Un error de carga NO se disimula como «sin duplicados»: si no hay grupos puede ser
              porque no existen O porque la fuente es ilegible — el aviso lo declara (PR #505). */}
          {dedupeError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm"
            >
              <span>
                <span className="font-medium text-red-300">No se pudieron leer los duplicados</span>{' '}
                <span className="text-muted-foreground">({dedupeError})</span> Puede haberlos aunque no salgan aquí.
              </span>
              <button
                type="button"
                onClick={() => void load()}
                className="text-xs font-medium underline shrink-0 hover:text-foreground"
              >
                Reintentar
              </button>
            </div>
          )}

          {(contactGroups.length > 0 || appointmentGroups.length > 0) && (
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-semibold text-foreground">Duplicados detectados</h2>
              <p className="mb-4 text-sm text-muted-foreground">
                Al fusionar se conserva todo: ventas, agendas y contratos pasan a la ficha que se queda.
              </p>
              <div className="space-y-3">
                {contactGroups.map((group) => {
                  const primary = group.contacts.find((c) => c.id === group.primaryId)
                  const dupes = group.contacts.filter((c) => c.id !== group.primaryId)
                  return (
                    <div
                      key={group.key}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                    >
                      <div className="text-sm">
                        <p className="text-foreground">
                          <span className="font-medium">{primary?.full_name || primary?.email || primary?.phone}</span>{' '}
                          <span className="text-muted-foreground">es la que se queda</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Duplicados: {dupes.map((d) => d.full_name || d.email || d.phone).join(', ')}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => mergeContactGroup(group)}
                        disabled={mergingKey === group.key}
                      >
                        {mergingKey === group.key ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : 'Fusionar'}
                      </Button>
                    </div>
                  )
                })}
                {appointmentGroups.map((group) => (
                  <div
                    key={group.key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div className="text-sm">
                      <p className="text-foreground">
                        Agenda duplicada: <span className="font-mono text-xs">{group.key}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {group.duplicateIds.length} de más. Se conserva la más antigua.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => cleanAppointmentGroup(group)}
                      disabled={mergingKey === group.key}
                    >
                      {mergingKey === group.key ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : 'Limpiar'}
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {operational.conectores && operational.conectores.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">Conexiones que traen datos</h2>
              <Tabla columnas={['Conexión', 'Estado', 'Última vez']} minimo="sm:min-w-[560px]">
                {operational.conectores.map((c) => (
                  <FilaConector key={c.provider} conector={c} />
                ))}
              </Tabla>
            </section>
          )}

          <Plegado
            titulo="Datos guardados por fuente"
            resumen={`${formatNumber(operational.totals.contacts)} contactos · ${formatNumber(operational.totals.appointments)} agendas`}
          >
            <Tabla columnas={['Fuente', 'Guardados', 'Último', 'Estado']} minimo="min-w-[520px]">
              {operational.sources.map((source) => (
                <tr key={source.id} className="border-b border-border/50 last:border-0">
                  <td className="p-3 font-medium text-foreground">{source.label}</td>
                  <td className="p-3 tabular-nums">{formatNumber(source.records)}</td>
                  <td className="p-3 text-muted-foreground">{source.lastSeen ? formatDate(source.lastSeen) : '—'}</td>
                  <td className="p-3">
                    <Estado tono={ESTADO_FUENTE[source.status].tono}>{ESTADO_FUENTE[source.status].texto}</Estado>
                  </td>
                </tr>
              ))}
            </Tabla>
          </Plegado>

          {/* La mitad que ESPERA datos: el cron puede disimular un aviso roto trayendo datos viejos; aquí
              el silencio se ve. Cada uno con su evidencia: sobres en bruto (GHL, Stripe) o actas (Calendly). */}
          {operational.saludWebhookGhl && (
            <Plegado titulo="Avisos al momento" resumen="Cuándo llegó el último">
              <Tabla columnas={['Aviso', 'Último', 'Estado']} minimo="">
                <MetricWebhook label="Webhook de GHL" salud={operational.saludWebhookGhl} />
                {(operational.saludWebhooksEntrantes ?? []).map((salud) => (
                  <MetricWebhook key={salud.proveedor} label={ETIQUETA_WEBHOOK[salud.proveedor]} salud={salud} />
                ))}
              </Tabla>
            </Plegado>
          )}
        </>
      )}

      {stale && summary.events > 0 && (
        <Aviso titulo="Tus páginas no mandan nada desde hace más de 24 horas">
          Puede que no haya habido visitas o que el píxel se haya quitado.
        </Aviso>
      )}

      <Plegado
        titulo="Visitas de tus páginas"
        resumen={summary.events ? `${formatNumber(summary.events)} recibidas` : 'Todavía sin visitas'}
      >
        <div className="space-y-5 p-4">
          <p className="text-sm text-muted-foreground">
            Se configura en{' '}
            <Link
              href={`/${tenant}/settings/integraciones/tracking`}
              className="text-foreground underline underline-offset-4"
            >
              Tracking y atribución
            </Link>
            .
          </p>
          <Tabla columnas={['Comprobación', 'Cuántas', 'Estado']} minimo="">
            <Metric
              label="Visitas y acciones recibidas"
              value={loading ? '—' : String(summary.events)}
              detail="Lo que mandan tus páginas"
            />
            <Metric
              label="Personas reconocidas"
              value={formatPercent(matchRate, 1)}
              detail={
                matchRate == null ? 'Todavía no ha llegado nada' : 'De todo lo recibido, cuánto se sabe de quién es'
              }
              tone={matchRate == null ? 'neutral' : matchRate < 70 ? 'warn' : 'good'}
            />
            <Metric
              label="Enviadas a las plataformas"
              value={formatPercent(deliveryRate, 1)}
              detail={
                deliveryRate == null
                  ? 'Todavía no se ha enviado nada'
                  : 'Envíos que Meta, Google y las demás han aceptado'
              }
              tone={deliveryRate == null ? 'neutral' : deliveryRate < 90 ? 'warn' : 'good'}
            />
            <Metric
              label="Personas dudosas"
              value={loading ? '—' : String(summary.identityReview)}
              detail="Podrían ser dos contactos distintos"
              tone={summary.identityReview ? 'warn' : summary.events ? 'good' : 'neutral'}
            />
            <Metric
              label="Fallos"
              value={loading ? '—' : String(summary.rejected + summary.failed)}
              detail="Recibidas o enviadas con error"
              tone={summary.rejected + summary.failed ? 'bad' : summary.events ? 'good' : 'neutral'}
            />
          </Tabla>
          {events.length > 0 && (
            <Tabla columnas={['Últimas recibidas', 'De dónde', 'Cuándo', 'Estado']} minimo="min-w-[620px]">
              {events.map((event) => (
                <tr key={event.id} className="border-b border-border/50 last:border-0">
                  <td className="max-w-72 p-3">
                    <p className="font-medium text-foreground">{event.event_name}</p>
                    {event.rejection_reason && <p className="text-xs text-red-400">{event.rejection_reason}</p>}
                  </td>
                  <td className="p-3 text-muted-foreground">{event.source}</td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDateTime(event.received_at)}</td>
                  <td className="p-3">
                    <EstadoEvento estado={event.processing_status} />
                  </td>
                </tr>
              ))}
            </Tabla>
          )}
          {deliveries.length > 0 && (
            <Tabla columnas={['Últimos envíos', 'Cuándo', 'Intento', 'Estado']} minimo="min-w-[620px]">
              {deliveries.map((row) => (
                <tr key={row.id} className="border-b border-border/50 last:border-0">
                  <td className="max-w-72 p-3">
                    <p className="font-medium text-foreground">{row.destination}</p>
                    {row.last_error && <p className="text-xs text-red-400">{row.last_error}</p>}
                  </td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDateTime(row.created_at)}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">{row.attempt_number}</td>
                  <td className="p-3">
                    <EstadoEvento estado={row.status} />
                  </td>
                </tr>
              ))}
            </Tabla>
          )}
        </div>
      </Plegado>
    </div>
  )
}
