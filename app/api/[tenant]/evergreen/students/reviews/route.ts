import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarResenasAdmin } from '@/lib/students/resenas-servidor'
import { validarSolicitudResena } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const CAMPOS_RESENA =
  'id, formation_id, milestone, status, rating, title, body, use_permission, publish_landing, requested_at, submitted_at'

// P5 — Pantalla de reseñas, vídeos testimoniales y referidos: todo lo necesario en una lectura.
// Un fallo devuelve 500, nunca listas vacías.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const carga = await cargarResenasAdmin(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    return NextResponse.json({
      ok: true,
      config: carga.config,
      resenas: carga.resenas,
      videos: carga.videos,
      referidos: carga.referidos,
      alumnos: carga.alumnos,
      truncada: carga.truncada,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P5 — Pide una reseña a mano a un alumno (milestone `manual`). Si ya existe, no duplica.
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
    const validado = validarSolicitudResena(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const { formationId } = validado.data

    const { data: formacion, error: formacionError } = await sb
      .from('student_formations')
      .select('id')
      .eq('id', formationId)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (formacionError) {
      return NextResponse.json({ error: 'No se pudo comprobar la formación' }, { status: 500 })
    }
    if (!formacion) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })

    // Una sola solicitud de reseña por formación: si ya existe (automática o manual), no se duplica.
    const { data: existente, error: existenteError } = await sb
      .from('student_reviews')
      .select(CAMPOS_RESENA)
      .eq('tenant_id', t.tenantId)
      .eq('formation_id', formationId)
      .order('requested_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (existenteError) {
      return NextResponse.json({ error: 'No se pudo comprobar la reseña' }, { status: 500 })
    }
    if (existente) return NextResponse.json({ ok: true, resena: existente, ya_existia: true })

    const { data, error } = await sb
      .from('student_reviews')
      .insert({
        tenant_id: t.tenantId,
        formation_id: formationId,
        milestone: 'manual',
        status: 'solicitada',
        created_by: t.userId,
      })
      .select(CAMPOS_RESENA)
      .single()
    if (error) {
      if (error.code === '23505') {
        const { data: reciente } = await sb
          .from('student_reviews')
          .select(CAMPOS_RESENA)
          .eq('tenant_id', t.tenantId)
          .eq('formation_id', formationId)
          .order('requested_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (reciente) return NextResponse.json({ ok: true, resena: reciente, ya_existia: true })
      }
      return NextResponse.json({ error: `No se pudo pedir la reseña: ${error.message}` }, { status: 500 })
    }
    return NextResponse.json({ ok: true, resena: data, ya_existia: false }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
