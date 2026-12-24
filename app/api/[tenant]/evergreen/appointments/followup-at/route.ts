import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { anexarNota } from '@/lib/agenda/notas'
import { requireTenant } from '@/lib/auth/requireTenant'

export const runtime = 'nodejs'

const LEADERSHIP = ['admin', 'director', 'manager']
const EQUIPO = [...LEADERSHIP, 'closer', 'setter', 'cold_caller']
const MAX_NOTA = 1000
const MARGEN_PASADO_MS = 5 * 60_000
const MAX_FUTURO_MS = 366 * 86_400_000

// Cuándo volver a hablar con la persona de esta cita, y qué dijo. Misma autorización que /appointments/followup-stage.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const { appointmentId, followupAt, nota } = body ?? {}
    if (typeof appointmentId !== 'string' || !(followupAt === null || typeof followupAt === 'string')) {
      return NextResponse.json({ error: 'Faltan parámetros' }, { status: 400 })
    }
    const fecha = followupAt === null ? null : new Date(followupAt)
    if (fecha) {
      const falta = fecha.getTime() - Date.now()
      if (!(falta > -MARGEN_PASADO_MS && falta < MAX_FUTURO_MS)) {
        return NextResponse.json({ error: 'Elige una fecha futura, como mucho a un año.' }, { status: 422 })
      }
    }
    const texto = typeof nota === 'string' ? nota.trim().slice(0, MAX_NOTA) : ''

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { data: urow, error: urowErr } = await sb
      .from('users')
      .select('data_scope, roles(key)')
      .eq('id', t.userId)
      .single()
    if (urowErr) return NextResponse.json({ error: `No se pudo comprobar tu rol: ${urowErr.message}` }, { status: 500 })
    const role = (urow?.roles as { key?: string } | null)?.key || ''
    const scope = (urow as { data_scope?: string } | null)?.data_scope || 'own'
    if (!EQUIPO.includes(role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const { data: appt, error: apptErr } = await sb
      .from('appointments')
      .select('id, setter_id, closer_id, followup_at, notes')
      .eq('id', appointmentId)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (apptErr) return NextResponse.json({ error: `No se pudo leer la agenda: ${apptErr.message}` }, { status: 500 })
    if (!appt) return NextResponse.json({ error: 'Agenda no encontrada' }, { status: 404 })
    if (!LEADERSHIP.includes(role) && scope !== 'team' && appt.setter_id !== t.userId && appt.closer_id !== t.userId) {
      return NextResponse.json({ error: 'Solo puedes gestionar tus propias agendas' }, { status: 403 })
    }

    const update: Record<string, unknown> = { followup_at: fecha?.toISOString() ?? null }
    if (texto) {
      // Si anota lo que le dijo, es que ha hablado con la persona.
      update.notes = anexarNota(appt.notes, texto)
      update.last_contacted_at = new Date().toISOString()
    }
    const { error } = await sb.from('appointments').update(update).eq('id', appointmentId).eq('tenant_id', t.tenantId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const { error: auditError } = await sb.from('audit_logs').insert({
      tenant_id: t.tenantId,
      actor_user_id: t.userId,
      entity_type: 'appointment',
      entity_id: appointmentId,
      action: 'followup_at_update',
      old_values: { followup_at: appt.followup_at, ...(texto ? { notes: appt.notes } : {}) },
      new_values: update,
    })
    if (auditError) console.error('[appointments/followup-at] audit_logs:', auditError.message)
    return NextResponse.json({ ok: true, campos: update })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
