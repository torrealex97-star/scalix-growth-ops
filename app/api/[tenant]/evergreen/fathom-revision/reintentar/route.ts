import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { FILTRO_ESTADOS_SIN_RESOLVER } from '@/lib/appointments/status'
import { requireTenant } from '@/lib/auth/requireTenant'
import { buscarContactosPorEmails } from '@/lib/contacts/buscar'
import { decideMatch, MATCH_WINDOW_MINUTES, STRONG_MATCH_WINDOW_MINUTES, type Candidate } from '@/lib/fathom/match'
import { leerTodas } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 60

// REINTENTAR EL EMPAREJAMIENTO DE LA COLA DE FATHOM, sin decidir nada a mano.
//
// POR QUÉ HACE FALTA. La cola se llena con reuniones cuyo motivo dominante es "no hay ninguna cita de
// ese contacto cerca de esa hora". Eso NO significa que no exista: significa que no existía CUANDO
// llegó la reunión. Calendly y GHL sincronizan por su cuenta, y una cita que entra media hora después
// deja la reunión atascada para siempre aunque el emparejamiento ya sería evidente. La cola solo
// avanzaba si alguien la abría y resolvía caso por caso.
//
// LO QUE ESTO NO HACE, a propósito: no baja el listón. Se vuelve a llamar a `decideMatch` con las
// MISMAS reglas —email, ventana fuerte de 15 minutos y candidata única—, y solo se resuelven las que
// ahora salen limpias. 'ambigua' y 'sin_candidatos' siguen esperando a una persona, porque elegir
// una de dos citas a la misma hora es adivinar, y adivinar en atribución corrompe datos que luego
// nadie sabe de dónde salieron.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await requireTenant(tenant)
    if ('error' in auth) return auth.error
    if (!auth.isSuperAdmin && !['admin', 'director'].includes(auth.role ?? '')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: pendientes, error: colaError } = await leerTodas(() =>
      sb
        .from('fathom_match_review')
        .select('id, fathom_meeting_id, meeting_started_at, invitee_email, recording_url')
        .eq('tenant_id', auth.tenantId)
        .eq('status', 'pendiente')
        .order('id')
    )
    if (colaError) return NextResponse.json({ error: colaError.message }, { status: 500 })

    const filas = pendientes ?? []
    if (filas.length === 0) return NextResponse.json({ ok: true, revisadas: 0, emparejadas: 0, siguenEnCola: 0 })

    // Los contactos de todos los emails de la cola, en UNA consulta, con el helper canónico:
    // normaliza, excluye contactos fusionados y no vincula si un correo es ambiguo.
    const emails = [...new Set(filas.map((f) => (f.invitee_email ?? '').trim().toLowerCase()).filter(Boolean))]
    const contactoPorEmail = await buscarContactosPorEmails(sb, auth.tenantId, emails)

    // Y las citas de esos contactos, también en una. Sin esto sería una consulta por reunión.
    const contactIds = [...new Set(contactoPorEmail.values())]
    let citas: Array<{
      id: string
      contact_id: string
      appointment_datetime: string
      fathom_meeting_id: string | null
    }> = []
    if (contactIds.length) {
      const { data, error: citasError } = await leerTodas(() =>
        sb
          .from('appointments')
          .select('id, contact_id, appointment_datetime, fathom_meeting_id')
          .eq('tenant_id', auth.tenantId)
          .in('contact_id', contactIds)
          .order('id')
      )
      if (citasError) return NextResponse.json({ error: citasError.message }, { status: 500 })
      citas = (data ?? []) as typeof citas
    }
    const citasPorContacto = new Map<string, Candidate[]>()
    for (const c of citas) {
      const lista = citasPorContacto.get(c.contact_id as string) ?? []
      lista.push({
        id: c.id as string,
        appointmentDatetime: c.appointment_datetime as string,
        fathomMeetingId: (c.fathom_meeting_id as string | null) ?? null,
      })
      citasPorContacto.set(c.contact_id as string, lista)
    }

    let emparejadas = 0
    let actualizadas = 0
    const errores: string[] = []
    for (const fila of filas) {
      const email = (fila.invitee_email ?? '').trim().toLowerCase()
      const contactId = email ? contactoPorEmail.get(email) : undefined
      const candidatos = contactId ? (citasPorContacto.get(contactId) ?? []) : []

      const decision = decideMatch(
        {
          fathomMeetingId: fila.fathom_meeting_id,
          startedAt: fila.meeting_started_at,
          email: email || null,
        },
        candidatos
      )
      // 'ambigua' y 'sin_candidatos' siguen esperando a una persona, pero con la foto de AHORA:
      // si el reintento ya ve candidatos o un motivo distinto, se guardan para que el revisor no
      // tenga que adivinar por qué la fila dice "sin candidatos" cuando ya los hay.
      if (decision.kind !== 'match' && decision.kind !== 'ya_importada') {
        const motivo = decision.kind === 'ambigua' ? 'ambigua' : 'sin_candidatos'
        const candidateIds = decision.kind === 'ambigua' ? decision.candidateIds : []
        const { data: refrescada, error: refrescoError } = await sb
          .from('fathom_match_review')
          .update({
            candidate_appointment_ids: candidateIds,
            reason_kind: motivo,
            reason: decision.reason,
          })
          .eq('id', fila.id)
          .eq('tenant_id', auth.tenantId)
          .eq('status', 'pendiente')
          .select('id')
        if (refrescoError) {
          errores.push(`${fila.fathom_meeting_id}: ${refrescoError.message}`)
          continue
        }
        // 0 filas = otra persona la resolvió entre la lectura y esta escritura; no es un fallo.
        if (refrescada && refrescada.length > 0) actualizadas++
        continue
      }

      const { data: citaActualizada, error: citaError } = await sb
        .from('appointments')
        .update({
          fathom_meeting_id: fila.fathom_meeting_id,
          recording_url: fila.recording_url,
        })
        .eq('id', decision.appointmentId)
        .eq('tenant_id', auth.tenantId)
        .select('id')
      if (citaError) {
        errores.push(`${fila.fathom_meeting_id}: ${citaError.message}`)
        continue
      }
      if (!citaActualizada || citaActualizada.length === 0) {
        errores.push(`${fila.fathom_meeting_id}: la cita no se pudo actualizar (0 filas afectadas).`)
        continue
      }
      // Solo con evidencia fuerte (decisión `match`): la grabación prueba que la llamada ocurrió y
      // la cita pasa a asistió si seguía sin resolver. Nunca se marca no_show por no encontrar cita.
      if (decision.kind === 'match') {
        const { error: asistenciaError } = await sb
          .from('appointments')
          .update({ status: 'show' })
          .eq('tenant_id', auth.tenantId)
          .eq('id', decision.appointmentId)
          .or(FILTRO_ESTADOS_SIN_RESOLVER)
        if (asistenciaError) {
          console.warn('[fathom-revision] no se pudo marcar la asistencia:', asistenciaError.message)
        }
      }
      const { data: cerradaActualizada, error: cerradaError } = await sb
        .from('fathom_match_review')
        .update({
          status: 'resuelta',
          resolved_appointment_id: decision.appointmentId,
          resolved_by: auth.userId,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', fila.id)
        .eq('tenant_id', auth.tenantId)
        .eq('status', 'pendiente')
        .select('id')
      if (cerradaError) {
        errores.push(`${fila.fathom_meeting_id}: ${cerradaError.message}`)
        continue
      }
      if (!cerradaActualizada || cerradaActualizada.length === 0) {
        errores.push(`${fila.fathom_meeting_id}: el caso ya no estaba pendiente (0 filas afectadas).`)
        continue
      }
      emparejadas++
    }

    return NextResponse.json({
      ok: true,
      revisadas: filas.length,
      emparejadas,
      actualizadas,
      siguenEnCola: filas.length - emparejadas,
      ventanaMinutos: MATCH_WINDOW_MINUTES,
      ventanaEvidenciaFuerteMinutos: STRONG_MATCH_WINDOW_MINUTES,
      errores,
    })
  } catch (err) {
    console.error('[api/fathom-revision/reintentar POST]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
