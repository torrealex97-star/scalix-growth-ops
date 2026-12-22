import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { esUuid, hubVisible } from '@/lib/students/formaciones'
import { primero, servicioFormaciones, type Relacion } from '@/lib/students/formaciones-servidor'
import { validarValoracion } from '@/lib/students/calidad'

export const runtime = 'nodejs'

type FormacionHub = {
  id: string
  tenant_id: string
  access_active: boolean
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    course_access_granted_at: string | null
    course_access_revoked_at: string | null
    contacts?: Relacion<{ tenant_id: string }>
  }>
}

const NO_ENCONTRADO = { error: 'Este enlace no está activo' }
const SIN_CACHE = { 'Cache-Control': 'no-store' }

// P3 — Valoración del alumno desde su hub: nota de la clase (1-5) y del profesor (1-5 opcional)
// con comentario opcional. Misma credencial que el hub (token aleatorio) y mismas reglas de
// visibilidad. Repetir la valoración de una clase la ACTUALIZA (una por formación y sesión).
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-rating:${ipDe(req.headers)}`, 40, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    if (!esUuid(token)) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || !esUuid(body.sessionId)) {
      return NextResponse.json({ error: 'Clase no válida' }, { status: 400, headers: SIN_CACHE })
    }
    const sessionId = body.sessionId
    const sb = servicioFormaciones()

    const { data: formacion, error: formacionError } = await sb
      .from('student_formations')
      .select(
        'id, tenant_id, access_active, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(tenant_id))'
      )
      .eq('hub_token', token)
      .maybeSingle()
    if (formacionError) {
      return NextResponse.json(
        { error: 'No se pudo guardar la valoración. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    if (!formacion) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    const f = formacion as unknown as FormacionHub
    const venta = primero(f.sales)
    const contacto = primero(venta?.contacts)
    if (!venta || venta.tenant_id !== f.tenant_id || !contacto || contacto.tenant_id !== f.tenant_id) {
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }

    const { data: tenant, error: tenantError } = await sb
      .from('tenants')
      .select('id, status')
      .eq('id', f.tenant_id)
      .maybeSingle()
    if (tenantError) {
      return NextResponse.json(
        { error: 'No se pudo guardar la valoración. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    if (!tenant || (tenant as { status?: string }).status !== 'active') {
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }
    const visible = hubVisible(
      { accessActive: f.access_active },
      {
        status: venta.status,
        courseAccessGrantedAt: venta.course_access_granted_at,
        courseAccessRevokedAt: venta.course_access_revoked_at,
      }
    )
    if (!visible) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })

    const { data: sesion, error: sesionError } = await sb
      .from('student_sessions')
      .select('id, teacher')
      .eq('id', sessionId)
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
      .maybeSingle()
    if (sesionError) {
      return NextResponse.json(
        { error: 'No se pudo guardar la valoración. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    if (!sesion) return NextResponse.json({ error: 'Clase no encontrada' }, { status: 404, headers: SIN_CACHE })

    const tieneProfesor = Boolean((sesion as { teacher?: string | null }).teacher)
    const validado = validarValoracion(body, tieneProfesor)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400, headers: SIN_CACHE })
    const v = validado.data

    const { data: guardada, error: upsertError } = await sb
      .from('student_session_ratings')
      .upsert(
        {
          tenant_id: f.tenant_id,
          session_id: sessionId,
          formation_id: f.id,
          class_rating: v.classRating,
          teacher_rating: v.teacherRating,
          comment: v.comment,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id,session_id,formation_id' }
      )
      .select('class_rating, teacher_rating, comment')
      .single()
    if (upsertError) {
      return NextResponse.json(
        { error: 'No se pudo guardar la valoración. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    return NextResponse.json(
      {
        ok: true,
        miValoracion: {
          clase: (guardada as { class_rating: number }).class_rating,
          profesor: (guardada as { teacher_rating: number | null }).teacher_rating,
          comentario: (guardada as { comment: string | null }).comment ?? null,
        },
      },
      { headers: SIN_CACHE }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar la valoración. Inténtalo de nuevo.' },
      { status: 500, headers: SIN_CACHE }
    )
  }
}
