import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid, validarRecurso } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string; resourceId: string }> }

const CAMPOS_RECURSO = 'id, formation_id, step_id, kind, title, description, url, position, created_at'

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id, resourceId } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id) || !esUuid(resourceId)) {
      return NextResponse.json({ error: 'Recurso no válido' }, { status: 400 })
    }
    const { data: actual, error: leerError } = await sb
      .from('student_hub_resources')
      .select('id, position')
      .eq('id', resourceId)
      .eq('formation_id', id)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (leerError) return NextResponse.json({ error: 'No se pudo leer el recurso' }, { status: 500 })
    if (!actual) return NextResponse.json({ error: 'Recurso no encontrado' }, { status: 404 })
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const validado = validarRecurso(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const data = validado.data
    const posicionFinal =
      body?.position === undefined || body?.position === null || body?.position === ''
        ? Number((actual as { position?: number }).position ?? 0)
        : data.position
    if (data.stepId) {
      const { data: paso, error: pasoError } = await sb
        .from('student_journey_steps')
        .select('id')
        .eq('id', data.stepId)
        .eq('tenant_id', t.tenantId)
        .maybeSingle()
      if (pasoError) return NextResponse.json({ error: 'No se pudo comprobar la etapa' }, { status: 500 })
      if (!paso) return NextResponse.json({ error: 'La etapa no pertenece a esta subcuenta' }, { status: 400 })
    }
    const { data: actualizado, error } = await sb
      .from('student_hub_resources')
      .update({
        step_id: data.stepId,
        kind: data.kind,
        title: data.title,
        description: data.description,
        url: data.url,
        position: posicionFinal,
      })
      .eq('id', resourceId)
      .eq('formation_id', id)
      .eq('tenant_id', t.tenantId)
      .select(CAMPOS_RECURSO)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar el recurso: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, recurso: actualizado })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const { tenant, id, resourceId } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id) || !esUuid(resourceId)) {
      return NextResponse.json({ error: 'Recurso no válido' }, { status: 400 })
    }
    const { data, error } = await sb
      .from('student_hub_resources')
      .delete()
      .eq('id', resourceId)
      .eq('formation_id', id)
      .eq('tenant_id', t.tenantId)
      .select('id')
    if (error) return NextResponse.json({ error: `No se pudo eliminar el recurso: ${error.message}` }, { status: 500 })
    if (!data || data.length === 0) return NextResponse.json({ error: 'Recurso no encontrado' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
