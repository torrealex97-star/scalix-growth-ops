import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarHitoManual } from '@/lib/students/seguimiento'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

async function formacionDelTenant(sb: ReturnType<typeof servicioFormaciones>, tenantId: string, id: string) {
  const { data, error } = await sb
    .from('student_formations')
    .select('id')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return { existe: !!data, error }
}

// P2 — Marca un hito manual (primer módulo, clase asistida o primer resultado). Los automáticos
// (acceso entregado y primera conexión) los escribe el trigger y aquí no se pueden marcar.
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
    const body = await req.json().catch(() => null)
    const validado = validarHitoManual((body as { milestone?: unknown } | null)?.milestone)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const hito = validado.data

    const formacion = await formacionDelTenant(sb, t.tenantId, id)
    if (formacion.error) {
      return NextResponse.json({ error: `No se pudo leer la formación: ${formacion.error.message}` }, { status: 500 })
    }
    if (!formacion.existe) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })

    const { data: existente, error: existenteError } = await sb
      .from('student_formation_milestones')
      .select('id, milestone, achieved_at, source')
      .eq('tenant_id', t.tenantId)
      .eq('formation_id', id)
      .eq('milestone', hito)
      .maybeSingle()
    if (existenteError) {
      return NextResponse.json({ error: `No se pudo leer el hito: ${existenteError.message}` }, { status: 500 })
    }
    if (existente) return NextResponse.json({ ok: true, hito: existente, ya_existia: true })

    const { data, error } = await sb
      .from('student_formation_milestones')
      .insert({
        tenant_id: t.tenantId,
        formation_id: id,
        milestone: hito,
        source: 'manual',
        created_by: t.userId,
      })
      .select('id, milestone, achieved_at, source')
      .single()
    if (error) {
      if (error.code === '23505') {
        const { data: yaEsta } = await sb
          .from('student_formation_milestones')
          .select('id, milestone, achieved_at, source')
          .eq('tenant_id', t.tenantId)
          .eq('formation_id', id)
          .eq('milestone', hito)
          .maybeSingle()
        if (yaEsta) return NextResponse.json({ ok: true, hito: yaEsta, ya_existia: true })
      }
      return NextResponse.json({ error: `No se pudo guardar el hito: ${error.message}` }, { status: 500 })
    }
    return NextResponse.json({ ok: true, hito: data }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P2 — Desmarca un hito manual marcado por error. Los automáticos no se tocan.
export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    const validado = validarHitoManual(req.nextUrl.searchParams.get('milestone'))
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const hito = validado.data

    const formacion = await formacionDelTenant(sb, t.tenantId, id)
    if (formacion.error) {
      return NextResponse.json({ error: `No se pudo leer la formación: ${formacion.error.message}` }, { status: 500 })
    }
    if (!formacion.existe) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })

    const { data: existente, error: leerError } = await sb
      .from('student_formation_milestones')
      .select('id, source')
      .eq('tenant_id', t.tenantId)
      .eq('formation_id', id)
      .eq('milestone', hito)
      .maybeSingle()
    if (leerError) return NextResponse.json({ error: `No se pudo leer el hito: ${leerError.message}` }, { status: 500 })
    if (!existente) return NextResponse.json({ ok: true, eliminado: false })
    if ((existente as { source?: string }).source === 'auto') {
      return NextResponse.json({ error: 'Los hitos automáticos no se pueden desmarcar' }, { status: 409 })
    }
    const { error } = await sb
      .from('student_formation_milestones')
      .delete()
      .eq('id', (existente as { id: string }).id)
      .eq('tenant_id', t.tenantId)
      .eq('formation_id', id)
      .eq('source', 'manual')
    if (error) return NextResponse.json({ error: `No se pudo desmarcar el hito: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, eliminado: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
