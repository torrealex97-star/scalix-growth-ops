import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { setterDeLaSubcuenta } from '@/lib/appointments/closer'
import { MAX_REASIGNACION_MASIVA, normalizarIdsReasignacion } from '@/lib/appointments/setter-masivo'

export const runtime = 'nodejs'

const LEADERSHIP = ['admin', 'director', 'manager']

// Reasigna el setter de una agenda existente. Solo liderazgo (admin/director/manager) puede
// hacerlo, ya que afecta a la atribución de comisiones. Va por service role porque appointments
// solo permite UPDATE a admin/director por RLS.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const body = await req.json()
    const { setterId } = body
    // Una agenda (`appointmentId`) o un lote (`appointmentIds`, máx. MAX_REASIGNACION_MASIVA).
    const ids = normalizarIdsReasignacion(body)
    if (ids === null) {
      return NextResponse.json({ error: `Máximo ${MAX_REASIGNACION_MASIVA} agendas por vez` }, { status: 400 })
    }
    if (ids.length === 0) return NextResponse.json({ error: 'Falta la agenda' }, { status: 400 })

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role || ''
    if (!LEADERSHIP.includes(role)) {
      return NextResponse.json({ error: 'Solo liderazgo puede reasignar el setter' }, { status: 403 })
    }

    // Solo cuentan las agendas de ESTA subcuenta: un id ajeno se descarta, no se actualiza.
    const { data: appt, error: apptErr } = await sb
      .from('appointments')
      .select('id')
      .in('id', ids)
      .eq('tenant_id', t.tenantId)
    if (apptErr) return NextResponse.json({ error: `No se pudo leer la agenda: ${apptErr.message}` }, { status: 500 })
    if (!appt || appt.length === 0) return NextResponse.json({ error: 'Agenda no encontrada' }, { status: 404 })
    const idsPropios = appt.map((a) => a.id as string)

    if (setterId) {
      let setter: { id: string } | null
      try {
        setter = await setterDeLaSubcuenta(sb, t.tenantId, setterId, t.isSuperAdmin)
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
      }
      if (!setter) {
        return NextResponse.json(
          { error: 'El usuario elegido no es un setter válido de esta subcuenta' },
          { status: 400 }
        )
      }
    }

    const { data, error } = await sb
      .from('appointments')
      .update({ setter_id: setterId || null })
      .in('id', idsPropios)
      .eq('tenant_id', t.tenantId)
      .select('id, setter_id, setter:setter_id(id, full_name)')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // `appointment` se mantiene para el detalle de una sola agenda; `updated`/`skipped` para el lote.
    return NextResponse.json({
      ok: true,
      appointment: data?.[0] ?? null,
      updated: data?.length ?? 0,
      skipped: ids.length - idsPropios.length,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
