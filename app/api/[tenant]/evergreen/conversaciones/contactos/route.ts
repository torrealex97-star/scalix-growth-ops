import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePantalla } from '@/lib/auth/requirePantalla'

export const runtime = 'nodejs'

const TOPE = 100
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Con quién habla cada conversación de la bandeja. Una setter puede leer las conversaciones, pero la RLS de `contacts` solo
// le deja ver a quien ya tiene cita o venta con ella: hasta entonces la bandeja decía «Sin nombre». Aquí se devuelve SOLO
// el nombre y el usuario de Instagram, y solo de contactos que tienen una conversación en esta subcuenta.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requirePantalla(tenant, '/conversaciones')
  if ('error' in sesion) return sesion.error
  const body = (await req.json().catch(() => null)) as { conversaciones?: unknown } | null
  const ids = Array.isArray(body?.conversaciones)
    ? [...new Set(body.conversaciones)].filter((x): x is string => typeof x === 'string' && UUID.test(x))
    : []
  if (ids.length === 0) return NextResponse.json({ contactos: {} })
  if (ids.length > TOPE) return NextResponse.json({ error: 'Demasiadas conversaciones de una vez' }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await sb
    .from('conversations')
    .select('id, contacts!inner(full_name, instagram, tenant_id)')
    .eq('tenant_id', sesion.tenantId)
    .eq('contacts.tenant_id', sesion.tenantId)
    .in('id', ids)
  if (error) return NextResponse.json({ error: 'No se pudieron leer los nombres' }, { status: 500 })

  type Contacto = { full_name: string | null; instagram: string | null }
  const contactos: Record<string, Contacto> = {}
  for (const fila of (data ?? []) as unknown as { id: string; contacts: Contacto | Contacto[] }[]) {
    const c = Array.isArray(fila.contacts) ? fila.contacts[0] : fila.contacts
    if (c) contactos[fila.id] = { full_name: c.full_name, instagram: c.instagram }
  }
  return NextResponse.json({ contactos })
}
