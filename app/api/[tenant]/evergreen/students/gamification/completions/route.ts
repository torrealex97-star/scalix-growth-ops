import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarCompletada } from '@/lib/students/gamificacion'

export const runtime = 'nodejs'

const CAMPOS = 'mission_id, formation_id, completed_at'

// P4 — Marca una misión como completada por un alumno. El trigger de la base suma sus puntos una
// sola vez; repetir la petición devuelve la completada existente sin duplicar nada.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = await req.json().catch(() => null)
    const validado = validarCompletada(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const { missionId, formationId } = validado.data

    const [misionRes, formacionRes] = await Promise.all([
      sb.from('student_missions').select('id').eq('id', missionId).eq('tenant_id', t.tenantId).maybeSingle(),
      sb.from('student_formations').select('id').eq('id', formationId).eq('tenant_id', t.tenantId).maybeSingle(),
    ])
    if (misionRes.error || formacionRes.error) {
      return NextResponse.json({ error: 'No se pudo comprobar la misión o la formación' }, { status: 500 })
    }
    if (!misionRes.data) return NextResponse.json({ error: 'Misión no encontrada' }, { status: 404 })
    if (!formacionRes.data) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })

    const { data, error } = await sb
      .from('student_mission_completions')
      .insert({
        tenant_id: t.tenantId,
        mission_id: missionId,
        formation_id: formationId,
        created_by: t.userId,
      })
      .select(CAMPOS)
      .single()
    if (error) {
      if (error.code === '23505') {
        const { data: existente } = await sb
          .from('student_mission_completions')
          .select(CAMPOS)
          .eq('tenant_id', t.tenantId)
          .eq('mission_id', missionId)
          .eq('formation_id', formationId)
          .maybeSingle()
        if (existente) return NextResponse.json({ ok: true, completada: existente, ya_existia: true })
      }
      return NextResponse.json({ error: `No se pudo marcar la misión: ${error.message}` }, { status: 500 })
    }
    return NextResponse.json({ ok: true, completada: data, ya_existia: false }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P4 — Quita la marca de misión completada. El trigger retira los puntos de esa misión.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const missionId = req.nextUrl.searchParams.get('missionId')
    const formationId = req.nextUrl.searchParams.get('formationId')
    if (!esUuid(missionId) || !esUuid(formationId)) {
      return NextResponse.json({ error: 'Misión o formación no válida' }, { status: 400 })
    }
    const { data, error } = await sb
      .from('student_mission_completions')
      .delete()
      .eq('tenant_id', t.tenantId)
      .eq('mission_id', missionId)
      .eq('formation_id', formationId)
      .select('mission_id')
      .maybeSingle()
    if (error) return NextResponse.json({ error: `No se pudo quitar la misión: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, eliminada: !!data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
