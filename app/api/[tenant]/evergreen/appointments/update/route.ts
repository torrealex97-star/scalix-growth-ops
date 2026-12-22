import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { notifyCreatuagente, EVENTO_BY_STATUS } from '@/lib/creatuagente'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { construirParche, type Marcado } from '@/lib/agenda/marcado'
import { derivarEtapaDeCita } from '@/lib/agenda/seguimiento-pipeline-server'

export const runtime = 'nodejs'

const LEADERSHIP = ['admin', 'director', 'manager']
// Campos que un closer/setter puede editar en SU agenda (notas + enlaces de la llamada).
const ALLOWED = ['notes', 'recording_url', 'transcript_drive_url', 'transcript'] as const

// MARCADO RÁPIDO DEL RESULTADO DE LA LLAMADA (asistencia, oferta, desenlace, seguimiento).
//
// Entra por `marcado` y NO por `patch`: `patch` escribe el campo que le den, y aquí las reglas del
// negocio deducen unos campos de otros y rechazan combinaciones imposibles (una oferta en una llamada
// a la que nadie asistió, una venta sin oferta). Si estos campos entraran por la lista de permitidos
// de `patch`, la UI podría escribir `offered: true` con `status: 'no_show'` y el Pitch Rate saldría
// por encima del 100%. Las reglas viven en lib/agenda/marcado.ts, probadas aparte.

// Edita campos de una agenda (notas / enlaces de la llamada). Va por service role porque la RLS de
// appointments solo deja UPDATE a admin/director; aquí el closer/setter puede editar LO SUYO.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const { appointmentId, patch, expectedUpdatedAt } = await req.json()
    if (!appointmentId || !patch || typeof patch !== 'object') {
      return NextResponse.json({ error: 'Faltan parámetros' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { data: urow, error: urowErr } = await sb
      .from('users')
      .select('data_scope, roles(key)')
      .eq('id', t.userId)
      .single()
    // Un fallo al leer el rol no es «no autorizado»: la autorización no se decide sobre un hueco.
    if (urowErr) return NextResponse.json({ error: `No se pudo comprobar tu rol: ${urowErr.message}` }, { status: 500 })
    const role = (urow?.roles as { key?: string } | null)?.key || ''
    const scope = (urow as { data_scope?: string } | null)?.data_scope || 'own'
    if (!['admin', 'director', 'manager', 'closer', 'setter', 'cold_caller'].includes(role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const { data: appt, error: apptErr } = await sb
      .from('appointments')
      .select(
        'id, contact_id, setter_id, closer_id, status, offered, result, needs_followup, followup_stage, fathom_meeting_id, utm_content, calendly_event_uuid, calendar_name, updated_at, notes, recording_url, contacts(lead_status)'
      )
      .eq('id', appointmentId)
      .eq('tenant_id', t.tenantId)
      .single()
    if (apptErr) return NextResponse.json({ error: `No se pudo leer la agenda: ${apptErr.message}` }, { status: 500 })
    if (!appt) return NextResponse.json({ error: 'Agenda no encontrada' }, { status: 404 })
    // Liderazgo y quien tiene visibilidad de equipo (data_scope='team') pueden gestionar cualquier
    // agenda del equipo; el resto solo las suyas (donde es setter o closer). Coherente con la RLS de SELECT.
    if (!LEADERSHIP.includes(role) && scope !== 'team' && appt.setter_id !== t.userId && appt.closer_id !== t.userId) {
      return NextResponse.json({ error: 'Solo puedes gestionar tus propias agendas' }, { status: 403 })
    }

    // El marcado se traduce ANTES de tocar nada: si la combinación es imposible, se responde 422 y no
    // se escribe una parte del parche dejando la cita en un estado que no puede existir.
    let desdeMarcado: Record<string, string | boolean> = {}
    const avisos: string[] = []
    if (patch.marcado && typeof patch.marcado === 'object') {
      const resultado = construirParche(patch.marcado as Marcado)
      if ('error' in resultado) return NextResponse.json({ error: resultado.error }, { status: 422 })
      desdeMarcado = resultado.patch as Record<string, string | boolean>
      avisos.push(...resultado.avisos)
    }

    const clean: Record<string, string | null | boolean> = { ...desdeMarcado }
    for (const k of ALLOWED) {
      if (k in patch) {
        const v = patch[k]
        clean[k] = typeof v === 'string' && v.trim() ? v.trim() : null
      }
    }

    // AUDITORÍA DE LA OFERTA (§5/§36): si el marcado definió `offered`, la escritura lleva quién
    // y cuándo. Toma los valores DEFINITIVOS del parche validado (una venta implica oferta, un
    // no-cualificado/no-show la dejan en false) — y solo cuando el marcado tocó la oferta
    // explícitamente: `resultado: 'venta'` deduce offered=true sin que el closer la marcara.
    const tocaOferta =
      patch.marcado && typeof patch.marcado === 'object' && 'ofertaPresentada' in patch.marcado
        ? (patch.marcado as { ofertaPresentada?: unknown }).ofertaPresentada !== undefined
        : false
    if (tocaOferta && typeof desdeMarcado.offered === 'boolean') {
      if (desdeMarcado.offered) {
        clean.offered_by = t.userId
        clean.offered_at = new Date().toISOString()
      } else {
        clean.offered_by = null
        clean.offered_at = null
      }
    }
    // Compartir/ocultar en la biblioteca de llamadas (boolean).
    if ('library_shared' in patch) clean.library_shared = !!patch.library_shared
    // El marcado (venta, no-show, no interesado, seguimiento…) también mueve la tarjeta sola
    // a su columna del pipeline de seguimiento.
    if (patch.marcado && typeof patch.marcado === 'object') {
      const etapa = await derivarEtapaDeCita(sb, t.tenantId, {
        id: appt.id,
        contact_id: appt.contact_id,
        status: typeof desdeMarcado.status === 'string' ? desdeMarcado.status : appt.status,
        result: typeof desdeMarcado.result === 'string' ? desdeMarcado.result : appt.result,
        needs_followup:
          typeof desdeMarcado.needs_followup === 'boolean' ? desdeMarcado.needs_followup : appt.needs_followup,
        fathom_meeting_id: appt.fathom_meeting_id,
        recording_url: appt.recording_url,
        contacts: appt.contacts,
      })
      if (etapa) clean.followup_stage = etapa
    }
    if (Object.keys(clean).length === 0) return NextResponse.json({ error: 'Nada que actualizar' }, { status: 400 })

    let updateQuery = sb.from('appointments').update(clean).eq('id', appointmentId).eq('tenant_id', t.tenantId)
    if (typeof expectedUpdatedAt === 'string') updateQuery = updateQuery.eq('updated_at', expectedUpdatedAt)
    const { data: updated, error } = await updateQuery
      .select('id, updated_at, notes, recording_url, transcript_drive_url, transcript')
      .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!updated) {
      return NextResponse.json(
        { error: 'La agenda cambió mientras editabas. Recarga antes de deshacer.' },
        { status: 409 }
      )
    }

    // Si el closer/setter deja notas de la reunión, se reenvían a creatuagente junto con el
    // evento que corresponda al estado actual de la cita (normalmente cita.completada, ya que
    // las notas se escriben después de la llamada). Si el estado actual no tiene evento mapeado
    // (p.ej. sigue "scheduled"), no hay nada que reenviar todavía.
    if (typeof clean.notes === 'string' && clean.notes && appt.calendly_event_uuid) {
      const evento = EVENTO_BY_STATUS[appt.status] ?? 'cita.completada'
      await notifyCreatuagente(await getTenantConfigWithFallback(t.tenantId), evento, appt.utm_content, {
        idExternoEvento: appt.calendly_event_uuid,
        origen: 'calendly',
        titulo: appt.calendar_name || 'Llamada',
        notas: clean.notes,
      })
    }

    return NextResponse.json({ ok: true, avisos, updatedAt: updated.updated_at, appointment: updated })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
