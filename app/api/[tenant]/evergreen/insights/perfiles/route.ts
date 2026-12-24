import { createClient as clienteServicio } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { leerPerfiles, type CitaPedida } from '@/lib/insights/perfiles-datos'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES = ['admin', 'director', 'manager', 'marketing', 'setter', 'closer']
const MAX_CITAS = 3000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// POST { citas: { id, fuente, campana }[] } → qué tienen en común quienes asisten y quienes compran, de esas citas (las del filtro que
// hay en pantalla). RLS decide cuáles puede leer quien pregunta. Las frases literales, solo admin y director.
const etiqueta = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300
const esCita = (c: unknown): c is CitaPedida => {
  const x = c as Partial<CitaPedida> | null
  return typeof x?.id === 'string' && UUID.test(x.id) && etiqueta(x.fuente) && etiqueta(x.campana)
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.isSuperAdmin && !ROLES.includes(auth.role ?? ''))
    return NextResponse.json({ error: 'No tienes permiso para ver esto.' }, { status: 403 })
  const cuerpo = (await req.json().catch(() => null)) as { citas?: unknown } | null
  const citas = cuerpo?.citas
  if (!Array.isArray(citas) || citas.length > MAX_CITAS || !citas.every(esCita))
    return NextResponse.json({ error: 'Lista de agendas no válida.' }, { status: 400 })
  try {
    const servicio = clienteServicio(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const conFrases = auth.isSuperAdmin || ['admin', 'director'].includes(auth.role ?? '')
    return NextResponse.json(await leerPerfiles(await createClient(), servicio, auth.tenantId, citas, conFrases), {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error' }, { status: 500 })
  }
}
