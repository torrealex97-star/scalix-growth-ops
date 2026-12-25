// Radar por la conexión oficial de Instagram: lee las publicaciones recientes de perfiles profesionales públicos con sus
// visualizaciones (`view_count` de Business Discovery). No gasta créditos; Apify queda de reserva.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchBusinessDiscovery, resolveIgUserId, type CompetitorMedia, type IgConfig } from '@/lib/instagram/client'
import { recordSyncRun, type SyncTrigger } from '@/lib/integrations/sync-runs'
import { parseRadarUsernames, RADAR_AUTO_JOB } from '@/lib/social/radar-auto'

/** Perfiles que se leen de una vez; el resto entra en la siguiente pasada (va primero el leído hace más tiempo). */
export const PERFILES_POR_PASADA = 20
const A_LA_VEZ = 4
/** No se empieza un perfil nuevo si queda menos que esto: una lectura tarda 1-5 s y hay que guardar. */
const MARGEN_MS = 15_000

export type LecturaOficial = {
  leidos: string[]
  fallidos: { usuario: string; motivo: string }[]
  publicaciones: number
  /** Perfiles que no ha dado tiempo a leer. */
  pendientes: number
}

/** El identificador corto del enlace: el mismo que guarda Apify, así una publicación no se duplica por venir de otra vía. */
export function codigoDeEnlace(permalink: string | null | undefined): string | null {
  return permalink?.match(/\/(?:reel|reels|p|tv)\/([^/?#]+)/)?.[1] ?? null
}

/** Solo vídeo: el radar compara visualizaciones y una foto no las tiene. Transcripción y análisis no se tocan. */
export function filasDeVideo(tenantId: string, profileId: string, media: CompetitorMedia[], ahora: string) {
  return media.flatMap((m) => {
    const codigo = codigoDeEnlace(m.permalink)
    if (!codigo || (m.media_product_type !== 'REELS' && m.media_type !== 'VIDEO')) return []
    return [
      {
        tenant_id: tenantId,
        platform: 'instagram',
        external_id: codigo,
        profile_id: profileId,
        content_type: 'reel',
        caption: m.caption ?? null,
        post_url: m.permalink ?? null,
        thumbnail_url: m.thumbnail_url ?? null,
        published_at: m.timestamp ?? null,
        views_count: m.view_count,
        likes_count: m.like_count,
        comments_count: m.comments_count,
        metrics_observed_at: ahora,
        collected_at: ahora,
        source: 'instagram',
      },
    ]
  })
}

/** Los perfiles de «Fuentes» más los escritos en Integraciones, sin la cuenta propia. */
export async function perfilesDelRadar(
  sb: SupabaseClient,
  tenantId: string,
  env: Record<string, string | undefined>
): Promise<string[]> {
  const { data, error } = await sb.from('ig_competitors').select('username').eq('tenant_id', tenantId).limit(200)
  if (error) throw new Error('No se pudieron leer los perfiles que sigues')
  const todos = [...(data ?? []).map((c) => c.username as string), env.APIFY_RADAR_USERNAMES ?? ''].join(' ')
  return parseRadarUsernames(todos, [env.IG_HANDLE], 200)
}

async function leerUno(sb: SupabaseClient, tenantId: string, cfg: IgConfig, igUserId: string, usuario: string) {
  const { profile, media } = await fetchBusinessDiscovery(cfg, igUserId, usuario, 50)
  const ahora = new Date().toISOString()
  const { data, error } = await sb
    .from('social_profiles')
    .upsert(
      {
        tenant_id: tenantId,
        platform: 'instagram',
        username: profile.username.toLowerCase(),
        profile_url: `https://www.instagram.com/${profile.username}/`,
        followers_count: profile.followers_count,
        posts_count: profile.media_count,
        collected_at: ahora,
        source: 'instagram',
      },
      { onConflict: 'tenant_id,platform,username' }
    )
    .select('id')
    .single()
  if (error || !data) throw new Error('no se pudo guardar el perfil')
  const filas = filasDeVideo(tenantId, data.id as string, media, ahora)
  if (filas.length) {
    const { error } = await sb.from('social_posts').upsert(filas, { onConflict: 'tenant_id,platform,external_id' })
    if (error) throw new Error('no se pudieron guardar sus publicaciones')
  }
  return filas.length
}

/** Lee los perfiles que quepan en el plazo. Uno que falla (privado, personal, renombrado) no para a los demás. */
export async function leerRadarOficial(
  sb: SupabaseClient,
  tenantId: string,
  cfg: IgConfig,
  usuarios: string[],
  plazoMs: number
): Promise<LecturaOficial> {
  const { data: previos, error } = await sb
    .from('social_profiles')
    .select('username, collected_at')
    .eq('tenant_id', tenantId)
    .eq('platform', 'instagram')
    .in('username', usuarios)
  if (error) throw new Error('No se pudo comprobar la última lectura del radar')
  const leidoEn = new Map((previos ?? []).map((p) => [String(p.username).toLowerCase(), String(p.collected_at ?? '')]))
  const cola = [...usuarios]
    .sort((a, b) => (leidoEn.get(a) ?? '').localeCompare(leidoEn.get(b) ?? ''))
    .slice(0, PERFILES_POR_PASADA)

  const { id: igUserId } = await resolveIgUserId(cfg)
  const r: LecturaOficial = { leidos: [], fallidos: [], publicaciones: 0, pendientes: 0 }
  while (cola.length && Date.now() < plazoMs - MARGEN_MS) {
    const tanda = cola.splice(0, A_LA_VEZ)
    const hechos = await Promise.allSettled(tanda.map((u) => leerUno(sb, tenantId, cfg, igUserId, u)))
    hechos.forEach((h, i) => {
      if (h.status === 'fulfilled') {
        r.leidos.push(tanda[i])
        r.publicaciones += h.value
      } else r.fallidos.push({ usuario: tanda[i], motivo: h.reason instanceof Error ? h.reason.message : 'error' })
    })
  }
  r.pendientes = usuarios.length - r.leidos.length - r.fallidos.length
  return r
}

/** Lectura con registro y cerrojo: el cron y «Buscar ahora» no pueden pisarse. Solo es un fallo si no se leyó a nadie. */
export function pasadaOficial(
  sb: SupabaseClient,
  tenantId: string,
  cfg: IgConfig,
  usuarios: string[],
  plazoMs: number,
  trigger: SyncTrigger
): Promise<LecturaOficial> {
  return recordSyncRun(
    sb,
    { tenantId, provider: 'instagram', job: RADAR_AUTO_JOB, trigger, secrets: [cfg.token] },
    () => leerRadarOficial(sb, tenantId, cfg, usuarios, plazoMs),
    (r) => ({
      rowsWritten: r.publicaciones,
      failures: r.leidos.length ? [] : r.fallidos.map((f) => `@${f.usuario}: ${f.motivo}`),
      detail: { leidos: r.leidos.length, fallidos: r.fallidos.length, pendientes: r.pendientes },
    })
  )
}
