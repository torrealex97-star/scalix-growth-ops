import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { engagementRate, rankRadarPosts } from '@/lib/social/intelligence'
import { getTenantConfig, getTenantConfigWithFallback } from '@/lib/config'
import { clasificarFormula } from '@/lib/content/hookscore'
import { getInstagramConfig } from '@/lib/instagram/client'
import { SyncBusyError } from '@/lib/integrations/sync-runs'
import { elegirVentana, HORAS, radarParado } from '@/lib/social/radar-estado'
import { isRadarAutoEnabled, RADAR_AUTO_JOB } from '@/lib/social/radar-auto'
import { pasadaOficial, perfilesDelRadar } from '@/lib/social/radar-oficial'

export const runtime = 'nodejs'
export const maxDuration = 60

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']
const COLUMNAS =
  'id, caption, post_url, thumbnail_url, views_count, likes_count, comments_count, shares_count, transcript, analysis_json'
const MINIMO_VISTAS = 2_000

const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !ALLOWED_ROLES.includes(auth.role)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }

  const now = new Date()
  const haceHoras = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
  const pedidas = Number(req.nextUrl.searchParams.get('dias')) * 24
  const sb = svc()
  // Primero las cifras de 90 días (ligeras): la mediana de cada creador se mide con todas sus publicaciones y no solo
  // con las de la ventana. El texto y la transcripción se piden después, solo de las que se enseñan.
  const [{ data, error }, { data: lastRun, error: lastRunError }, env, localConfig] = await Promise.all([
    sb
      .from('social_posts')
      .select('id, published_at, views_count, likes_count, collected_at, social_profiles(username)')
      .eq('tenant_id', auth.tenantId)
      .gte('published_at', haceHoras(HORAS[HORAS.length - 1]))
      .order('published_at', { ascending: false })
      .limit(1000),
    sb
      .from('integration_sync_runs')
      .select('status, started_at, finished_at, error_message')
      .eq('tenant_id', auth.tenantId)
      .eq('job', RADAR_AUTO_JOB)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    getTenantConfigWithFallback(auth.tenantId),
    getTenantConfig(auth.tenantId),
  ])
  if (error) return NextResponse.json({ error: 'No se pudo cargar el radar' }, { status: 500 })
  if (lastRunError) return NextResponse.json({ error: 'No se pudo cargar la salud del radar' }, { status: 500 })

  const cifras = (data || []).map(({ social_profiles, ...post }) => {
    const perfil = Array.isArray(social_profiles) ? social_profiles[0] : social_profiles
    return { ...post, username: (perfil?.username as string | undefined) || null }
  })
  const conVistas = rankRadarPosts(cifras, now).filter((p) => p.views_count != null && p.views_count >= MINIMO_VISTAS)
  const { horas: windowHours, posts: elegidas } = elegirVentana(conVistas, now, pedidas)
  const top = elegidas.slice(0, 50)
  const { data: fichas, error: errorFichas } = top.length
    ? await sb
        .from('social_posts')
        .select(COLUMNAS)
        .eq('tenant_id', auth.tenantId)
        .in(
          'id',
          top.map((p) => p.id)
        )
    : { data: [], error: null }
  if (errorFichas) return NextResponse.json({ error: 'No se pudo cargar el radar' }, { status: 500 })
  const fichaDe = new Map((fichas || []).map((f) => [f.id, f]))
  const windowPosts = cifras.filter((p) => p.published_at && p.published_at >= haceHoras(windowHours))

  const perfiles = await perfilesDelRadar(sb, auth.tenantId, {
    APIFY_RADAR_USERNAMES: localConfig.APIFY_RADAR_USERNAMES,
    IG_HANDLE: localConfig.IG_HANDLE,
  }).catch(() => null)
  if (!perfiles) return NextResponse.json({ error: 'No se pudieron leer los perfiles que sigues' }, { status: 500 })
  const oficial = !!getInstagramConfig(env)
  const automatico = (oficial && perfiles.length > 0) || isRadarAutoEnabled(localConfig.APIFY_RADAR_AUTO_ENABLED)
  let ultimaCorrecta: string | null = null
  if (radarParado(automatico, lastRun, null)) {
    const { data: correcta, error: errorCorrecta } = await sb
      .from('integration_sync_runs')
      .select('started_at')
      .eq('tenant_id', auth.tenantId)
      .eq('job', RADAR_AUTO_JOB)
      .eq('status', 'ok')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (errorCorrecta) return NextResponse.json({ error: 'No se pudo cargar la salud del radar' }, { status: 500 })
    ultimaCorrecta = correcta?.started_at || null
  }

  const ranked = top.flatMap((cifra) => {
    const ficha = fichaDe.get(cifra.id)
    if (!ficha) return []
    const texto = ficha.caption?.split('\n')[0]
    return [
      {
        ...cifra,
        ...ficha,
        hook_formula: texto ? clasificarFormula(texto) : null,
        engagement_rate: engagementRate({
          views: ficha.views_count,
          likes: ficha.likes_count,
          comments: ficha.comments_count,
          shares: ficha.shares_count,
        }),
      },
    ]
  })
  const observed = windowPosts.filter((post) => post.views_count != null).length
  const latestObservedAt = cifras.reduce<string | null>((latest, post) => {
    if (!post.collected_at) return latest
    return !latest || Date.parse(post.collected_at) > Date.parse(latest) ? post.collected_at : latest
  }, null)
  return NextResponse.json({
    windowHours,
    posts: ranked,
    health: {
      total: ranked.length,
      metricsCoverage: windowPosts.length ? Math.round((observed / windowPosts.length) * 100) : 0,
      status:
        windowPosts.length === 0 ? 'insufficient_data' : observed / windowPosts.length >= 0.8 ? 'healthy' : 'partial',
      generatedAt: now.toISOString(),
      latestObservedAt,
    },
    automation: {
      enabled: automatico,
      parado: radarParado(automatico, lastRun, ultimaCorrecta),
      configuredTargets: perfiles.length,
      oficial,
      lastRunStatus: lastRun?.status || null,
      lastRunAt: lastRun?.finished_at || lastRun?.started_at || null,
    },
  })
}

/** «Buscar virales ahora»: lee los perfiles que sigue la subcuenta por la conexión oficial de Instagram. Sin créditos. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const plazo = Date.now() + 50_000
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !ALLOWED_ROLES.includes(auth.role)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }
  const sb = svc()
  try {
    const [env, local] = await Promise.all([
      getTenantConfigWithFallback(auth.tenantId, true),
      getTenantConfig(auth.tenantId),
    ])
    const cfg = getInstagramConfig(env)
    if (!cfg)
      return NextResponse.json({ error: 'Conecta Instagram en Integraciones para poder buscar.' }, { status: 400 })
    const perfiles = await perfilesDelRadar(sb, auth.tenantId, {
      APIFY_RADAR_USERNAMES: local.APIFY_RADAR_USERNAMES,
      IG_HANDLE: local.IG_HANDLE,
    })
    if (!perfiles.length) {
      return NextResponse.json({ error: 'Añade en «Competidores» los perfiles que quieres vigilar.' }, { status: 400 })
    }
    const r = await pasadaOficial(sb, auth.tenantId, cfg, perfiles, plazo, 'manual')
    return NextResponse.json({ ...r, fallidos: r.fallidos.map((f) => f.usuario) })
  } catch (e) {
    if (e instanceof SyncBusyError) {
      return NextResponse.json({ error: 'Ya se está buscando. Espera un momento.' }, { status: 409 })
    }
    console.error('[social/radar POST]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Instagram no ha respondido. Prueba en unos minutos.' }, { status: 502 })
  }
}
