import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { esUuid, hubVisible } from '@/lib/students/formaciones'
import { primero, servicioFormaciones, type Relacion } from '@/lib/students/formaciones-servidor'
import { validarOptin } from '@/lib/students/gamificacion'
import { CAMPOS_CONFIG } from '@/lib/students/gamificacion-servidor'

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

// P4 — Participación VOLUNTARIA en el ranking por cohorte desde el hub. Con `optIn: true` guarda
// el alias visible (nunca nombre ni email); con `optIn: false` sale del ranking. Solo se acepta
// entrar si la subcuenta tiene el ranking activo.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-gamif:${ipDe(req.headers)}`, 60, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    if (!esUuid(token)) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })

    const body = await req.json().catch(() => null)
    const validado = validarOptin(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400, headers: SIN_CACHE })
    const { optIn, alias } = validado.data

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
        { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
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
        { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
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

    if (optIn) {
      const { data: config, error: configError } = await sb
        .from('student_gamification_config')
        .select(CAMPOS_CONFIG)
        .eq('tenant_id', f.tenant_id)
        .maybeSingle()
      if (configError) {
        return NextResponse.json(
          { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
          { status: 500, headers: SIN_CACHE }
        )
      }
      if (!config || (config as { ranking_activo?: boolean }).ranking_activo !== true) {
        return NextResponse.json(
          { error: 'El ranking no está activo en esta formación' },
          { status: 409, headers: SIN_CACHE }
        )
      }
      const { data, error } = await sb
        .from('student_gamification_optin')
        .upsert(
          {
            tenant_id: f.tenant_id,
            formation_id: f.id,
            alias,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'tenant_id,formation_id' }
        )
        .select('alias')
        .single()
      if (error) {
        return NextResponse.json(
          { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
          { status: 500, headers: SIN_CACHE }
        )
      }
      return NextResponse.json(
        { ok: true, optin: { alias: (data as { alias: string }).alias } },
        { headers: SIN_CACHE }
      )
    }

    const { error } = await sb
      .from('student_gamification_optin')
      .delete()
      .eq('tenant_id', f.tenant_id)
      .eq('formation_id', f.id)
    if (error) {
      return NextResponse.json(
        { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    return NextResponse.json({ ok: true, optin: null }, { headers: SIN_CACHE })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar tu preferencia. Inténtalo de nuevo.' },
      { status: 500, headers: SIN_CACHE }
    )
  }
}
