import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarSesion } from '@/lib/students/calidad'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

const CAMPOS = 'id, formation_id, title, kind, module, teacher, held_at, url'

async function sesionDelTenant(sb: ReturnType<typeof servicioFormaciones>, tenantId: string, id: string) {
  const { data, error } = await sb
    .from('student_sessions')
    .select('id, formation_id')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return { existe: !!data, formacionId: (data as { formation_id?: string } | null)?.formation_id ?? null, error }
}

// P3 — Edita una clase. No se cambia de formación por esta vía: si la clase se registró en otra
// formación, se borra y se crea de nuevo (así no quedan valoraciones colgando de la formación vieja).
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Clase no válida' }, { status: 400 })
    const actual = await sesionDelTenant(sb, t.tenantId, id)
    if (actual.error) {
      return NextResponse.json({ error: `No se pudo leer la clase: ${actual.error.message}` }, { status: 500 })
    }
    if (!actual.existe) return NextResponse.json({ error: 'Clase no encontrada' }, { status: 404 })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const validado = validarSesion({ ...(body ?? {}), formationId: actual.formacionId ?? body?.formationId })
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    if (validado.data.formationId !== actual.formacionId) {
      return NextResponse.json({ error: 'La clase no se puede mover a otra formación' }, { status: 400 })
    }
    const s = validado.data
    const { data, error } = await sb
      .from('student_sessions')
      .update({
        title: s.title,
        kind: s.kind,
        module: s.module,
        teacher: s.teacher,
        held_at: s.heldAt,
        url: s.url,
      })
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar la clase: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, sesion: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P3 — Borra una clase. Las valoraciones y la checklist caen con ella (ON DELETE CASCADE).
export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Clase no válida' }, { status: 400 })
    const { data, error } = await sb
      .from('student_sessions')
      .delete()
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select('id')
      .maybeSingle()
    if (error) return NextResponse.json({ error: `No se pudo borrar la clase: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, eliminada: !!data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
