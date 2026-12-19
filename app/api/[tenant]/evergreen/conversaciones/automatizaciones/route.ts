import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import {
  actualizarAutomatizacion,
  crearAutomatizacion,
  eliminarAutomatizacion,
  listarAutomatizaciones,
} from '@/lib/conversaciones/automatizaciones-bd'

export const runtime = 'nodejs'

const permitido = (rol: string) => (ROLES_IA as readonly string[]).includes(rol)
const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Automatizaciones de conversaciones de ESTA subcuenta. Solo administración (igual que la configuración del agente):
// deciden qué mensajes salen en nombre del negocio. El tenant sale SIEMPRE de la sesión, nunca del cuerpo.
//   GET    → lista de reglas (activas e inactivas).
//   POST   → crea una regla (el JSON se valida en servidor con `leerAutomatizacion`).
//   PUT    → actualiza una regla existente (id en el cuerpo).
//   DELETE → borra una regla (`?id=…`).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const r = await listarAutomatizaciones(svc(), sesion.tenantId)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 })
  return NextResponse.json({ automatizaciones: r.automatizaciones, ...(r.sinMigracion ? { sinMigracion: true } : {}) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cuerpo = await req.json().catch(() => null)
  const r = await crearAutomatizacion(svc(), sesion.tenantId, sesion.userId ?? null, cuerpo)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ automatizacion: r.automatizacion }, { status: 201 })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cuerpo = await req.json().catch(() => null)
  if (typeof cuerpo !== 'object' || cuerpo === null)
    return NextResponse.json({ error: 'Petición no válida' }, { status: 400 })
  const id = (cuerpo as { id?: unknown }).id
  if (typeof id !== 'string') return NextResponse.json({ error: 'Falta el identificador' }, { status: 400 })
  const r = await actualizarAutomatizacion(svc(), sesion.tenantId, sesion.userId ?? null, id, cuerpo)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ automatizacion: r.automatizacion })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const id = req.nextUrl.searchParams.get('id') ?? ''
  const r = await eliminarAutomatizacion(svc(), sesion.tenantId, sesion.userId ?? null, id)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
