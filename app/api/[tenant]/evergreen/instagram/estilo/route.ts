import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { validarMedicionVisual } from '@/lib/social/reel-style'

export const runtime = 'nodejs'

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']
const TABLAS = ['ig_media', 'ig_competitor_media'] as const
type Tabla = (typeof TABLAS)[number]

// Guarda la medición VISUAL de un reel (cortes, transiciones, color) que el navegador calculó sobre
// los píxeles del vídeo. Medir en el navegador cuesta cero en servidor (sin ffmpeg ni egress de la
// función); aquí solo se valida y se fusiona en ai_analysis.estilo_visual — sin columna nueva.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ALLOWED_ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const body = (await req.json().catch(() => null)) as { tabla?: string; id?: string; medicion?: unknown } | null
  const tabla = TABLAS.find((x) => x === body?.tabla) as Tabla | undefined
  if (!tabla || !body?.id) return NextResponse.json({ error: 'Falta el reel' }, { status: 400 })
  const medicion = validarMedicionVisual(body.medicion)
  if (!medicion) return NextResponse.json({ error: 'Medición no válida' }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await sb
    .from(tabla)
    .select('id, ai_analysis')
    .eq('tenant_id', t.tenantId)
    .eq('id', body.id)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Reel no encontrado' }, { status: 404 })
  // Sin análisis previo no hay dónde colgarlo (y la lista pintaría un análisis vacío): primero se transcribe.
  if (!data.ai_analysis || typeof data.ai_analysis !== 'object') {
    return NextResponse.json(
      { error: 'Transcribe y analiza el reel antes de medir su estilo visual.' },
      { status: 409 }
    )
  }
  const ai_analysis = { ...(data.ai_analysis as Record<string, unknown>), estilo_visual: medicion }
  const { error: upErr } = await sb.from(tabla).update({ ai_analysis }).eq('tenant_id', t.tenantId).eq('id', data.id)
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
  return NextResponse.json({ ok: true, ai_analysis })
}
