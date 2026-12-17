import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { guardarGuion, textoDeVersion } from '@/lib/conversaciones/guion-bd'
import { validarGuion } from '@/lib/conversaciones/guion'

export const runtime = 'nodejs'

const permitido = (rol: string) => (ROLES_IA as readonly string[]).includes(rol)

// Restaurar una versión NO reescribe el historial: crea una versión nueva con el texto antiguo y la deja activa.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cuerpo = await req.json().catch(() => null)
  const origen = typeof cuerpo === 'object' && cuerpo !== null ? (cuerpo as { version?: unknown }).version : null
  if (typeof origen !== 'number' || !Number.isInteger(origen) || origen < 1)
    return NextResponse.json({ error: 'Versión no válida' }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const antiguo = await textoDeVersion(sb, sesion.tenantId, origen)
  if (antiguo === null) return NextResponse.json({ error: 'Esa versión no existe' }, { status: 404 })
  const v = validarGuion(antiguo)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 })

  const g = await guardarGuion(sb, sesion.tenantId, sesion.userId ?? null, v.texto)
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: 500 })
  const { error: errAudit } = await sb.from('audit_logs').insert({
    tenant_id: sesion.tenantId,
    actor_user_id: sesion.userId,
    entity_type: 'conversaciones_guion',
    entity_id: sesion.tenantId,
    action: 'restore',
    new_values: { version: g.version, caracteres: v.texto.length, restaurada_de: origen },
  })
  if (errAudit) console.error('[conversaciones-guion] restauración sin auditoría:', errAudit.message)
  return NextResponse.json({ version: g.version })
}
