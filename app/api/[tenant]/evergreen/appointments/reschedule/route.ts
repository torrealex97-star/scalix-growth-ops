import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { resolveCloserEventType, createInvitee, requireCalendlyToken, CalendlyError } from '@/lib/calendly'
import { formatDateTime } from '@/lib/utils'
import { notifyCreatuagente, toZonedISO, addMinutesISO } from '@/lib/creatuagente'
import { getTenantConfigWithFallback } from '@/lib/config'
import { requireTenant } from '@/lib/auth/requireTenant'
import { closerDeLaSubcuenta } from '@/lib/appointments/closer'
import { esRolColdCalling } from '@/lib/cold-calling/policy'
import { puedeReagendarCitaColdCalling } from '@/lib/cold-calling/reagenda'

export const runtime = 'nodejs'

const LEADERSHIP = ['admin', 'director', 'manager']
const ROLES_REAGENDA = ['admin', 'director', 'manager', 'closer', 'setter', 'cold_caller', 'cold_calling_manager']

type ResultadoGuardado = { ok: true } | { ok: false; status: number; error: string }

async function guardarReagenda(
  sb: SupabaseClient,
  argumentos: {
    p_tenant_id: string
    p_appointment_id: string
    p_actor_id: string
    p_nueva_fecha: string
    p_nueva_duracion: number
    p_nuevo_closer: string | null
    p_external_id: string | null
    p_calendly_event_uuid: string | null
    p_reschedule_url: string | null
    p_limpiar_meeting: boolean
    p_cleanup_pending: boolean
    p_cleanup_event_uuid: string | null
    p_old_fecha: string | null
    p_old_estado: string
  }
): Promise<ResultadoGuardado> {
  // Una sola llamada RPC = una transacción: cita + auditoría (fecha/estado anteriores y nuevos) +
  // reinicio de la confirmación de cold calling + bandera de cancelación pendiente de Calendly.
  const { data, error } = await sb.rpc('registrar_reagenda_cita', argumentos)
  if (error) return { ok: false, status: 500, error: `No se pudo guardar la reagenda: ${error.message}` }
  if (!data) {
    return {
      ok: false,
      status: 409,
      error: 'La agenda o la disponibilidad han cambiado. Actualiza y elige otro hueco.',
    }
  }
  return { ok: true }
}

/** Cancela un evento en Calendly con reintentos y backoff. 404/409 = ya no existe / ya cancelado. */
async function cancelarEventoCalendly(
  token: string,
  eventUuid: string,
  motivo: string,
  intentos: number
): Promise<boolean> {
  for (let intento = 1; intento <= intentos; intento++) {
    if (intento > 1) await new Promise((r) => setTimeout(r, 1000 * intento))
    try {
      const r = await fetch(`https://api.calendly.com/scheduled_events/${eventUuid}/cancellation`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: motivo }),
        signal: AbortSignal.timeout(10_000),
      })
      if (r.ok || r.status === 404 || r.status === 409) return true
      const detail = await r.text().catch(() => '')
      console.error(
        `[reschedule] Calendly no canceló el evento ${eventUuid}: HTTP ${r.status} (intento ${intento}/${intentos}) ${detail}`
      )
    } catch (e) {
      console.error(
        `[reschedule] Error de red cancelando evento Calendly ${eventUuid} (intento ${intento}/${intentos}):`,
        e
      )
    }
  }
  return false
}

// POST /api/${tenant}/evergreen/appointments/reschedule
// Reprograma una agenda EXISTENTE sin duplicar contacto ni fila: actualiza la MISMA
// fila de `appointments` (mismo id). Si está enlazada a Calendly, crea el nuevo evento
// primero, guarda la fila (con el pendiente de cancelar el antiguo ya marcado) y solo
// después cancela el evento antiguo en Calendly; si falla, el cron diario lo reintenta.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const body = (await req.json()) as {
      appointmentId?: string
      startTime?: string // ISO
      durationMinutes?: number
      timezone?: string // timezone del contacto (ej: 'America/New_York')
      manualOnly?: boolean // reprograma SOLO en la plataforma (no crea evento en Calendly)
      closerId?: string // reasigna el closer a la vez: la cita nueva se crea en SU calendario (solo liderazgo)
    }
    const { appointmentId, startTime, timezone } = body
    if (!appointmentId) return NextResponse.json({ error: 'Falta appointmentId' }, { status: 400 })
    if (!startTime) return NextResponse.json({ error: 'Falta la nueva hora' }, { status: 400 })
    if (!Number.isFinite(Date.parse(startTime)) || Date.parse(startTime) <= Date.now()) {
      return NextResponse.json({ error: 'La nueva hora debe ser una fecha futura válida' }, { status: 400 })
    }
    if (
      body.durationMinutes !== undefined &&
      (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 480)
    ) {
      return NextResponse.json({ error: 'Duración no válida (5–480 minutos)' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: urow } = await sb.from('users').select('data_scope, roles(key)').eq('id', t.userId).single()
    const role = (urow?.roles as { key?: string } | null)?.key || ''
    const scope = (urow as { data_scope?: string } | null)?.data_scope || 'own'
    if (!ROLES_REAGENDA.includes(role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const { data: appt } = await sb
      .from('appointments')
      .select(
        'id, contact_id, closer_id, setter_id, cold_caller_id, external_source, calendly_event_uuid, appointment_datetime, duration_minutes, status, qualification, utm_source, utm_campaign, utm_term, utm_medium, utm_content, calendar_name, calendly_cleanup_pending'
      )
      .eq('id', appointmentId)
      .eq('tenant_id', t.tenantId)
      .single()
    if (!appt) return NextResponse.json({ error: 'Agenda no encontrada' }, { status: 404 })

    // Cold calling reutiliza esta misma reagenda: solo sobre leads de su cartera en ESTA subcuenta.
    const coldCalling = esRolColdCalling(role)
    if (coldCalling) {
      const permitido = await puedeReagendarCitaColdCalling(sb, t.tenantId, role, t.userId, {
        contact_id: appt.contact_id,
        cold_caller_id: (appt as { cold_caller_id?: string | null }).cold_caller_id ?? null,
      })
      if (!permitido) {
        return NextResponse.json(
          { error: 'Esta agenda no es de un lead de tu cartera de Cold Calling' },
          { status: 403 }
        )
      }
    } else if (
      !LEADERSHIP.includes(role) &&
      scope !== 'team' &&
      appt.setter_id !== t.userId &&
      appt.closer_id !== t.userId
    ) {
      return NextResponse.json({ error: 'Solo puedes reprogramar tus propias agendas' }, { status: 403 })
    }

    if (appt.calendly_cleanup_pending) {
      return NextResponse.json(
        { error: 'Se está cancelando la cita anterior. Vuelve a intentarlo después.' },
        { status: 409 }
      )
    }

    // Cambio de closer: Calendly no permite mover el anfitrión de un evento, así que la cita nueva se crea
    // en el calendario del closer elegido (y la anterior se cancela abajo, como en cualquier reagenda).
    let closerEfectivo: string | null = appt.closer_id
    if (body.closerId && body.closerId !== appt.closer_id) {
      if (!LEADERSHIP.includes(role)) {
        return NextResponse.json({ error: 'Solo liderazgo puede reasignar el closer' }, { status: 403 })
      }
      if (!(await closerDeLaSubcuenta(sb, t.tenantId, body.closerId, t.isSuperAdmin))) {
        return NextResponse.json(
          { error: 'El usuario elegido no es un closer válido de esta subcuenta' },
          { status: 400 }
        )
      }
      closerEfectivo = body.closerId
    }

    const parsedDuration =
      body.durationMinutes && body.durationMinutes > 0 ? body.durationMinutes : appt.duration_minutes || 30
    const newDatetimeISO = new Date(startTime).toISOString()

    const oldValues = {
      appointment_datetime: appt.appointment_datetime,
      duration_minutes: appt.duration_minutes,
      status: appt.status,
    }
    // Etiqueta la reagenda como "no show" o "show" en el historial de llamadas del contacto,
    // según el status que tenía la cita justo antes de reprogramarla (ver migración v61).
    const priorStatusNote =
      appt.status === 'no_show'
        ? ' (no había asistido a la anterior)'
        : appt.status === 'show'
          ? ' (sí asistió a la anterior)'
          : ''

    // Caso 1: agenda enlazada a Calendly → crear el nuevo evento y cancelar el antiguo.
    // Se omite si el que reprograma pide modo manual (solo plataforma): p.ej. reprogramar
    // una agenda ya pasada (Calendly no deja reprogramar eventos pasados) o cuando el closer
    // no tiene Calendly. En ese caso solo se actualiza la fila (Caso 2 más abajo).
    if (!body.manualOnly && appt.external_source === 'calendly' && appt.calendly_event_uuid) {
      const { data: contact } = await sb
        .from('contacts')
        .select('id, full_name, first_name, last_name, email, phone, qualification')
        .eq('id', appt.contact_id)
        .eq('tenant_id', t.tenantId)
        .maybeSingle()
      if (!contact?.email) {
        return NextResponse.json(
          { error: 'El contacto necesita un email para reprogramar en Calendly' },
          { status: 400 }
        )
      }
      if (!closerEfectivo) {
        return NextResponse.json({ error: 'La agenda no tiene closer asignado' }, { status: 400 })
      }

      // Respuestas reales del formulario que el lead ya dio (en la cita que estamos
      // reagendando, o si no las tiene, el último snapshot guardado en el contacto).
      // Se reenvían a Calendly para no perder la cualificación real al crear el nuevo
      // evento (bug: sin esto, las preguntas obligatorias se rellenaban con placeholders
      // como "Por confirmar" y esos placeholders pisaban la cualificación real vía webhook).
      const apptQualification = appt.qualification as { respuestas?: Array<{ q: string; a: string }> } | null
      const contactQualification = contact.qualification as { respuestas?: Array<{ q: string; a: string }> } | null
      const priorAnswers =
        (Array.isArray(apptQualification?.respuestas) && apptQualification.respuestas.length > 0
          ? apptQualification.respuestas
          : contactQualification?.respuestas) || []
      const { data: closer } = await sb
        .from('users')
        .select('email, calendly_email, full_name, is_active')
        .eq('id', closerEfectivo)
        .maybeSingle()
      if (!closer?.email || closer.is_active === false) {
        return NextResponse.json({ error: 'El closer no está disponible para recibir citas' }, { status: 409 })
      }

      // Token de Calendly de ESTA subcuenta (Configuración › Integraciones). Antes lib/calendly.ts lo
      // leía de process.env, así que el token guardado en el panel no se usaba nunca.
      const calendlyToken = requireCalendlyToken((await getTenantConfigWithFallback(t.tenantId)).CALENDLY_API_TOKEN)
      const et = await resolveCloserEventType(calendlyToken, closer.calendly_email || closer.email)
      if (!et) {
        return NextResponse.json(
          { error: `${closer.full_name} no tiene un event type en la cuenta madre de Calendly` },
          { status: 400 }
        )
      }

      let result
      try {
        result = await createInvitee({
          token: calendlyToken,
          eventType: et,
          startTimeISO: newDatetimeISO,
          invitee: {
            name: contact.full_name || `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || 'Sin nombre',
            email: contact.email,
            phone: contact.phone,
            timezone: timezone || 'Europe/Madrid',
          },
          // Reenvía la atribución ORIGINAL de la cita (p.ej. utm_source 'instagram-setting'/
          // 'facebook-setting' + utm_term 'IA' cuando la agendó el bot de Setting IA) en vez de
          // inventar utm_source:'app'. Si no, el webhook de Calendly pisa esa atribución real con
          // la marca interna de la reprogramación y el lead pasa a verse como "de la app" en
          // Atribución/Agendas, perdiendo de dónde vino de verdad. Incluye también utm_medium/
          // utm_content: si se omiten, Calendly los manda vacíos y el webhook los pisa a null.
          utm: {
            utm_source: appt.utm_source,
            utm_campaign: appt.utm_campaign,
            utm_term: appt.utm_term,
            utm_medium: appt.utm_medium,
            utm_content: appt.utm_content,
          },
          priorAnswers,
        })
      } catch (err) {
        if (err instanceof CalendlyError) {
          return NextResponse.json({ error: 'Calendly: ' + err.message, detail: err.body }, { status: 502 })
        }
        throw err
      }

      // El evento viejo solo hay que cancelarlo si aún no ha terminado.
      const oldEventUuid = appt.calendly_event_uuid
      const needsCancellation =
        Boolean(appt.appointment_datetime) &&
        Date.parse(appt.appointment_datetime) + (appt.duration_minutes ?? 30) * 60_000 > Date.now()

      // Actualiza la MISMA fila. El pendiente de cancelar el evento viejo se guarda en la misma
      // transacción que la cita nueva: si el proceso cae después, el cron diario lo reintenta.
      const guardado = await guardarReagenda(sb, {
        p_tenant_id: t.tenantId,
        p_appointment_id: appointmentId,
        p_actor_id: t.userId,
        p_nueva_fecha: newDatetimeISO,
        p_nueva_duracion: parsedDuration,
        p_nuevo_closer: closerEfectivo,
        p_external_id: result.eventUri,
        p_calendly_event_uuid: result.eventUuid,
        p_reschedule_url: result.rescheduleUrl,
        p_limpiar_meeting: true,
        p_cleanup_pending: needsCancellation,
        p_cleanup_event_uuid: needsCancellation ? oldEventUuid : null,
        p_old_fecha: appt.appointment_datetime,
        p_old_estado: appt.status,
      })
      if (!guardado.ok) {
        // La cita nueva de Calendly ya existe: si no se guardó en el CRM, se cancela para no dejar
        // una reserva huérfana con el lead.
        if (result.eventUuid) {
          const limpio = await cancelarEventoCalendly(
            calendlyToken,
            result.eventUuid,
            'La cita no se pudo guardar en el CRM',
            1
          )
          if (!limpio) {
            console.error(`[reschedule] No se pudo cancelar la cita nueva huérfana ${result.eventUuid}`)
          }
        }
        return NextResponse.json({ error: guardado.error }, { status: guardado.status })
      }

      await notifyCreatuagente(await getTenantConfigWithFallback(t.tenantId), 'cita.reprogramada', appt.utm_content, {
        idExternoEvento: result.eventUuid || oldEventUuid,
        origen: 'calendly',
        inicio: toZonedISO(newDatetimeISO),
        fin: addMinutesISO(newDatetimeISO, parsedDuration),
        titulo: appt.calendar_name || 'Llamada',
      })

      // Cancela el evento antiguo en Calendly (la fila ya apunta al nuevo evento).
      // Si falla, la bandera `calendly_cleanup_pending` ya quedó persistida para que el cron
      // diario de recordatorios reintente y no quede un duplicado permanente en Google Calendar.
      let calendlyCanceled = !needsCancellation
      if (needsCancellation && oldEventUuid) {
        calendlyCanceled = await cancelarEventoCalendly(calendlyToken, oldEventUuid, 'Reprogramada desde la app', 3)
        if (calendlyCanceled) {
          const { error: cleanErr } = await sb
            .from('appointments')
            .update({ calendly_cleanup_pending: false, calendly_cleanup_event_uuid: null })
            .eq('id', appointmentId)
            .eq('tenant_id', t.tenantId)
            .eq('calendly_cleanup_event_uuid', oldEventUuid)
          if (cleanErr) {
            console.error('[reschedule] Estado de cancelación pendiente de actualizar:', cleanErr.message)
          }
        } else {
          console.error(
            `[reschedule] AVISO: el evento antiguo ${oldEventUuid} sigue vivo en Calendly tras la reprogramación de la cita ${appointmentId}. El cron diario lo reintentará.`
          )
        }
      }

      // Historial de llamadas (best-effort): deja constancia de la reagenda en `activities` sin
      // que un fallo aquí tumbe la reprogramación, que ya se aplicó correctamente arriba.
      // OJO: supabase-js no lanza en fallo — comprobar { error }, no envolver en try/catch.
      const { error: activityErr } = await sb.from('activities').insert({
        tenant_id: t.tenantId,
        contact_id: appt.contact_id,
        person_id: t.userId,
        type: 'llamada',
        direction: 'saliente',
        result: 'cita_agendada',
        notes: `Reagendada de ${formatDateTime(oldValues.appointment_datetime)} a ${formatDateTime(newDatetimeISO)}${priorStatusNote}`,
      })
      if (activityErr) console.error('[reschedule] No se pudo registrar la actividad de reagenda:', activityErr.message)

      return NextResponse.json({ ok: true, appointmentId, calendlyCanceled })
    }

    // Caso 2: agenda manual (no Calendly) → solo actualizar fecha/duración de la misma fila.
    const guardado = await guardarReagenda(sb, {
      p_tenant_id: t.tenantId,
      p_appointment_id: appointmentId,
      p_actor_id: t.userId,
      p_nueva_fecha: newDatetimeISO,
      p_nueva_duracion: parsedDuration,
      p_nuevo_closer: closerEfectivo,
      p_external_id: null,
      p_calendly_event_uuid: null,
      p_reschedule_url: null,
      p_limpiar_meeting: false,
      p_cleanup_pending: false,
      p_cleanup_event_uuid: null,
      p_old_fecha: appt.appointment_datetime,
      p_old_estado: appt.status,
    })
    if (!guardado.ok) return NextResponse.json({ error: guardado.error }, { status: guardado.status })

    if (appt.calendly_event_uuid) {
      await notifyCreatuagente(await getTenantConfigWithFallback(t.tenantId), 'cita.reprogramada', appt.utm_content, {
        idExternoEvento: appt.calendly_event_uuid,
        origen: 'calendly',
        inicio: toZonedISO(newDatetimeISO),
        fin: addMinutesISO(newDatetimeISO, parsedDuration),
        titulo: appt.calendar_name || 'Llamada',
      })
    }

    // Historial de llamadas (best-effort): igual que en el path de Calendly, no debe tumbar la
    // reprogramación (que ya se aplicó arriba) si falla.
    // OJO: supabase-js no lanza en fallo — comprobar { error }, no envolver en try/catch.
    const { error: activityErr2 } = await sb.from('activities').insert({
      tenant_id: t.tenantId,
      contact_id: appt.contact_id,
      person_id: t.userId,
      type: 'llamada',
      direction: 'saliente',
      result: 'cita_agendada',
      notes: `Reagendada de ${formatDateTime(oldValues.appointment_datetime)} a ${formatDateTime(newDatetimeISO)}${priorStatusNote}`,
    })
    if (activityErr2) console.error('[reschedule] No se pudo registrar la actividad de reagenda:', activityErr2.message)

    return NextResponse.json({ ok: true, appointmentId })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
