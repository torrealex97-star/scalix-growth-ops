import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { ROLES_GESTION } from '@/lib/conversaciones/acciones'
import { esLiderazgo, puedeAsignarLibres } from '@/lib/conversaciones/asignacion'
import { equipoDeConversaciones } from '@/lib/conversaciones/equipo'

export const runtime = 'nodejs'

async function contexto(tenant: string) {
  const sesion = await requirePantalla(tenant, '/conversaciones')
  if ('error' in sesion) return { error: sesion.error }
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_GESTION as readonly string[]).includes(rol))
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  try {
    return { sesion, rol, sb, equipo: await equipoDeConversaciones(sb, sesion.tenantId) }
  } catch {
    return { error: NextResponse.json({ error: 'No se pudo leer el equipo' }, { status: 500 }) }
  }
}

// Quién puede llevar conversaciones, cuántas no lleva nadie y a quién se las puede dar de golpe quien pregunta.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const c = await contexto((await params).tenant)
  if (c.error) return c.error
  const { count, error } = await c.sb
    .from('conversations')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', c.sesion.tenantId)
    .is('assignee_id', null)
  if (error) return NextResponse.json({ error: 'No se pudieron contar las conversaciones' }, { status: 500 })
  return NextResponse.json({
    sinAsignar: count ?? 0,
    lidera: esLiderazgo(c.rol),
    equipo: c.equipo.map(({ id, nombre, rol }) => ({
      id,
      nombre,
      rol,
      puedeTodas: puedeAsignarLibres({ rol: c.rol, userId: c.sesion.userId, destino: id, equipo: c.equipo }),
    })),
  })
}

// Da a una persona TODAS las que no lleva nadie. Nunca toca una que ya tenga responsable.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const c = await contexto((await params).tenant)
  if (c.error) return c.error
  const cuerpo = (await req.json().catch(() => null)) as { usuarioId?: unknown } | null
  const destino = typeof cuerpo?.usuarioId === 'string' ? cuerpo.usuarioId : ''
  if (!puedeAsignarLibres({ rol: c.rol, userId: c.sesion.userId, destino, equipo: c.equipo }))
    return NextResponse.json({ error: 'No puedes asignar todas a esa persona' }, { status: 403 })

  const { data, error } = await c.sb
    .from('conversations')
    .update({ assignee_id: destino, updated_at: new Date().toISOString() })
    .eq('tenant_id', c.sesion.tenantId)
    .is('assignee_id', null)
    .select('id')
  if (error) return NextResponse.json({ error: 'No se pudieron asignar' }, { status: 500 })
  const ids = ((data ?? []) as { id: string }[]).map((f) => f.id)
  if (ids.length > 0) {
    const { error: errEvento } = await c.sb.from('conversation_events').insert(
      ids.map((id) => ({
        tenant_id: c.sesion.tenantId,
        conversation_id: id,
        actor_user_id: c.sesion.userId,
        kind: 'asignacion',
        data: { de: null, a: destino, lote: true },
      }))
    )
    if (errEvento) console.error('[conversaciones] asignación en lote sin bitácora:', errEvento.message)
  }
  return NextResponse.json({ ok: true, asignadas: ids.length })
}
