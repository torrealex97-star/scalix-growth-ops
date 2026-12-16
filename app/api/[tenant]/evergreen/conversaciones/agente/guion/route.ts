import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { guardarGuion, listarVersionesGuion } from '@/lib/conversaciones/guion-bd'
import { validarGuion } from '@/lib/conversaciones/guion'

export const runtime = 'nodejs'

const permitido = (rol: string) => (ROLES_IA as readonly string[]).includes(rol)

// Guion del agente de ESTA subcuenta (texto largo versionado). Solo administración: gobierna lo que una IA dice en
// nombre del negocio. El tenant sale SIEMPRE de la sesión, nunca del cuerpo.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const r = await listarVersionesGuion(sb, sesion.tenantId)
  // Un fallo de lectura no puede pintarse como «sin guion»: el editor ofrecería sobrescribir uno que sí existe.
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 })
  return NextResponse.json({ activa: r.activa, versiones: r.versiones })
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
  const v = validarGuion((cuerpo as { texto?: unknown }).texto)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const g = await guardarGuion(sb, sesion.tenantId, sesion.userId ?? null, v.texto)
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: 500 })
  const { error: errAudit } = await sb.from('audit_logs').insert({
    tenant_id: sesion.tenantId,
    actor_user_id: sesion.userId,
    entity_type: 'conversaciones_guion',
    entity_id: sesion.tenantId,
    action: 'update',
    new_values: { version: g.version, caracteres: v.texto.length },
  })
  // El guion ya se guardó; la auditoría no puede revertirlo, así que su fallo se ve a log.
  if (errAudit) console.error('[conversaciones-guion] guardado sin auditoría:', errAudit.message)
  return NextResponse.json({ version: g.version })
}
