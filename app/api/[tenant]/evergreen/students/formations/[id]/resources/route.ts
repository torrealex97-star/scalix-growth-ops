import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid, validarRecurso } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

const CAMPOS_RECURSO = 'id, formation_id, step_id, kind, title, description, url, position, created_at'

async function formacionDeTenant(
  sb: ReturnType<typeof servicioFormaciones>,
  tenantId: string,
  formationId: string
): Promise<boolean | null> {
  const { data, error } = await sb
    .from('student_formations')
    .select('id')
    .eq('id', formationId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) return null
  return !!data
}

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    const pertenece = await formacionDeTenant(sb, t.tenantId, id)
    if (pertenece === null) return NextResponse.json({ error: 'No se pudo leer la formación' }, { status: 500 })
    if (!pertenece) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })
    const { data, error } = await sb
      .from('student_hub_resources')
      .select(CAMPOS_RECURSO)
      .eq('tenant_id', t.tenantId)
      .eq('formation_id', id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
    if (error)
      return NextResponse.json({ error: `No se pudieron cargar los recursos: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, recursos: data ?? [] })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    const pertenece = await formacionDeTenant(sb, t.tenantId, id)
    if (pertenece === null) return NextResponse.json({ error: 'No se pudo leer la formación' }, { status: 500 })
    if (!pertenece) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })
    const body = (await req.json().catch(() => null)) as (Record<string, unknown> & { position?: unknown }) | null
    const validado = validarRecurso(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const data = validado.data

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

    let position = data.position
    if (body?.position === undefined || body?.position === null || body?.position === '') {
      const { data: ultimo, error: posError } = await sb
        .from('student_hub_resources')
        .select('position')
        .eq('tenant_id', t.tenantId)
        .eq('formation_id', id)
        .order('position', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (posError) return NextResponse.json({ error: 'No se pudo calcular la posición del recurso' }, { status: 500 })
      position = ((ultimo as { position?: number } | null)?.position ?? -1) + 1
    }

    const { data: creado, error } = await sb
      .from('student_hub_resources')
      .insert({
        tenant_id: t.tenantId,
        formation_id: id,
        step_id: data.stepId,
        kind: data.kind,
        title: data.title,
        description: data.description,
        url: data.url,
        position,
        created_by: t.userId,
      })
      .select(CAMPOS_RECURSO)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar el recurso: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, recurso: creado }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
