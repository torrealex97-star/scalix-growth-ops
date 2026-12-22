import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { resolverFormacionHubPublica } from '@/lib/students/resenas-servidor'
import { validarResena } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const NO_ENCONTRADO = { error: 'Este enlace no está activo' }
const SIN_CACHE = { 'Cache-Control': 'no-store' }
const CAMPOS = 'id, status, rating, title, body, use_permission, publish_landing, submitted_at'

// P5 — Reseña escrita del alumno desde su hub. Solo se acepta si hay una solicitud abierta
// (creada al conseguir el hito `primer_resultado` o pedida a mano por el equipo). El permiso de
// uso es opcional; publicar en landing exige darlo.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-review:${ipDe(req.headers)}`, 30, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    const body = await req.json().catch(() => null)
    const validado = validarResena(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400, headers: SIN_CACHE })
    const r = validado.data

    const sb = servicioFormaciones()
    const hub = await resolverFormacionHubPublica(sb, token)
    if (!hub.ok) {
      if (hub.status === 500) {
        return NextResponse.json(
          { error: 'No se pudo guardar tu reseña. Inténtalo de nuevo.' },
          { status: 500, headers: SIN_CACHE }
        )
      }
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }
    const f = hub.formacion

    const { data: filas, error: filasError } = await sb
      .from('student_reviews')
      .select('id, status')
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
      .order('requested_at', { ascending: false })
      .order('id', { ascending: true })
    if (filasError) {
      return NextResponse.json(
        { error: 'No se pudo guardar tu reseña. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    const lista = (filas ?? []) as { id: string; status: string }[]
    const abierta = lista.find((x) => x.status === 'solicitada')
    if (!abierta) {
      return NextResponse.json(
        {
          error:
            lista.length > 0
              ? 'Ya nos enviaste tu opinión. Gracias.'
              : 'Todavía no hay una solicitud de reseña para esta formación.',
        },
        { status: 409, headers: SIN_CACHE }
      )
    }

    const { data, error } = await sb
      .from('student_reviews')
      .update({
        status: 'recibida',
        rating: r.rating,
        title: r.title,
        body: r.body,
        use_permission: r.usePermission,
        publish_landing: r.publishLanding,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', abierta.id)
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
      .eq('status', 'solicitada')
      .select(CAMPOS)
      .maybeSingle()
    if (error) {
      return NextResponse.json(
        { error: 'No se pudo guardar tu reseña. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    if (!data) {
      return NextResponse.json({ error: 'Ya nos enviaste tu opinión. Gracias.' }, { status: 409, headers: SIN_CACHE })
    }
    return NextResponse.json({ ok: true, resena: data }, { headers: SIN_CACHE })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar tu reseña. Inténtalo de nuevo.' },
      { status: 500, headers: SIN_CACHE }
    )
  }
}
