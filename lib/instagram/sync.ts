import type { SupabaseClient } from '@supabase/supabase-js'
import {
  getInstagramConfig,
  resolveIgUserId,
  fetchIgProfile,
  fetchIgMedia,
  fetchMediaInsights,
  fetchAccountInsights,
  fetchFollowerDemographics,
  resolveFbPageId,
  getPageAccessToken,
  fetchFacebookReels,
  fetchConversationStats,
  type IgEnv,
  type MediaInsights,
} from './client'
import { runYoutubeSync } from '@/lib/youtube/backfill'
import { loadYoutubeEnv } from '@/lib/youtube/client'
import type { YoutubeEnv } from '@/lib/youtube/client'

const today = (): string => new Date().toISOString().slice(0, 10)
const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Presupuesto de TRABAJO de una pasada, relativo a cuando arranca runInstagramSync. Vercel corta la
 * función a los 60 s y antes ya se gastan cold start, sesión, config de la subcuenta y el candado de
 * recordSyncRun, y después queda escribir la respuesta: 40 s dejan >15 s de colchón. El corte se
 * declara (`mediaPendientes`), no se muere a mitad sin responder.
 */
const PRESUPUESTO_IG_MS = 40_000
/** Tramo del presupuesto que NO usan las medias, para que Facebook, DMs y YouTube lleguen a correr. */
const RESERVA_OPCIONALES_MS = 12_000
/** Tramo del espejo a YouTube dentro de los opcionales: descargar y subir un Short no cabe en menos. */
const RESERVA_YOUTUBE_MS = 8_000
/** Sin este margen no se arranca una subida: la fila queda 'pending' y la recoge la próxima pasada. */
const MARGEN_MIN_YOUTUBE_MS = 6_000

/** Agrupa filas por conjunto de claves: PostgREST rechaza un upsert por lotes con claves distintas. */
function agruparPorClaves<T extends object>(filas: T[]): T[][] {
  const grupos = new Map<string, T[]>()
  for (const fila of filas) {
    const firma = Object.keys(fila).sort().join(',')
    const grupo = grupos.get(firma)
    if (grupo) grupo.push(fila)
    else grupos.set(firma, [fila])
  }
  return [...grupos.values()]
}

export type InstagramSyncResult = {
  ok: true
  igUserId: string
  username?: string
  followers: number
  mediaSynced: number
  /** Publicaciones que no cupieron en el presupuesto y quedan para la próxima pasada. */
  mediaPendientes: number
  demographicsRows: number
  fbReelsSynced: number
  conversations: number | null
  youtubeUploaded: number
  at: string
  /** Escrituras que fallaron. Antes se descartaban y "0 posts" parecía "no hay posts". */
  failures: string[]
}

// Núcleo de la sincronización orgánica de Instagram. Lo usan el botón manual
// (/api/${tenant}/evergreen/instagram/sync) y el cron diario (/api/${tenant}/evergreen/cron/instagram).
// Requiere Supabase con service-role (salta RLS). No toca transcript/ai_analysis:
// esos los rellena la transcripción bajo demanda, así que re-sincronizar NO los borra.
export async function runInstagramSync(
  sb: SupabaseClient,
  tenantId: string,
  // IgEnv + YoutubeEnv: la sync también espeja los reels nuevos al canal de YouTube de ESTA
  // subcuenta, así que necesita ambas credenciales en la misma instantánea.
  env: IgEnv & YoutubeEnv,
  opts?: { mediaLimit?: number; light?: boolean; presupuestoMs?: number; margenOpcionalesMs?: number }
): Promise<InstagramSyncResult> {
  const inicio = Date.now()
  let mediaCortada = 0
  // Tiempos por paso en el log: el 14-oct la pasada llegó a los 60 s de la función y moría sin dejar
  // rastro de QUÉ paso se llevaba el tiempo. Cada paso deja su duración acumulada.
  // Formato estructurado `evt:` como el resto de telemetría del repo (STD-02(a)): el log de la
  // pasada se puede filtrar y agregar sin parsear texto libre.
  const marca = (paso: string) =>
    console.log(JSON.stringify({ evt: 'instagram.sync.step', paso, elapsedMs: Date.now() - inicio }))
  // Los pasos opcionales (Facebook, DMs, espejo a YouTube) solo arrancan si queda margen: es mejor
  // devolver lo esencial a tiempo que perderlo todo por un 504.
  const hayMargen = () => Date.now() - inicio < (opts?.margenOpcionalesMs ?? 42_000)
  const presupuesto = opts?.presupuestoMs ?? PRESUPUESTO_IG_MS
  // Cada tramo tiene su instante de corte y TODAS sus llamadas externas lo respetan: mirar el reloj
  // solo al arrancar el paso no bastaba (un summary de Facebook o una subida a YouTube lo pasaban de
  // largo). Las medias terminan antes para que los pasos opcionales tengan un tramo de verdad.
  const finMedias = inicio + presupuesto - RESERVA_OPCIONALES_MS
  const finFacebook = inicio + presupuesto - RESERVA_YOUTUBE_MS
  const finOpcionales = inicio + presupuesto
  const failures: string[] = []
  const cfg = getInstagramConfig(env)
  if (!cfg) {
    throw new Error(
      'Faltan credenciales de Instagram en esta subcuenta. Pega el token en Configuración › Integraciones › Instagram.'
    )
  }

  const { id: igUserId } = await resolveIgUserId(cfg)
  marca('cuenta resuelta')
  const at = new Date().toISOString()
  const mediaLimit = opts?.mediaLimit ?? 100

  // 1) Perfil + insights de cuenta → snapshot diario (crecimiento)
  const [profile, acc] = await Promise.all([fetchIgProfile(cfg, igUserId), fetchAccountInsights(cfg, igUserId)])

  {
    const { error: accDailyErr } = await sb.from('ig_account_daily').upsert(
      {
        tenant_id: tenantId,
        snapshot_date: today(),
        followers_count: profile.followers_count,
        media_count: profile.media_count,
        // Solo las métricas de insights que esta pasada leyó: PostgREST no toca las columnas que no
        // van en el payload, así que un fallo de lectura conserva el dato bueno del día.
        ...acc,
        synced_at: at,
      },
      // NOTA: el índice único original es solo (snapshot_date), global. Con varias
      // subcuentas sincronizando Instagram el mismo día colisionarían entre sí.
      // Ver migración supabase/migrations/20260911160000_fix_cron_unique_constraints.sql
      // (pendiente de aplicar) que lo sustituye por (tenant_id, snapshot_date).
      { onConflict: 'tenant_id,snapshot_date', ignoreDuplicates: false }
    )
    if (accDailyErr) failures.push(`No se pudo guardar el snapshot diario de cuenta: ${accDailyErr.message}`)
  }

  marca('perfil e insights de cuenta')
  // 2) Demografía de la audiencia (país/ciudad/edad/género) → snapshot vigente
  let demographicsRows = 0
  try {
    const demo = await fetchFollowerDemographics(cfg, igUserId)
    if (demo.length) {
      const rows = demo.map((d) => ({
        tenant_id: tenantId,
        dimension: d.dimension,
        bucket: d.bucket,
        value: d.value,
        captured_at: at,
      }))
      // NOTA: mismo caso que ig_account_daily — el índice único original era (dimension, bucket)
      // global; ver la migración pendiente que lo cambia a (tenant_id, dimension, bucket).
      const { error: audienceErr } = await sb
        .from('ig_audience')
        .upsert(rows, { onConflict: 'tenant_id,dimension,bucket', ignoreDuplicates: false })
      if (audienceErr) failures.push(`No se pudo guardar la demografía de audiencia: ${audienceErr.message}`)
      demographicsRows = rows.length
    }
  } catch {
    /* demografía requiere >=100 seguidores; si falla, seguimos */
  }

  marca('demografía')
  // 3) Medias (reels + posts) con sus insights. Upsert por external_id SIN tocar
  //    las columnas de transcripción/IA (no van en el payload → se conservan).
  const medias = await fetchIgMedia(cfg, igUserId, mediaLimit)
  let mediaSynced = 0
  // Insights de cada media EN PARALELO por lotes: en serie, 100 publicaciones × ~0,6 s superaban los 60 s
  // de la función (run «timeout» del 14-oct al reconectar el token) y la sync no terminaba nunca, ni
  // siquiera para guardar lo ya leído. Cada lote se guarda al terminar y, si se agota el presupuesto, se
  // corta limpiamente: lo más reciente (Meta devuelve de nuevo a antiguo) ya está guardado.
  const LOTE = 6
  for (let i = 0; i < medias.length; i += LOTE) {
    if (Date.now() > finMedias) {
      mediaCortada = medias.length - i
      break
    }
    const lote = medias.slice(i, i + LOTE)
    const filas = (
      await Promise.all(
        lote.map(async (m) => {
          let ins: MediaInsights
          try {
            ins = await fetchMediaInsights(cfg, m)
          } catch {
            return null // un media que no da insights no rompe el resto
          }
          // Solo las métricas leídas: las ausentes no viajan en el payload y conservan su valor.
          const engagement =
            ins.reach && ins.total_interactions != null ? round2((ins.total_interactions / ins.reach) * 100) : null
          return {
            tenant_id: tenantId,
            external_id: m.id,
            media_type: m.media_type ?? null,
            media_product_type: m.media_product_type ?? null,
            caption: m.caption ?? null,
            permalink: m.permalink ?? null,
            thumbnail_url: m.thumbnail_url ?? null,
            media_url: m.media_url ?? null,
            published_at: m.timestamp ?? null,
            ...ins,
            ...(engagement != null ? { engagement_rate: engagement } : {}),
            synced_at: at,
          }
        })
      )
    ).filter((f): f is NonNullable<typeof f> => f !== null)
    if (filas.length === 0) continue
    // Upsert por external_id SIN tocar las columnas de transcripción/IA (no van en el payload).
    // PostgREST exige las MISMAS claves en todas las filas de un lote: si a una media le faltó una
    // métrica, su fila viaja en otro grupo sin esa clave (y la columna conserva su valor).
    for (const grupo of agruparPorClaves(filas)) {
      const { error } = await sb
        .from('ig_media')
        .upsert(grupo, { onConflict: 'tenant_id,external_id', ignoreDuplicates: false })
      if (error) failures.push(`No se pudieron guardar ${grupo.length} posts: ${error.message}`)
      else mediaSynced += grupo.length
    }
  }
  marca(`medias (${mediaSynced})`)
  if (mediaCortada > 0) {
    console.warn(
      `[instagram] presupuesto agotado: ${mediaCortada} publicaciones antiguas quedan para la próxima pasada`
    )
  }

  // 4) Facebook: reels cross-posteados a la página vinculada (métricas propias de FB)
  //    y conversaciones (DMs) del día. Todo best-effort: si la página no resuelve o
  //    no hay page token, seguimos sin romper el sync de Instagram.
  let fbReelsSynced = 0
  let conversations: number | null = null
  try {
    if (!hayMargen()) throw new Error('sin margen')
    if (Date.now() > finFacebook) throw new Error('sin margen')
    const pageId = await resolveFbPageId(cfg, igUserId, finFacebook)
    if (pageId) {
      const pat = await getPageAccessToken(cfg, pageId, finFacebook)
      if (pat) {
        // Reels de FB. En modo light no pedimos likes/comments por reel (más
        // rápido) y no pisamos los valores ya guardados por el backfill.
        try {
          const reels = await fetchFacebookReels(cfg, pageId, pat, opts?.mediaLimit ?? 40, !opts?.light, finFacebook)
          for (const r of reels) {
            const row: Record<string, unknown> = {
              tenant_id: tenantId,
              external_id: r.external_id,
              description: r.description ?? null,
              permalink: r.permalink ?? null,
              created_time: r.created_time ?? null,
              synced_at: at,
            }
            // Claves omitidas cuando Facebook no devolvió el contador: PostgREST no toca esa columna
            // en el conflicto del upsert, así que un hueco no pisa con 0 un valor bueno. En modo light
            // likes/comments llegan siempre en null, así que ni se escriben.
            if (r.views !== null) row.views = r.views
            if (r.likes !== null) row.likes = r.likes
            if (r.comments !== null) row.comments = r.comments
            const { error } = await sb
              .from('fb_media')
              .upsert(row, { onConflict: 'tenant_id,external_id', ignoreDuplicates: false })
            if (error) failures.push(`No se pudo guardar el reel de Facebook ${r.external_id}: ${error.message}`)
            else fbReelsSynced++
          }
        } catch {
          /* reels de FB no disponibles */
        }

        // Conversaciones (DMs) — snapshot del día. Requiere ACCESO AVANZADO a
        // instagram_manage_messages (App Review): con acceso estándar, una cuenta
        // con muchos DMs da timeout/error #1. Gate por env hasta tener el permiso.
        if (cfg.enableDmSync)
          try {
            const stats = await fetchConversationStats(cfg, pageId, pat, finFacebook)
            const { error: convErr } = await sb.from('ig_conversations_daily').upsert(
              {
                tenant_id: tenantId,
                snapshot_date: today(),
                total_conversations: stats.total_conversations,
                unread_conversations: stats.unread_conversations,
                total_messages: stats.total_messages,
                unique_people: stats.unique_people,
                synced_at: at,
              },
              // NOTA: mismo caso que ig_account_daily — ver migración pendiente que cambia el
              // índice único de (snapshot_date) a (tenant_id, snapshot_date).
              { onConflict: 'tenant_id,snapshot_date', ignoreDuplicates: false }
            )
            if (convErr) failures.push(`No se pudo guardar el snapshot de conversaciones: ${convErr.message}`)
            conversations = stats.total_conversations
          } catch {
            /* conversaciones no disponibles */
          }
      }
    }
  } catch {
    /* FB/conversaciones opcional */
  }
  marca(`facebook (${fbReelsSynced})`)

  // 5) Espejo a YouTube de los reels propios nuevos (opcional, solo si hay credenciales configuradas).
  let youtubeUploaded = 0
  try {
    // Subir un Short no es interrumpible: sin el margen mínimo no se arranca (la fila se queda
    // 'pending' y la recoge la pasada siguiente) en vez de morir a mitad de la subida.
    if (!hayMargen()) throw new Error('sin margen')
    if (finOpcionales - Date.now() < MARGEN_MIN_YOUTUBE_MS) throw new Error('sin margen')
    // Solo reels nuevos aquí (backfillLimit 0): el backfill de reels antiguos va por su propio
    // cron 3 veces al día (mañana/mediodía/noche), ver /api/${tenant}/evergreen/cron/youtube-backfill.
    const youtubeEnv = await loadYoutubeEnv(sb, tenantId, 'youtube_publish')
    youtubeUploaded = await runYoutubeSync(sb, cfg, tenantId, youtubeEnv, {
      backfillLimit: 0,
      deadlineMs: finOpcionales,
    })
  } catch {
    /* YouTube opcional: un fallo aquí no debe romper el sync de Instagram */
  }
  marca('youtube')

  return {
    ok: true,
    igUserId,
    username: profile.username,
    followers: profile.followers_count,
    mediaSynced,
    mediaPendientes: mediaCortada,
    demographicsRows,
    fbReelsSynced,
    conversations,
    youtubeUploaded,
    at,
    failures,
  }
}
