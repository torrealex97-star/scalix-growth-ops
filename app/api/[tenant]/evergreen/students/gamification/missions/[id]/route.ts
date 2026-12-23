import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarMision } from '@/lib/students/gamificacion'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

const CAMPOS = 'id, title, description, points, active, created_at'

// P4 — Edita una misión (texto, puntos o si está activa). Desactivarla la oculta del hub sin
// borrar los puntos ya ganados por quienes la completaron.
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Misión no válida' }, { status: 400 })
    const body = await req.json().catch(() => null)
    const validado = validarMision(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const m = validado.data
    const { data, error } = await sb
      .from('student_missions')
      .update({ title: m.title, description: m.description, points: m.points, active: m.active })
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select(CAMPOS)
      .maybeSingle()
    if (error) return NextResponse.json({ error: `No se pudo guardar la misión: ${error.message}` }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Misión no encontrada' }, { status: 404 })
    return NextResponse.json({ ok: true, mision: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P4 — Borra una misión. Sus completadas caen en cascada y el trigger retira sus puntos.
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Misión no válida' }, { status: 400 })
    const { data, error } = await sb
      .from('student_missions')
      .delete()
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select('id')
      .maybeSingle()
    if (error) return NextResponse.json({ error: `No se pudo borrar la misión: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, eliminada: !!data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
