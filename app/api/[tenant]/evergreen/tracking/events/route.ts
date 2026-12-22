import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getTenantConfig } from '@/lib/config'
import { claveValida } from '@/lib/tracking/clave'

export const runtime = 'nodejs'

const eventSchema = z.object({
  event_id: z.string().trim().min(1).max(200),
  event_name: z.string().trim().min(1).max(100),
  occurred_at: z.string().datetime({ offset: true }),
  source: z.string().trim().min(1).max(100),
  schema_version: z.string().trim().max(30).default('1.0'),
  idempotency_key: z.string().trim().min(1).max(250),
  visitor_id: z.string().uuid().nullable().optional(),
  session_id: z.string().uuid().nullable().optional(),
  touchpoint_id: z.string().uuid().nullable().optional(),
  contact_id: z.string().uuid().nullable().optional(),
  appointment_id: z.string().uuid().nullable().optional(),
  sale_id: z.string().uuid().nullable().optional(),
  revenue: z.number().finite().nullable().optional(),
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((v) => v.toUpperCase())
    .nullable()
    .optional(),
  consent_snapshot: z.record(z.string(), z.unknown()),
  properties: z.record(z.string(), z.unknown()).default({}),
})

// Endpoint de ingesta PÚBLICO: lo llaman píxeles/scripts de tracking sin sesión de
// usuario, autenticados solo con el secreto compartido TRACKING_INGEST_KEY (igual que
// los webhooks). No hay cookie de sesión que resolver con requireTenant(), así que el
// tenant se resuelve aquí directamente a partir del slug de la ruta con el cliente
// service-role, verificando que exista y esté activo.
export async function POST(request: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant: tenantSlug } = await params
  const recibido = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  // Sin cabecera no hay nada que comparar: se corta antes de tocar la BD.
  if (!recibido) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const parsed = eventSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Evento inválido', details: parsed.error.flatten().fieldErrors }, { status: 422 })
  }

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: tenantRow } = await supabase.from('tenants').select('id, status').eq('slug', tenantSlug).maybeSingle()
  // La clave válida es la que la persona guarda en Integraciones → Tracking y atribución (por subcuenta)
  // o, como respaldo global, la variable de entorno. Antes solo se miraba el entorno: una clave guardada
  // en la pantalla nunca autenticaba nada. Se responde 401 igual si la subcuenta no existe, para no
  // revelar qué slugs existen a quien no tiene clave.
  const claveSubcuenta = tenantRow ? ((await getTenantConfig(tenantRow.id)).TRACKING_INGEST_KEY ?? '') : ''
  if (!claveValida(recibido, [claveSubcuenta, process.env.TRACKING_INGEST_KEY ?? ''])) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  if (!tenantRow || tenantRow.status !== 'active') {
    return NextResponse.json({ error: 'Subcuenta no encontrada' }, { status: 404 })
  }

  const { data, error } = await supabase
    .from('canonical_events')
    .upsert(
      { ...parsed.data, tenant_id: tenantRow.id, processing_status: 'received' },
      { onConflict: 'tenant_id,source,idempotency_key', ignoreDuplicates: true }
    )
    .select('id,event_id,event_name,received_at,processing_status')
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: 'No se pudo registrar el evento' }, { status: 500 })
  }

  return NextResponse.json({ accepted: true, duplicate: !data, event: data ?? null }, { status: data ? 201 : 200 })
}
