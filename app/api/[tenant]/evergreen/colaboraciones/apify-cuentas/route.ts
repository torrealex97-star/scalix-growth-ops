import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import {
  actualizarCuentaApify,
  crearCuentaApify,
  eliminarCuentaApify,
  listarCuentasApifyPublicas,
} from '@/lib/colaboraciones/apify-cuentas'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES_PERMITIDOS = ['admin', 'director', 'manager', 'marketing']

function svc(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function requireRole(tenantSlug: string) {
  const t = await requireTenant(tenantSlug)
  if ('error' in t) return { error: t.error }
  if (!t.role || !ROLES_PERMITIDOS.includes(t.role)) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  }
  return t
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const sb = svc()
  const env = await getTenantConfigWithFallback(auth.tenantId, true)
  const res = await listarCuentasApifyPublicas(sb, auth.tenantId, env)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 500 })
  return NextResponse.json({
    cuentas: res.cuentas,
    configurado: res.cuentas.some((c) => c.estado === 'activa' && !c.indescifrable),
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Payload inválido' }, { status: 400 })
  const res = await crearCuentaApify(svc(), auth.tenantId, auth.userId, {
    etiqueta: body.etiqueta,
    titular: body.titular,
    token: body.token,
  })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true, cuenta: res.cuenta })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const body = (await req.json().catch(() => null)) as { id?: unknown; accion?: unknown } | null
  if (!body || typeof body.id !== 'string' || !body.id || body.id.length > 80) {
    return NextResponse.json({ error: 'Falta la cuenta de Apify' }, { status: 400 })
  }
  const accion = body.accion
  if (accion !== 'probar' && accion !== 'pausar' && accion !== 'activar') {
    return NextResponse.json({ error: 'Acción no válida' }, { status: 400 })
  }
  const res = await actualizarCuentaApify(svc(), auth.tenantId, body.id, accion)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({
    ok: true,
    cuenta: res.cuenta,
    probeOk: res.probeOk,
    message: res.message,
  })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const id = new URL(req.url).searchParams.get('id')
  if (!id || id.length > 80) {
    return NextResponse.json({ error: 'Falta la cuenta de Apify' }, { status: 400 })
  }
  const res = await eliminarCuentaApify(svc(), auth.tenantId, auth.userId, id)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true })
}
