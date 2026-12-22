import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid, validarFormacion } from '@/lib/students/formaciones'
import {
  CAMPOS_FORMACION,
  mapearFormacion,
  servicioFormaciones,
  type FormacionCruda,
} from '@/lib/students/formaciones-servidor'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })

    const { data: actual, error: leerError } = await sb
      .from('student_formations')
      .select(CAMPOS_FORMACION)
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .eq('sales.tenant_id', t.tenantId)
      .eq('sales.contacts.tenant_id', t.tenantId)
      .eq('sales.products.tenant_id', t.tenantId)
      .maybeSingle()
    if (leerError)
      return NextResponse.json({ error: `No se pudo leer la formación: ${leerError.message}` }, { status: 500 })
    if (!actual) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })
    const formacion = actual as unknown as FormacionCruda
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null

    if (body?.action === 'regenerar_token') {
      const { data: renovada, error } = await sb
        .from('student_formations')
        .update({ hub_token: randomUUID() })
        .eq('id', id)
        .eq('tenant_id', t.tenantId)
        .select(CAMPOS_FORMACION)
        .single()
      if (error)
        return NextResponse.json({ error: `No se pudo regenerar el enlace: ${error.message}` }, { status: 500 })
      return NextResponse.json({ ok: true, formacion: mapearFormacion(renovada as unknown as FormacionCruda) })
    }

    if (body?.saleId !== undefined && body.saleId !== formacion.sale_id) {
      return NextResponse.json({ error: 'No se puede cambiar el alumno de una formación' }, { status: 400 })
    }
    const merged = {
      saleId: formacion.sale_id,
      programName: body?.programName !== undefined ? body.programName : formacion.program_name,
      edition: body?.edition !== undefined ? body.edition : formacion.edition,
      cohort: body?.cohort !== undefined ? body.cohort : formacion.cohort,
      startDate: body?.startDate !== undefined ? body.startDate : formacion.start_date,
      sourcePlatform: body?.sourcePlatform !== undefined ? body.sourcePlatform : formacion.source_platform,
      accessUrl: body?.accessUrl !== undefined ? body.accessUrl : formacion.access_url,
      accessActive: body?.accessActive !== undefined ? body.accessActive : formacion.access_active,
    }
    const validado = validarFormacion(merged)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const data = validado.data

    const { data: actualizada, error } = await sb
      .from('student_formations')
      .update({
        program_name: data.programName,
        edition: data.edition,
        cohort: data.cohort,
        start_date: data.startDate,
        source_platform: data.sourcePlatform,
        access_url: data.accessUrl,
        access_active: data.accessActive,
      })
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select(CAMPOS_FORMACION)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar la formación: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, formacion: mapearFormacion(actualizada as unknown as FormacionCruda) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    const { data, error } = await sb
      .from('student_formations')
      .delete()
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select('id')
    if (error)
      return NextResponse.json({ error: `No se pudo eliminar la formación: ${error.message}` }, { status: 500 })
    if (!data || data.length === 0) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
