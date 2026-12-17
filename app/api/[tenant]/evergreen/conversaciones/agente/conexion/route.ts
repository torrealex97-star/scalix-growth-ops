import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import type { EstadoConexion } from '@/lib/conversaciones/preparacion'
import { diagnosticarGhl } from '@/lib/ghl/diagnostico'
import {
  CLAVE_DIAGNOSTICO_WEBHOOK,
  leerDiagnosticoWebhook,
  type DiagnosticoWebhook,
} from '@/lib/conversaciones/diagnostico-webhook'

export const runtime = 'nodejs'
export const maxDuration = 20

// Estado REAL de la conexión del agente con GoHighLevel, para el asistente de conexión de «Agente de IA».
// Nunca devuelve un valor secreto: solo si existe. Es barato (una lectura de config en caché y un `limit 1`) porque
// la pantalla lo consulta cada pocos segundos MIENTRAS espera el primer mensaje. Los permisos del token se
// comprueban solo si se piden (`?permisos=1`): son llamadas a GHL y solo las dispara un botón.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !(ROLES_IA as readonly string[]).includes(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const cfg = await getTenantConfigWithFallback(sesion.tenantId)
  const token = (cfg.GHL_API_TOKEN || '').trim()
  const locationId = (cfg.GHL_LOCATION_ID || '').trim()

  const { data: ultimo, error } = await sb
    .from('conversation_messages')
    .select('sent_at')
    .eq('tenant_id', sesion.tenantId)
    .eq('direction', 'entrante')
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  // Un fallo de lectura no es «no ha llegado nada»: si dijéramos eso, la persona rehacería una conexión que funciona.
  if (error) return NextResponse.json({ error: 'No se pudo comprobar si llegan mensajes' }, { status: 500 })

  // Último cuerpo incompleto de GHL. Solo se enseña si es MÁS NUEVO que el último mensaje bueno: si después llegó uno
  // correcto, el problema ya está resuelto y mostrarlo sería ruido.
  let diagnostico: DiagnosticoWebhook | null = null
  const { data: diag } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', sesion.tenantId)
    .eq('key', CLAVE_DIAGNOSTICO_WEBHOOK)
    .maybeSingle()
  const leido = leerDiagnosticoWebhook((diag as { value?: string } | null)?.value ?? null)
  const ultimaEn = (ultimo as { sent_at?: string } | null)?.sent_at ?? null
  if (leido && (!ultimaEn || Date.parse(leido.en) > Date.parse(ultimaEn))) diagnostico = leido

  let permisoConversaciones: EstadoConexion['permisoConversaciones'] = 'no_comprobado'
  if (req.nextUrl.searchParams.get('permisos') === '1' && token && locationId) {
    const caps = await diagnosticarGhl({ token, locationId })
    const c = caps.find((x) => x.id === 'conversaciones')
    permisoConversaciones = c?.estado === 'ok' ? 'ok' : c?.estado === 'sin_permiso' ? 'sin_permiso' : 'error'
  }

  const estado: EstadoConexion = {
    tokenConfigurado: !!token,
    locationConfigurado: !!locationId,
    secretoConfigurado: !!(cfg.GHL_WEBHOOK_SECRET || process.env.GHL_WEBHOOK_SECRET),
    permisoConversaciones,
    ultimoEntranteEn: (ultimo as { sent_at?: string } | null)?.sent_at ?? null,
  }
  return NextResponse.json({ ...estado, diagnostico })
}
