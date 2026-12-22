import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { resolverFormacionHubPublica } from '@/lib/students/resenas-servidor'
import { validarVideoTestimonio } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const NO_ENCONTRADO = { error: 'Este enlace no está activo' }
const SIN_CACHE = { 'Cache-Control': 'no-store' }
const CAMPOS = 'id, video_url, use_permission, publish_landing, status, submitted_at'
const ERROR_GUARDAR = { error: 'No se pudo guardar tu vídeo. Inténtalo de nuevo.' }

// P5 — Vídeo testimonio del alumno desde su hub (enlace https subido o externo). Uno por
// formación; reenviarlo lo deja de nuevo en revisión. No es una reseña: va en su propia tabla.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-testimonial:${ipDe(req.headers)}`, 20, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    const body = await req.json().catch(() => null)
    const validado = validarVideoTestimonio(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400, headers: SIN_CACHE })
    const v = validado.data

    const sb = servicioFormaciones()
    const hub = await resolverFormacionHubPublica(sb, token)
    if (!hub.ok) {
      if (hub.status === 500) return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }
    const f = hub.formacion
    const ahora = new Date().toISOString()

    const { data, error } = await sb
      .from('student_video_testimonials')
      .upsert(
        {
          tenant_id: f.tenant_id,
          formation_id: f.id,
          video_url: v.videoUrl,
          use_permission: v.usePermission,
          publish_landing: v.publishLanding,
          status: 'recibido',
          submitted_at: ahora,
          reviewed_at: null,
          reviewed_by: null,
          updated_at: ahora,
        },
        { onConflict: 'tenant_id,formation_id' }
      )
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
    return NextResponse.json({ ok: true, video: data }, { headers: SIN_CACHE })
  } catch {
    return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
  }
}

// P5 — El alumno quita su vídeo testimonio (si cambia de opinión o retira el permiso).
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-testimonial:${ipDe(req.headers)}`, 20, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    const sb = servicioFormaciones()
    const hub = await resolverFormacionHubPublica(sb, token)
    if (!hub.ok) {
      if (hub.status === 500) return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }
    const f = hub.formacion
    const { data, error } = await sb
      .from('student_video_testimonials')
      .delete()
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
      .select('id')
      .maybeSingle()
    if (error) return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
    return NextResponse.json({ ok: true, eliminado: !!data }, { headers: SIN_CACHE })
  } catch {
    return NextResponse.json(ERROR_GUARDAR, { status: 500, headers: SIN_CACHE })
  }
}
