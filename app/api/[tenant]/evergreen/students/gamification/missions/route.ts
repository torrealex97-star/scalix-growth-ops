import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarMision } from '@/lib/students/gamificacion'

export const runtime = 'nodejs'

const CAMPOS = 'id, title, description, points, active, created_at'

// P4 — Crea una misión configurable de la subcuenta (título, descripción y puntos).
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
    const validado = validarMision(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const m = validado.data
    const { data, error } = await sb
      .from('student_missions')
      .insert({
        tenant_id: t.tenantId,
        title: m.title,
        description: m.description,
        points: m.points,
        active: m.active,
        created_by: t.userId,
      })
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo crear la misión: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, mision: data }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
