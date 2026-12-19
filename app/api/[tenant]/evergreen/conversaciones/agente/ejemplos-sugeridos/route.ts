import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from '@/lib/conversaciones/config'
import { sugerirEjemplos, type BorradorAprobado, type MensajeLeido } from '@/lib/conversaciones/ejemplos-sugeridos'

export const runtime = 'nodejs'
export const maxDuration = 20

const TOPE_BORRADORES = 60

// Ejemplos candidatos a partir de los últimos borradores APROBADOS (con las correcciones de la persona). Solo lectura,
// solo admin/director y solo cuando se pide con el botón (nunca por sondeo): 4 lecturas acotadas por subcuenta.
export async function GET(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !(ROLES_IA as readonly string[]).includes(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const tenantId = sesion.tenantId

  const { data: cfg, error: errCfg } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  if (errCfg) return NextResponse.json({ error: 'No se pudo leer la configuración' }, { status: 500 })
  const { guion } = leerConfigAgente((cfg as { value?: string } | null)?.value ?? null)

  const { data: evs, error: errEv } = await sb
    .from('conversation_events')
    .select('id,conversation_id,data')
    .eq('tenant_id', tenantId)
    .eq('kind', 'borrador')
    .eq('data->>estado', 'aprobado')
    .order('created_at', { ascending: false })
    .limit(TOPE_BORRADORES)
  if (errEv) return NextResponse.json({ error: 'No se pudieron leer los borradores' }, { status: 500 })
  const filas = (evs ?? []) as { id: string; conversation_id: string; data: Record<string, unknown> | null }[]
  if (filas.length === 0) return NextResponse.json({ sugerencias: [], borradoresAprobados: 0 })

  const conversaciones = [...new Set(filas.map((f) => f.conversation_id))]
  const { data: aprob, error: errAprob } = await sb
    .from('conversation_events')
    .select('data')
    .eq('tenant_id', tenantId)
    .eq('kind', 'borrador_aprobado')
    .in('conversation_id', conversaciones)
    .limit(TOPE_BORRADORES * 2)
  if (errAprob) return NextResponse.json({ error: 'No se pudieron leer las aprobaciones' }, { status: 500 })
  const respuestaDe = new Map<string, string>()
  for (const a of (aprob ?? []) as { data: { evento_id?: unknown; respuesta_id?: unknown } | null }[])
    if (typeof a.data?.evento_id === 'string' && typeof a.data?.respuesta_id === 'string')
      respuestaDe.set(a.data.evento_id, a.data.respuesta_id)

  const borradores: BorradorAprobado[] = filas.map((f) => ({
    id: f.id,
    conversationId: f.conversation_id,
    texto: typeof f.data?.texto === 'string' ? f.data.texto : '',
    mensajeId: typeof f.data?.mensaje_id === 'string' ? f.data.mensaje_id : null,
    respuestaId: respuestaDe.get(f.id) ?? null,
  }))
  const externos = [...new Set(borradores.flatMap((b) => [b.mensajeId, b.respuestaId]).filter((x): x is string => !!x))]
  const { data: msgs, error: errMsg } = await sb
    .from('conversation_messages')
    .select('external_id,conversation_id,body')
    .eq('tenant_id', tenantId)
    .in('conversation_id', conversaciones)
    .in('external_id', externos)
    .limit(externos.length)
  if (errMsg) return NextResponse.json({ error: 'No se pudieron leer los mensajes' }, { status: 500 })

  return NextResponse.json({
    borradoresAprobados: filas.length,
    sugerencias: sugerirEjemplos(borradores, (msgs ?? []) as MensajeLeido[], guion),
  })
}
