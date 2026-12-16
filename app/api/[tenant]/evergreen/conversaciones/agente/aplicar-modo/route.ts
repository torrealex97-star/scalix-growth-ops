import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from '@/lib/conversaciones/config'
import { CANALES_IA, horasDeVentana } from '@/lib/conversaciones/ventana'

export const runtime = 'nodejs'

const TOPE = 500

// «Aplicar el modo a las conversaciones que ya están abiertas». Al encender el agente, las conversaciones NUEVAS
// nacen con su modo; las que ya existían siguen con la IA apagada. Este botón las pone en el modo actual del agente,
// SOLO las abiertas con IA apagada y con la ventana de respuesta aún abierta (el resto no se podrían contestar):
// nunca toca resueltas, aplazadas ni las que una persona ya atiende, y nunca pasa de lo que el agente permite.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !(ROLES_IA as readonly string[]).includes(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const cuerpo = (await req.json().catch(() => null)) as { modo?: unknown } | null
  if (cuerpo?.modo !== 'borrador' && cuerpo?.modo !== 'autonomo')
    return NextResponse.json({ error: 'Modo no válido' }, { status: 400 })
  const modo = cuerpo.modo

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: ajuste, error: errAjuste } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', sesion.tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  if (errAjuste) return NextResponse.json({ error: 'No se pudo leer la configuración' }, { status: 500 })
  const { config } = leerConfigAgente((ajuste as { value?: string } | null)?.value ?? null)
  if (!config.activo) return NextResponse.json({ error: 'Enciende primero el agente' }, { status: 409 })
  if (modo === 'autonomo' && !config.permitirAutonomo)
    return NextResponse.json({ error: 'El modo autónomo no está permitido en esta subcuenta' }, { status: 409 })

  // Ventana de la IA (la más corta de los canales autorizados: nunca se enciende una conversación que ya no se puede contestar).
  const horas = Math.min(...CANALES_IA.map((c) => horasDeVentana(c, 'ia') ?? 24))
  const desde = new Date(Date.now() - horas * 3_600_000).toISOString()
  const { data: candidatas, error: errBusca } = await sb
    .from('conversations')
    .select('id')
    .eq('tenant_id', sesion.tenantId)
    .eq('status', 'abierta')
    .eq('ai_mode', 'off')
    .in('channel', [...CANALES_IA])
    .gte('last_inbound_at', desde)
    .limit(TOPE)
  if (errBusca) return NextResponse.json({ error: 'No se pudieron leer las conversaciones' }, { status: 500 })
  const ids = ((candidatas ?? []) as { id: string }[]).map((c) => c.id)
  if (ids.length === 0) return NextResponse.json({ aplicadas: 0, parcial: false })

  const { error: errUp } = await sb
    .from('conversations')
    .update({ ai_mode: modo, status: 'pendiente', snoozed_until: null, updated_at: new Date().toISOString() })
    .eq('tenant_id', sesion.tenantId)
    .eq('status', 'abierta')
    .eq('ai_mode', 'off')
    .in('id', ids)
  if (errUp) return NextResponse.json({ error: 'No se pudo aplicar el modo' }, { status: 500 })

  // Auditoría por conversación (misma forma que el cambio manual) y una huella global. Si fallan no se revierte.
  const { error: errEv } = await sb.from('conversation_events').insert(
    ids.map((id) => ({
      tenant_id: sesion.tenantId,
      conversation_id: id,
      actor_user_id: sesion.userId,
      kind: 'modo_ia',
      data: { de: 'off', a: modo, masivo: true },
    }))
  )
  if (errEv) console.error('[conversaciones-agente] modo masivo sin eventos:', errEv.message)
  const { error: errAudit } = await sb.from('audit_logs').insert({
    tenant_id: sesion.tenantId,
    actor_user_id: sesion.userId,
    entity_type: 'conversaciones_agente',
    entity_id: sesion.tenantId,
    action: 'aplicar_modo',
    new_values: { modo, conversaciones: ids.length },
  })
  if (errAudit) console.error('[conversaciones-agente] modo masivo sin auditoría:', errAudit.message)
  return NextResponse.json({ aplicadas: ids.length, parcial: ids.length >= TOPE })
}
