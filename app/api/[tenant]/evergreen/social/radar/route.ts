import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { engagementRate, rankRadarPosts } from '@/lib/social/intelligence'
import { getTenantConfig } from '@/lib/config'
import { radarParado } from '@/lib/social/radar-estado'
import { isRadarAutoEnabled, parseRadarUsernames, RADAR_AUTO_JOB } from '@/lib/social/radar-auto'

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']
const COLUMNAS =
  'id, platform, external_id, profile_id, caption, post_url, thumbnail_url, published_at, views_count, likes_count, comments_count, shares_count, transcript, collected_at, source, analysis_status, analysis_json, social_profiles(username, display_name)'
const MINIMO_VISTAS = 2_000
/** Un múltiplo de 2 es la misma marca «outlier» de la pantalla. */
const DESTACA = 2

const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !ALLOWED_ROLES.includes(auth.role)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }

  const now = new Date()
  const since48h = new Date(now.getTime() - 48 * 3_600_000).toISOString()
  const sb = svc()
  const [{ data, error }, { data: lastRun, error: lastRunError }, localConfig] = await Promise.all([
    sb
      .from('social_posts')
      .select(COLUMNAS)
      .eq('tenant_id', auth.tenantId)
      .gte('published_at', since48h)
      .order('views_count', { ascending: false, nullsFirst: false })
      .limit(250),
    sb
      .from('integration_sync_runs')
      .select('status, started_at, finished_at, error_message')
      .eq('tenant_id', auth.tenantId)
      .eq('job', RADAR_AUTO_JOB)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    getTenantConfig(auth.tenantId),
  ])
  if (error) return NextResponse.json({ error: 'No se pudo cargar el radar' }, { status: 500 })
  if (lastRunError) return NextResponse.json({ error: 'No se pudo cargar la salud del radar' }, { status: 500 })

  const conPerfil = (posts: NonNullable<typeof data>) =>
    posts.map((post) => {
      const profile = Array.isArray(post.social_profiles) ? post.social_profiles[0] : post.social_profiles
      return { ...post, username: profile?.username || null, display_name: profile?.display_name || null }
    })
  const normalized = conPerfil(data || [])
  const last24h = normalized.filter(
    (post) => post.published_at && new Date(post.published_at).getTime() >= now.getTime() - 24 * 3_600_000
  )
  const tieneVistas = (post: { views_count: number | null }) =>
    post.views_count != null && post.views_count >= MINIMO_VISTAS
  let windowHours = last24h.length >= 15 ? 24 : 48
  let windowPosts = windowHours === 24 ? last24h : normalized
  let candidatos = rankRadarPosts(windowPosts.filter(tieneVistas), now)

  // Sin nada reciente se enseña lo que más destacó en 90 días, y la pantalla lo dice. La mediana de cada creador
  // se calcula con todas sus publicaciones de la ventana, no solo con las de muchas vistas.
  if (!candidatos.length) {
    const { data: antiguas, error: errorAntiguas } = await sb
      .from('social_posts')
      .select(COLUMNAS)
      .eq('tenant_id', auth.tenantId)
      .gte('published_at', new Date(now.getTime() - 90 * 24 * 3_600_000).toISOString())
      .order('published_at', { ascending: false })
      .limit(500)
    if (errorAntiguas) return NextResponse.json({ error: 'No se pudo cargar el radar' }, { status: 500 })
    const posts = conPerfil(antiguas || [])
    const destacan = rankRadarPosts(posts, now).filter((p) => tieneVistas(p) && (p.outlier_score ?? 0) >= DESTACA)
    if (destacan.length) {
      windowHours = 90 * 24
      windowPosts = posts
      candidatos = destacan
    }
  }

  const automatico = isRadarAutoEnabled(localConfig.APIFY_RADAR_AUTO_ENABLED)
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

  const ranked = candidatos.slice(0, 50).map((post) => ({
    ...post,
    engagement_rate: engagementRate({
      views: post.views_count,
      likes: post.likes_count,
      comments: post.comments_count,
      shares: post.shares_count,
    }),
  }))
  const observed = windowPosts.filter((post) => post.views_count != null).length
  const configuredTargets = parseRadarUsernames(localConfig.APIFY_RADAR_USERNAMES, [localConfig.IG_HANDLE], 10)
  const latestObservedAt = windowPosts.reduce<string | null>((latest, post) => {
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
      configuredTargets: configuredTargets.length,
      lastRunStatus: lastRun?.status || null,
      lastRunAt: lastRun?.finished_at || lastRun?.started_at || null,
    },
  })
}
