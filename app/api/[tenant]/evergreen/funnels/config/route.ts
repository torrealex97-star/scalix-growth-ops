import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { getTenantConfig } from '@/lib/config'
import { FUNNELS_CONFIG_KEY, STAGE_CATALOG, defaultStageKeys, parseFunnelsConfig } from '@/lib/funnels/config'
import { FUNNEL_DEFS, FUNNEL_FAMILIES, type FunnelFamily } from '@/lib/funnels/definitions'

export const runtime = 'nodejs'

function svc() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

function puedeConfigurar(session: { isSuperAdmin: boolean; role: string | null }): boolean {
  return session.isSuperAdmin || session.role === 'admin' || session.role === 'director'
}

// GET /api/[tenant]/evergreen/funnels/config
// Devuelve la configuración guardada, el catálogo cerrado de pasos, los pasos por defecto de
// cada familia (los de los SOPs) y las opciones reales de campañas y vídeos VSL de la subcuenta.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requirePantalla(tenant, '/funnels')
  if ('error' in session) return session.error
  try {
    const cfg = await getTenantConfig(session.tenantId)
    const parsed = parseFunnelsConfig(cfg[FUNNELS_CONFIG_KEY] ?? null)
    const config = 'config' in parsed ? parsed.config : {}
    const sb = svc()

    const [campanasRes, videosRes] = await Promise.all([
      sb.from('campaigns').select('id, name').eq('tenant_id', session.tenantId).order('name').limit(500),
      sb
        .from('vsl_videos')
        .select('id, name')
        .eq('tenant_id', session.tenantId)
        .is('deleted_at', null)
        .order('name')
        .limit(200),
    ])

    const families = FUNNEL_FAMILIES.map((f: FunnelFamily) => ({
      key: f,
      label: FUNNEL_DEFS[f].label,
      description: FUNNEL_DEFS[f].description,
      defaults: defaultStageKeys(f),
    }))

    return NextResponse.json({
      canManage: puedeConfigurar(session),
      config,
      catalog: STAGE_CATALOG,
      families,
      campaigns: campanasRes.error
        ? []
        : ((campanasRes.data ?? []) as { id: string; name: string | null }[]).map((c) => ({
            id: String(c.id),
            name: c.name ?? String(c.id),
          })),
      campaignsError: campanasRes.error?.message ?? null,
      vslVideos: videosRes.error
        ? []
        : ((videosRes.data ?? []) as { id: string; name: string | null }[]).map((v) => ({
            id: String(v.id),
            name: v.name ?? String(v.id),
          })),
      vslVideosError: videosRes.error?.message ?? null,
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo leer la configuración de funnels' },
      { status: 500 }
    )
  }
}

// PUT /api/[tenant]/evergreen/funnels/config — guarda la configuración de la subcuenta.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requirePantalla(tenant, '/funnels')
  if ('error' in session) return session.error
  if (!puedeConfigurar(session)) {
    return NextResponse.json({ error: 'Solo admin o dirección pueden configurar los funnels' }, { status: 403 })
  }

  const body = (await req.json().catch(() => null)) as { config?: unknown } | null
  const validated = parseFunnelsConfig(body?.config ?? null)
  if ('error' in validated) return NextResponse.json({ error: validated.error }, { status: 400 })

  const sb = svc()
  try {
    const { data, error } = await sb
      .from('integration_settings')
      .upsert(
        {
          tenant_id: session.tenantId,
          key: FUNNELS_CONFIG_KEY,
          value: JSON.stringify(validated.config),
          is_secret: false,
          label: 'Configuración de pasos, campañas y VSL de Funnels',
          updated_by: session.userId,
        },
        { onConflict: 'tenant_id,key' }
      )
      .select('key')
    if (error) throw error
    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'La configuración no se pudo guardar (0 filas afectadas)' }, { status: 500 })
    }
    // La config se cachea 30 s por subcuenta: se fuerza la relectura para que el siguiente cálculo
    // use ya los pasos y filtros nuevos.
    await getTenantConfig(session.tenantId, true)
    return NextResponse.json({ ok: true, config: validated.config })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo guardar la configuración' },
      { status: 500 }
    )
  }
}
