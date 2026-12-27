import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { esUuid, hubVisible } from '@/lib/students/formaciones'
import { primero, servicioFormaciones, type Relacion } from '@/lib/students/formaciones-servidor'
import { esEventoProgreso, HITO_POR_EVENTO } from '@/lib/students/progreso'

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

// P7 — Avance automático del cliente desde su hub: abrir un recurso marca «Primer módulo» y abrir
// una clase marca «Clase asistida». Idempotente (un hito por formación) y con la misma credencial
// y reglas de visibilidad que el hub. No recibe datos personales ni de otra formación.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-progreso:${ipDe(req.headers)}`, 60, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    if (!esUuid(token)) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || !esEventoProgreso(body.evento) || !esUuid(body.id)) {
      return NextResponse.json({ error: 'Evento no válido' }, { status: 400, headers: SIN_CACHE })
    }
    const evento = body.evento
    const objetoId = body.id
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
        { error: 'No se pudo guardar tu avance. Inténtalo de nuevo.' },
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
        { error: 'No se pudo guardar tu avance. Inténtalo de nuevo.' },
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

    // El objeto debe existir y pertenecer a ESTA formación: no se marca un hito con un id ajeno.
    const tabla = evento === 'recurso_abierto' ? 'student_hub_resources' : 'student_sessions'
    const { data: objeto, error: objetoError } = await sb
      .from(tabla)
      .select('id')
      .eq('id', objetoId)
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
      .maybeSingle()
    if (objetoError) {
      return NextResponse.json(
        { error: 'No se pudo guardar tu avance. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    if (!objeto) return NextResponse.json({ error: 'No encontrado' }, { status: 404, headers: SIN_CACHE })

    const hito = HITO_POR_EVENTO[evento]
    const { error: hitoError } = await sb.from('student_formation_milestones').upsert(
      {
        tenant_id: f.tenant_id,
        formation_id: f.id,
        milestone: hito,
        achieved_at: new Date().toISOString(),
        source: 'auto',
      },
      { onConflict: 'tenant_id,formation_id,milestone', ignoreDuplicates: true }
    )
    if (hitoError) {
      return NextResponse.json(
        { error: 'No se pudo guardar tu avance. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    return NextResponse.json({ ok: true, hito }, { headers: SIN_CACHE })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar tu avance. Inténtalo de nuevo.' },
      { status: 500, headers: SIN_CACHE }
    )
  }
}
