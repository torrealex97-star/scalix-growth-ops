import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { generarHooks } from '@/lib/ai/claude'
import { tenantAiEnv } from '@/lib/ai/provider'
import { contextoParaIA, readStylePrompt } from '@/lib/app-settings'
import { aperturasConDatos, TEMA_MAXIMO } from '@/lib/content/hooks'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']

// De un tema a cinco ganchos. Solo escribe cuando alguien lo pide: no guarda nada.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!t.role || !ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const { tema, formato } = await req.json()
    const texto = typeof tema === 'string' ? tema.trim().slice(0, TEMA_MAXIMO) : ''
    if (texto.length < 5) return NextResponse.json({ error: 'Escribe de qué quieres hablar' }, { status: 400 })

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const [negocio, estilo, reels, env] = await Promise.all([
      contextoParaIA(t.tenantId),
      readStylePrompt(t.tenantId),
      sb
        .from('ig_media')
        .select('id, views, transcript, ai_analysis, caption')
        .eq('tenant_id', t.tenantId)
        .gt('views', 0)
        .order('views', { ascending: false })
        .limit(15),
      tenantAiEnv(t.tenantId),
    ])
    const hooks = await generarHooks(
      {
        tema: texto,
        largo: formato === 'largo',
        businessContext: negocio,
        styleBlock: estilo || undefined,
        queFunciono: aperturasConDatos(reels.data ?? []).map((x) => x.frase),
      },
      env
    )
    return NextResponse.json({ hooks })
  } catch (err) {
    console.error('[api/instagram/hooks]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error inesperado' }, { status: 500 })
  }
}
