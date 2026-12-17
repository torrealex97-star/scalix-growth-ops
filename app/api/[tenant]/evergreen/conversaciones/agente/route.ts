import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import {
  aGuardable,
  CLAVE_CONFIG_AGENTE,
  configConModo,
  leerConfigAgente,
  type ModoAgente,
} from '@/lib/conversaciones/config'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { marcadoresPendientes } from '@/lib/conversaciones/guion'
import { leerGuionActivo } from '@/lib/conversaciones/guion-bd'

export const runtime = 'nodejs'

const permitido = (rol: string) => (ROLES_IA as readonly string[]).includes(rol)
const MODOS: readonly ModoAgente[] = ['off', 'borrador', 'autonomo']
const HISTORIAL_MAX = 10

const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Configuración del agente de setting de ESTA subcuenta. Solo administración (decide si una IA habla en nombre
// del negocio). Lo que llega se pasa SIEMPRE por la lectura segura: no se guarda nada que el agente no pueda leer.
// GET   → configuración + guion + últimas versiones de las instrucciones (para poder volver atrás).
// PUT   → guarda TODO (ajustes, guion e instrucciones).
// PATCH → cambia SOLO el modo (apagado / borrador / autónomo) sin tocar lo demás: el interruptor de la cabecera no
//         puede guardar a medias lo que la persona esté editando.

async function leerGuardado(sb: SupabaseClient, tenantId: string) {
  const { data, error } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  return { error, completa: leerConfigAgente((data as { value?: string } | null)?.value ?? null) }
}

/** Guarda y deja auditoría. La auditoría no puede revertir lo guardado: su fallo se ve a log. */
async function guardar(sb: SupabaseClient, tenantId: string, userId: string, entrada: unknown) {
  const valor = aGuardable(entrada)

  // Puerta de activación: con marcadores `[COMPLETAR: …]` sin resolver en el guion el agente no se enciende (hablaría
  // con un guion a medias), sea cual sea el modo al que se pase. Apagarlo siempre se permite. Vive aquí, no en cada ruta,
  // para que el guardado completo (PUT) y el interruptor de modo (PATCH) la cumplan igual.
  if (leerConfigAgente(valor).config.activo) {
    const guion = await leerGuionActivo(sb, tenantId)
    if (!guion.ok) return { ok: false as const, respuesta: NextResponse.json({ error: guion.error }, { status: 500 }) }
    const pendientes = guion.texto ? marcadoresPendientes(guion.texto) : []
    if (pendientes.length > 0)
      return {
        ok: false as const,
        respuesta: NextResponse.json(
          { error: 'El guion tiene partes sin completar: rellénalas antes de activar el agente.', pendientes },
          { status: 409 }
        ),
      }
  }
  const { error } = await sb.from('integration_settings').upsert(
    {
      tenant_id: tenantId,
      key: CLAVE_CONFIG_AGENTE,
      value: valor,
      is_secret: false,
      label: 'Configuración del agente de IA de setting (conversaciones)',
    },
    { onConflict: 'tenant_id,key' }
  )
  if (error) return { ok: false as const, respuesta: undefined }
  const completa = leerConfigAgente(valor)
  const { error: errAudit } = await sb.from('audit_logs').insert({
    tenant_id: tenantId,
    actor_user_id: userId,
    entity_type: 'conversaciones_agente',
    entity_id: tenantId,
    action: 'update',
    new_values: {
      activo: completa.config.activo,
      permitirAutonomo: completa.config.permitirAutonomo,
      modoNuevas: completa.config.modoNuevas,
      instrucciones: completa.guion.instrucciones ?? '',
      // De la información de la empresa solo queda el tamaño: el texto vive en la configuración, no en la auditoría.
      infoEmpresaCaracteres: (completa.guion.infoEmpresa ?? '').length,
      temasProhibidos: completa.guion.temasProhibidos ?? [],
    },
  })
  if (errAudit) console.error('[conversaciones-agente] guardado sin auditoría:', errAudit.message)
  return { ok: true as const, completa }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const sb = svc()
  const { error, completa } = await leerGuardado(sb, sesion.tenantId)
  // Un fallo de lectura no puede pintar la configuración por defecto (agente apagado).
  if (error) return NextResponse.json({ error: `No se pudo leer la configuración: ${error.message}` }, { status: 500 })

  // Versiones anteriores de las instrucciones (la auditoría ya las guarda): permiten «volver a esta versión».
  // Si no se pueden leer, el historial queda vacío: no bloquea la edición.
  const { data: filas } = await sb
    .from('audit_logs')
    .select('created_at,new_values')
    .eq('tenant_id', sesion.tenantId)
    .eq('entity_type', 'conversaciones_agente')
    .order('created_at', { ascending: false })
    .limit(40)
  const vistas = new Set<string>()
  const historial: { fecha: string; instrucciones: string }[] = []
  for (const f of (filas ?? []) as { created_at: string; new_values: Record<string, unknown> | null }[]) {
    const t = f.new_values?.instrucciones
    if (typeof t !== 'string' || !t.trim() || vistas.has(t)) continue
    vistas.add(t)
    historial.push({ fecha: f.created_at, instrucciones: t })
    if (historial.length >= HISTORIAL_MAX) break
  }
  return NextResponse.json({ ...completa, historial })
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

  const r = await guardar(svc(), sesion.tenantId, sesion.userId, cuerpo)
  if (!r.ok) return r.respuesta ?? NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 })
  return NextResponse.json(r.completa)
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cuerpo = (await req.json().catch(() => null)) as { modo?: unknown } | null
  const modo = MODOS.find((m) => m === cuerpo?.modo)
  if (!modo) return NextResponse.json({ error: 'Modo no válido' }, { status: 400 })

  const sb = svc()
  const { error, completa } = await leerGuardado(sb, sesion.tenantId)
  // Sin poder leer lo guardado no se sabe qué se estaría pisando: no se escribe.
  if (error) return NextResponse.json({ error: `No se pudo leer la configuración: ${error.message}` }, { status: 500 })
  const r = await guardar(sb, sesion.tenantId, sesion.userId, {
    ...configConModo(completa.config, modo),
    ...completa.guion,
  })
  if (!r.ok) return r.respuesta ?? NextResponse.json({ error: 'No se pudo guardar' }, { status: 500 })
  return NextResponse.json(r.completa)
}
