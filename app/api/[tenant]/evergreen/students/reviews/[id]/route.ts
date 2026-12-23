import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarModeracion } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const CAMPOS =
  'id, formation_id, milestone, status, rating, title, body, use_permission, publish_landing, requested_at, submitted_at, reviewed_at'

// P5 — Modera una reseña escrita: aprobar o rechazar y, si hay permiso de uso, publicar o no en
// la landing. Solo se modera lo que el alumno ya respondió.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Reseña no válida' }, { status: 400 })
    const body = await req.json().catch(() => null)
    const validado = validarModeracion(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const m = validado.data

    const { data: actual, error: actualError } = await sb
      .from('student_reviews')
      .select('id, status, use_permission')
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (actualError) return NextResponse.json({ error: 'No se pudo leer la reseña' }, { status: 500 })
    if (!actual) return NextResponse.json({ error: 'Reseña no encontrada' }, { status: 404 })
    const fila = actual as { id: string; status: string; use_permission: boolean }
    if (fila.status === 'solicitada') {
      return NextResponse.json({ error: 'Todavía no hay respuesta del alumno' }, { status: 409 })
    }
    if (m.publishLanding === true && !fila.use_permission) {
      return NextResponse.json({ error: 'La reseña no tiene permiso de uso' }, { status: 400 })
    }
    const publishLanding = m.status === 'rechazada' ? false : m.publishLanding

    const { data, error } = await sb
      .from('student_reviews')
      .update({
        status: m.status,
        ...(publishLanding !== null ? { publish_landing: publishLanding } : {}),
        reviewed_at: new Date().toISOString(),
        reviewed_by: t.userId,
      })
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar la reseña: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, resena: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
