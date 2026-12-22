import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarModeracionVideo } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const CAMPOS =
  'id, formation_id, video_url, use_permission, publish_landing, status, submitted_at, reviewed_at, reviewed_by'

// P5 — Modera un vídeo testimonio: aprobar o rechazar y, si hay permiso de uso, publicar o no en
// la landing. Es independiente de la reseña escrita.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Vídeo no válido' }, { status: 400 })
    const body = await req.json().catch(() => null)
    const validado = validarModeracionVideo(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const m = validado.data

    const { data: actual, error: actualError } = await sb
      .from('student_video_testimonials')
      .select('id, use_permission')
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (actualError) return NextResponse.json({ error: 'No se pudo leer el vídeo' }, { status: 500 })
    if (!actual) return NextResponse.json({ error: 'Vídeo no encontrado' }, { status: 404 })
    if (m.publishLanding === true && !(actual as { use_permission: boolean }).use_permission) {
      return NextResponse.json({ error: 'El vídeo no tiene permiso de uso' }, { status: 400 })
    }
    const publishLanding = m.status === 'rechazado' ? false : m.publishLanding

    const { data, error } = await sb
      .from('student_video_testimonials')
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
    if (error) return NextResponse.json({ error: `No se pudo guardar el vídeo: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, video: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
