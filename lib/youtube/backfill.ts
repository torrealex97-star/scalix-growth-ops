import type { SupabaseClient } from '@supabase/supabase-js'
import { refreshOwnMediaUrl, type IgConfig } from '@/lib/instagram/client'
import { isYoutubeConfigured, uploadReelToYoutube, fetchVideoStats, type YoutubeEnv } from './client'
import { paqueteShort } from './packaging'

type PendingMedia = {
  caption: string | null
  permalink: string | null
  media_url: string | null
  published_at: string | null
  /** Si el reel ya se analizó, su hook/tema compiten como título del Short. */
  ai_analysis?: { hook?: string; tema?: string } | null
}
type PendingRow = { ig_media_external_id: string; ig_media: PendingMedia | null }

// Encola (status='pending') cualquier reel propio que aún no tenga fila en youtube_uploads.
async function enqueuePendingReels(sb: SupabaseClient, tenantId: string): Promise<void> {
  const { data: allReels, error: reelsErr } = await sb
    .from('ig_media')
    .select('external_id, permalink')
    .eq('tenant_id', tenantId)
    .eq('media_product_type', 'REELS')
    .not('media_url', 'is', null)
  const { data: known, error: knownErr } = await sb
    .from('youtube_uploads')
    .select('ig_media_external_id')
    .eq('tenant_id', tenantId)
  // Si cualquiera de las dos lecturas falla, «lo ya subido» sale vacío y se re-encolaría todo: la
  // misma fila duplicada por cada pasada. No se encola nada y se deja rastro; el cron reintenta.
  // Lo que se aprobó y publicó desde la app ya salió en las redes elegidas: no se espeja aparte. Mientras haya un envío
  // de Instagram sin aclarar no se sabe cuál es su reel, y se espera a la pasada siguiente.
  const { data: propias, error: propiasErr } = await sb
    .from('publicaciones_contenido')
    .select('externo_id, enlace, estado')
    .eq('tenant_id', tenantId)
    .eq('red', 'instagram')
    .in('estado', ['enviando', 'dudosa', 'publicada'])
  const lecturaErr = reelsErr ?? knownErr ?? propiasErr
  if (lecturaErr) {
    console.error('[youtube/backfill] no se pudo comparar lo subido; no se encola nada:', lecturaErr.message)
    return
  }
  if ((propias ?? []).some((p) => p.estado !== 'publicada')) return
  const enlaces = new Set((propias ?? []).map((p) => p.enlace).filter(Boolean))
  const knownSet = new Set([
    ...(known ?? []).map((r) => r.ig_media_external_id),
    ...(propias ?? []).map((p) => p.externo_id),
  ])
  const toEnqueue = (allReels ?? [])
    .filter((r) => !knownSet.has(r.external_id) && !enlaces.has(r.permalink))
    .map((r) => ({ tenant_id: tenantId, ig_media_external_id: r.external_id, status: 'pending' }))
  if (toEnqueue.length) {
    const { error } = await sb.from('youtube_uploads').insert(toEnqueue)
    if (error) console.error('[youtube/backfill] no se pudieron encolar reels pendientes:', error.message)
  }
}

async function loadPendingRows(sb: SupabaseClient, tenantId: string): Promise<PendingRow[]> {
  const { data: pendingUploads } = await sb
    .from('youtube_uploads')
    .select('ig_media_external_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'pending')
  if (!pendingUploads?.length) return []
  const { data: pendingMedia } = await sb
    .from('ig_media')
    // Solo hook/tema del análisis: el JSONB entero lleva la medición palabra a palabra (egress del cron).
    .select(
      'external_id, caption, permalink, media_url, published_at, ai_hook:ai_analysis->>hook, ai_tema:ai_analysis->>tema'
    )
    .eq('tenant_id', tenantId)
    .in(
      'external_id',
      pendingUploads.map((r) => r.ig_media_external_id)
    )
  type FilaMedia = Omit<PendingMedia, 'ai_analysis'> & {
    external_id: string
    ai_hook: string | null
    ai_tema: string | null
  }
  const mediaByExternalId = new Map(
    ((pendingMedia ?? []) as unknown as FilaMedia[]).map(({ ai_hook, ai_tema, ...m }) => [
      m.external_id,
      { ...m, ai_analysis: ai_hook || ai_tema ? { hook: ai_hook ?? undefined, tema: ai_tema ?? undefined } : null },
    ])
  )
  return pendingUploads.map((r) => ({
    ig_media_external_id: r.ig_media_external_id,
    ig_media: mediaByExternalId.get(r.ig_media_external_id) ?? null,
  }))
}

async function uploadOne(
  sb: SupabaseClient,
  cfg: IgConfig,
  tenantId: string,
  row: PendingRow,
  env: YoutubeEnv,
  deadlineMs?: number
): Promise<boolean> {
  const media = row.ig_media
  if (!media) return false

  // CLAIM ATÓMICO pending→uploading: publicar en YouTube es un efecto externo irreversible.
  // Antes se subía primero y se actualizaba el estado después (ignorando el resultado del
  // UPDATE): si el UPDATE fallaba, la fila seguía 'pending' y la siguiente pasada la volvía
  // a seleccionar → vídeo duplicado en YouTube y cuota de API consumida dos veces. Tampoco
  // había protección contra dos ejecuciones solapadas (cron + sync) tomando la misma fila.
  // Si el claim falla, la fila queda 'pending' y lo reintenta una pasada posterior.
  const claimado = await sb
    .from('youtube_uploads')
    .update({
      status: 'uploading' as const,
      error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('ig_media_external_id', row.ig_media_external_id)
    .eq('tenant_id', tenantId)
    .eq('status', 'pending')
    .select('ig_media_external_id')
  if (claimado.error || !claimado.data?.length) return false

  try {
    // media_url de IG expira; la refrescamos justo antes de descargar por si el reel es de hace días.
    const freshUrl = (await refreshOwnMediaUrl(cfg, row.ig_media_external_id)) || media.media_url
    if (!freshUrl) throw new Error('Sin media_url disponible')
    // Packaging con las reglas de yt-package/yt-seo (lib/youtube/packaging.ts), no la primera línea del caption.
    const paquete = paqueteShort({ caption: media.caption, permalink: media.permalink, analysis: media.ai_analysis })
    const result = await uploadReelToYoutube(
      freshUrl,
      paquete.titulo,
      paquete.descripcion,
      env,
      // Descarga + subida acotadas a lo que le queda al sync de Instagram que nos llamó: una subida
      // arrancada a última hora se llevaba la lambda por delante.
      deadlineMs == null ? undefined : Math.max(5_000, deadlineMs - Date.now())
    )
    const { error: markUploadedErr } = await sb
      .from('youtube_uploads')
      .update({
        youtube_video_id: result.videoId,
        status: 'uploaded' as const,
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('ig_media_external_id', row.ig_media_external_id)
      .eq('tenant_id', tenantId)
    // El vídeo YA está en YouTube: si esto falla, la fila se queda 'pending' y el próximo
    // run la vuelve a subir — un Short público duplicado. Log con contexto para poder
    // corregir la fila a mano (marcarla 'uploaded' con este video_id) antes del próximo run.
    if (markUploadedErr)
      console.error(
        `[youtube/backfill] AVISO: reel ${row.ig_media_external_id} subido a YouTube (video ${result.videoId}) pero no se pudo marcar 'uploaded' — se reintentará y subirá DUPLICADO:`,
        markUploadedErr.message
      )
    return true
  } catch (err) {
    const { error: markFailedErr } = await sb
      .from('youtube_uploads')
      .update({
        status: 'failed' as const,
        error: err instanceof Error ? err.message : String(err),
        updated_at: new Date().toISOString(),
      })
      .eq('ig_media_external_id', row.ig_media_external_id)
      .eq('tenant_id', tenantId)
    if (markFailedErr)
      console.error(
        `[youtube/backfill] no se pudo marcar 'failed' el reel ${row.ig_media_external_id}:`,
        markFailedErr.message
      )
    return false
  }
}

// Refresca views/likes/comments de los vídeos ya publicados, para poder mostrarlas en la app.
async function refreshYoutubeStats(sb: SupabaseClient, tenantId: string, env: YoutubeEnv): Promise<void> {
  if (!isYoutubeConfigured(env)) return
  try {
    const { data: uploadedRows } = await sb
      .from('youtube_uploads')
      .select('youtube_video_id')
      .eq('tenant_id', tenantId)
      .eq('status', 'uploaded')
      .not('youtube_video_id', 'is', null)
    const ids = (uploadedRows ?? []).map((r) => r.youtube_video_id as string)
    if (!ids.length) return
    const stats = await fetchVideoStats(ids, env)
    const syncedAt = new Date().toISOString()
    for (const s of stats) {
      const { error: statsErr } = await sb
        .from('youtube_uploads')
        .update({ views: s.views, likes: s.likes, comments: s.comments, stats_synced_at: syncedAt })
        .eq('youtube_video_id', s.videoId)
        .eq('tenant_id', tenantId)
      // Best-effort: si falla, las estadísticas se quedan viejas hasta el próximo refresh.
      if (statsErr) console.warn(`[youtube/backfill] no se pudo refrescar stats de ${s.videoId}:`, statsErr.message)
    }
  } catch {
    /* refresco de métricas opcional */
  }
}

// Espeja a YouTube (Shorts) los reels propios de Instagram. Dos flujos independientes:
// - Reels NUEVOS (publicados después de activar la función, marca en app_settings): se suben
//   siempre, sin límite, cada vez que corre el sync de Instagram (cada 6h) — salen a ritmo de
//   ~1/día, así que nunca compiten por cupo.
// - Reels ANTIGUOS (backfill, ya publicados antes de activar la función): se procesan del más
//   reciente al más antiguo, como máximo `backfillLimit` por llamada. Para repartirlos a lo largo
//   del día (mañana/mediodía/noche) en vez de subirlos todos de golpe, se llama con backfillLimit=1
//   desde un cron dedicado programado 3 veces al día (ver /api/${tenant}/evergreen/cron/youtube-backfill).
// Best-effort: un fallo en un reel no tumba el resto; queda marcado 'failed' con su error para
// poder revisarlo sin reintentar los que ya se subieron bien.
export async function runYoutubeSync(
  sb: SupabaseClient,
  cfg: IgConfig,
  tenantId: string,
  env: YoutubeEnv,
  opts: { backfillLimit: number; deadlineMs?: number }
): Promise<number> {
  if (!isYoutubeConfigured(env)) return 0
  const quedaTiempo = () => opts.deadlineMs == null || Date.now() < opts.deadlineMs

  const { data: marker } = await sb
    .from('app_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', 'youtube_sync_started_at')
    .maybeSingle()
  const startedAt = (marker?.value as string) || new Date().toISOString()

  await enqueuePendingReels(sb, tenantId)
  const rows = await loadPendingRows(sb, tenantId)
  if (!rows.length) return 0

  const isNew = (r: PendingRow) => (r.ig_media?.published_at ?? '') >= startedAt
  const newOnes = rows.filter(isNew)
  const backfillOnes = rows
    .filter((r) => !isNew(r))
    .sort((a, b) => (b.ig_media?.published_at ?? '').localeCompare(a.ig_media?.published_at ?? '')) // más recientes primero
    .slice(0, Math.max(0, opts.backfillLimit))

  let uploaded = 0
  for (const row of [...newOnes, ...backfillOnes]) {
    // Con deadline no se arranca una subida que ya no cabe: la fila sigue 'pending' y la recoge la
    // pasada siguiente, mejor que dejar la función a medias con un 'uploading' colgado.
    if (!quedaTiempo()) break
    if (await uploadOne(sb, cfg, tenantId, row, env, opts.deadlineMs)) uploaded++
  }

  if (quedaTiempo()) await refreshYoutubeStats(sb, tenantId, env)
  return uploaded
}
