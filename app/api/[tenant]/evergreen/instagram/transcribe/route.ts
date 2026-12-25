import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { analyzeReel } from '@/lib/ai/claude'
import { getTenantConfigWithFallback } from '@/lib/config'
import { getInstagramConfig, resolveIgUserId, refreshOwnMediaUrl, fetchBusinessDiscovery } from '@/lib/instagram/client'
import { tenantAiEnv } from '@/lib/ai/provider'
import { GROQ_LIMIT_BYTES, transcribeAudioDetallado } from '@/lib/ai/groq'
import { limpiarPalabras, type MedicionAudio, type MedicionVisual } from '@/lib/social/reel-style'
import { esUrlPublicaSegura } from '@/lib/security/safe-url'

export const runtime = 'nodejs'
export const maxDuration = 60

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']
const VIDEO_BUCKET = 'ig-competitor-reels'

type MedicionPrevia = { medicion?: MedicionAudio | null; estilo_visual?: MedicionVisual | null }

// Sube el vídeo ya descargado a Storage propio y devuelve su URL pública, para
// que deje de depender de la URL firmada de Meta (caduca / cae fuera de la
// ventana de los 50 posts más recientes). Best-effort: si falla, no rompe la
// transcripción, solo no queda protegido para el futuro.
async function persistToStorage(
  sb: SupabaseClient,
  table: string,
  rowId: string,
  buf: Buffer,
  mime: string
): Promise<string | null> {
  try {
    const ext = mime.includes('mp4') || mime.includes('video') ? 'mp4' : 'bin'
    const path = `${table}/${rowId}.${ext}`
    let up = await sb.storage.from(VIDEO_BUCKET).upload(path, buf, { contentType: mime || 'video/mp4', upsert: true })
    if (up.error && /bucket.*not.*found|not found/i.test(up.error.message)) {
      await sb.storage.createBucket(VIDEO_BUCKET, { public: true })
      up = await sb.storage.from(VIDEO_BUCKET).upload(path, buf, { contentType: mime || 'video/mp4', upsert: true })
    }
    if (up.error) {
      console.error('[transcribe] persistToStorage:', up.error.message)
      return null
    }
    return sb.storage.from(VIDEO_BUCKET).getPublicUrl(path).data.publicUrl
  } catch (e) {
    console.error('[transcribe] persistToStorage falló:', e instanceof Error ? e.message : e)
    return null
  }
}

// Transcribe un reel (baja su media_url → Groq Whisper) y lo analiza con Claude
// (hook / estructura / por qué funciona). Tres modos:
//   { mediaId }            → reel propio en ig_media (guarda transcript+ai_analysis)
//   { competitorMediaId }  → reel de competencia en ig_competitor_media
//   { socialPostId }       → publicación del radar en social_posts (solo guarda transcript: su análisis tiene otra forma)
//   { mediaUrl, caption }  → URL suelta (no persiste; devuelve transcript+analysis)
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const body = await req.json()
    const { mediaId, competitorMediaId, socialPostId, mediaUrl, caption, remedir } = body as {
      mediaId?: string
      competitorMediaId?: string
      socialPostId?: string
      mediaUrl?: string
      caption?: string
      /** true = vuelve a bajar y transcribir con timestamps aunque ya haya transcripción (reels antiguos). */
      remedir?: boolean
    }
    if (!mediaId && !competitorMediaId && !socialPostId && !mediaUrl) {
      return NextResponse.json({ error: 'Falta mediaId, competitorMediaId, socialPostId o mediaUrl' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role
    if (!role || !ALLOWED_ROLES.includes(role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    // Resuelve el origen: tabla, url del vídeo, transcript ya existente y contexto.
    let table: 'ig_media' | 'ig_competitor_media' | 'social_posts' | null = null
    let rowId = ''
    let url = mediaUrl || ''
    let existingTranscript = ''
    let ctx: { caption?: string; views?: number; saves?: number; engagement?: number } = { caption }
    let externalId = ''
    let competitorUsername = ''
    let competitorPermalink = ''
    // Lo ya medido se conserva: re-analizar el texto no debe borrar la medición del audio ni la visual.
    let previo: MedicionPrevia | null = null

    if (mediaId) {
      table = 'ig_media'
      rowId = mediaId
      const { data, error } = await sb
        .from('ig_media')
        .select('id, external_id, media_url, caption, transcript, views, saved, engagement_rate, ai_analysis')
        .eq('id', mediaId)
        .eq('tenant_id', t.tenantId)
        .single()
      if (error || !data) return NextResponse.json({ error: 'Reel no encontrado' }, { status: 404 })
      url = data.media_url || ''
      externalId = data.external_id || ''
      existingTranscript = data.transcript || ''
      previo = (data.ai_analysis as MedicionPrevia | null) || null
      ctx = {
        caption: data.caption || undefined,
        views: data.views ?? undefined,
        saves: data.saved ?? undefined,
        engagement: data.engagement_rate ?? undefined,
      }
    } else if (competitorMediaId) {
      table = 'ig_competitor_media'
      rowId = competitorMediaId
      const { data, error } = await sb
        .from('ig_competitor_media')
        .select(
          'id, external_id, media_url, permalink, caption, transcript, like_count, comments_count, ai_analysis, ig_competitors(username)'
        )
        .eq('id', competitorMediaId)
        .eq('tenant_id', t.tenantId)
        .single()
      if (error || !data) return NextResponse.json({ error: 'Reel de competencia no encontrado' }, { status: 404 })
      url = data.media_url || ''
      externalId = data.external_id || ''
      competitorPermalink = data.permalink || ''
      competitorUsername = (data.ig_competitors as { username?: string } | null)?.username || ''
      existingTranscript = data.transcript || ''
      previo = (data.ai_analysis as MedicionPrevia | null) || null
      ctx = { caption: data.caption || undefined }
    } else if (socialPostId) {
      table = 'social_posts'
      rowId = socialPostId
      const { data, error } = await sb
        .from('social_posts')
        .select('id, external_id, media_url, post_url, transcript, social_profiles(username)')
        .eq('id', socialPostId)
        .eq('tenant_id', t.tenantId)
        .single()
      if (error || !data) return NextResponse.json({ error: 'Publicación no encontrada' }, { status: 404 })
      if (data.transcript) return NextResponse.json({ ok: true, transcript: data.transcript })
      url = data.media_url || ''
      externalId = data.external_id || ''
      competitorPermalink = data.post_url || ''
      competitorUsername = (data.social_profiles as { username?: string } | null)?.username || ''
    }

    const setStatus = async (status: string) => {
      if (table === 'ig_media') {
        const { error } = await sb
          .from('ig_media')
          .update({ transcript_status: status })
          .eq('id', rowId)
          .eq('tenant_id', t.tenantId)
        if (error) console.warn(`[transcribe] ${rowId}: no se pudo marcar transcript_status=${status}:`, error.message)
      }
    }

    // Pide a Meta una media_url fresca (las URLs firmadas de la CDN caducan a las
    // pocas horas, y si el sync guardó null en su momento la BD nunca la tuvo).
    // reason distingue dos causas MUY distintas de fallo:
    //  - 'not_in_recent': el post ya no está entre los últimos 50 del competidor.
    //  - 'no_media_url': el post SIGUE entre los 50 (mismo external_id/permalink),
    //    pero Business Discovery no devuelve su media_url. Comprobado empíricamente
    //    (2026-08-13, @nateherkai): es consistente y no depende de reintentar ni de
    //    la antigüedad del post — Meta simplemente no expone el vídeo para la mayoría
    //    de los Reels de terceros vía esta API. No es "recuperable" reintentando.
    const tryRefresh = async (): Promise<{ url: string | null; reason: 'not_in_recent' | 'no_media_url' | null }> => {
      if (!externalId) return { url: null, reason: null }
      try {
        // Credenciales de ESTA subcuenta (antes: process.env sin cargar, así que en una lambda
        // nueva no había ninguna y el refresco del enlace fallaba siempre).
        const cfg = getInstagramConfig(await getTenantConfigWithFallback(t.tenantId, true))
        if (!cfg) {
          console.error('[transcribe] refresh: sin credenciales de Instagram (getInstagramConfig null)')
          return { url: null, reason: null }
        }
        if (table === 'ig_media') {
          const fresh = await refreshOwnMediaUrl(cfg, externalId)
          if (fresh) {
            const { error: cacheErr } = await sb
              .from(table)
              .update({ media_url: fresh })
              .eq('id', rowId)
              .eq('tenant_id', t.tenantId)
            // Caché: si falla, este reel volverá a depender de una URL de Meta que caduca.
            if (cacheErr) console.warn(`[transcribe] ${rowId}: no se pudo cachear media_url:`, cacheErr.message)
            return { url: fresh, reason: null }
          }
          console.error('[transcribe] refresh: Meta no devolvió media_url para el reel propio', { externalId })
          return { url: null, reason: null }
        }
        if ((table === 'ig_competitor_media' || table === 'social_posts') && competitorUsername) {
          const { id: igUserId } = await resolveIgUserId(cfg)
          const { media: recent } = await fetchBusinessDiscovery(cfg, igUserId, competitorUsername, 50)
          // El id numérico que devuelve business_discovery no siempre es estable
          // entre llamadas para el mismo contenido, así que además de comparar por
          // external_id probamos por el shortcode del permalink (más fiable; es lo
          // que ya usa el endpoint de sync de competidores para el modo "por enlace").
          const shortcode = competitorPermalink.match(/\/(?:reel|p|reels|tv)\/([^/]+)/)?.[1]
          const hit =
            recent.find((m) => m.external_id === externalId) ||
            (shortcode ? recent.find((m) => (m.permalink || '').includes(`/${shortcode}`)) : undefined)
          if (hit?.media_url) {
            // Si el id cambió respecto al guardado, actualizamos external_id también
            // para que futuras comparaciones directas ya no dependan del permalink.
            const { error: cacheErr } = await sb
              .from(table)
              // En social_posts el identificador es el código del enlace, no el id numérico de Meta.
              .update(
                table === 'social_posts'
                  ? { media_url: hit.media_url }
                  : { media_url: hit.media_url, external_id: hit.external_id }
              )
              .eq('id', rowId)
              .eq('tenant_id', t.tenantId)
            if (cacheErr) console.warn(`[transcribe] ${rowId}: no se pudo cachear media_url:`, cacheErr.message)
            return { url: hit.media_url, reason: null }
          }
          console.error('[transcribe] refresh: sin media_url para este reel de competencia', {
            externalId,
            competitorUsername,
            competitorPermalink,
            recentCount: recent.length,
            foundAmongRecent: !!hit,
            recentIds: recent.map((m) => ({ id: m.external_id, ts: m.timestamp, permalink: m.permalink })),
          })
          return { url: null, reason: hit ? 'no_media_url' : 'not_in_recent' }
        }
        console.error('[transcribe] refresh: sin competitorUsername o tabla no soportada', {
          table,
          competitorUsername,
          externalId,
        })
        return { url: null, reason: null }
      } catch (e) {
        console.error('[transcribe] refresh media_url falló:', e instanceof Error ? e.message : e)
        return { url: null, reason: null }
      }
    }

    const refreshFailMessage = (reason: 'not_in_recent' | 'no_media_url' | null) =>
      reason === 'no_media_url'
        ? 'Instagram no entrega el vídeo de este reel a través de la API (pasa con muchos reels de terceros; reintentar no lo arregla). Sube tú el vídeo o pega el texto.'
        : 'Este reel ya no está entre los 50 más recientes del competidor: Instagram no permite recuperar su vídeo. Sube tú el vídeo o pega el texto.'

    // Re-medir solo tiene sentido si aún no hay medición del audio: no se paga dos veces lo mismo.
    let medicion: MedicionAudio | null = previo?.medicion || null
    // Si la IA falló tras transcribir, solo se guardó el texto (los tiempos por palabra viven en ai_analysis,
    // que no se escribió). En el reintento, si el vídeo ya está en NUESTRO almacenamiento (descarga fiable),
    // se vuelve a medir en vez de analizar sin hook ni ritmo medidos.
    const enAlmacen = url.includes(`/storage/v1/object/public/${VIDEO_BUCKET}/`)
    const remedirTrasFallo = !previo && !!existingTranscript && enAlmacen
    let transcript = (remedir || remedirTrasFallo) && !medicion ? '' : existingTranscript
    if (!transcript) {
      let refreshReason: 'not_in_recent' | 'no_media_url' | null = null
      if (!url) {
        // Antes de asumir "carrusel/imagen", intentamos refrescar: si Meta devuelve
        // media_url para este reel, sí es descargable y el problema era solo caché.
        const refreshed = await tryRefresh()
        if (refreshed.url) {
          url = refreshed.url
        } else if (refreshed.reason) {
          await setStatus('error')
          return NextResponse.json({ error: refreshFailMessage(refreshed.reason) }, { status: 410 })
        } else {
          await setStatus('no_aplica')
          return NextResponse.json(
            { error: 'Este contenido no tiene vídeo descargable (¿carrusel/imagen?).' },
            { status: 400 }
          )
        }
      }
      // Anti-SSRF: la URL puede venir del cuerpo de la petición. Solo https a hosts públicos y SIN seguir redirecciones
      // a ciegas (una redirección podría apuntar a la red interna), con el mismo helper que usan carruseles y webhooks.
      if (!esUrlPublicaSegura(url)) {
        await setStatus('error')
        return NextResponse.json({ error: 'URL de vídeo no permitida' }, { status: 400 })
      }
      await setStatus('procesando')
      let r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
      if (!r.ok) {
        const refreshed = await tryRefresh()
        if (refreshed.url) {
          url = refreshed.url
          if (!esUrlPublicaSegura(url)) {
            await setStatus('error')
            return NextResponse.json({ error: 'URL de vídeo no permitida' }, { status: 400 })
          }
          r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
        } else {
          refreshReason = refreshed.reason
        }
      }
      if (!r.ok) {
        await setStatus('error')
        const error = refreshReason
          ? refreshFailMessage(refreshReason)
          : 'El enlace del vídeo ha caducado y no se pudo renovar. Vuelve a sincronizar y reintenta.'
        return NextResponse.json({ error }, { status: 410 })
      }
      // Tope de tamaño ANTES de bufferizar: el límite de 25 MB se comprobaba con el cuerpo entero ya en memoria.
      const declarado = Number(r.headers.get('content-length') ?? 0)
      if (declarado > GROQ_LIMIT_BYTES) {
        await setStatus('error')
        return NextResponse.json(
          { error: 'El vídeo supera el límite de 25MB de la transcripción gratuita.' },
          { status: 413 }
        )
      }
      const buf = Buffer.from(await r.arrayBuffer())
      const mime = r.headers.get('content-type') || 'video/mp4'
      if (mime.startsWith('image/')) {
        return NextResponse.json({ error: refreshFailMessage('no_media_url') }, { status: 410 })
      }
      if (buf.byteLength > GROQ_LIMIT_BYTES) {
        await setStatus('error')
        return NextResponse.json(
          {
            error: `El vídeo pesa ${(buf.byteLength / 1024 / 1024).toFixed(1)}MB y supera el límite de 25MB de la transcripción gratuita.`,
          },
          { status: 413 }
        )
      }
      // Ya lo tenemos descargado: lo guardamos en Storage propio para que este
      // reel no vuelva a depender de la URL de Meta (evita el error "ya no está
      // entre los 50 más recientes" en futuras transcripciones/re-análisis).
      if (table) {
        const persisted = await persistToStorage(sb, table, rowId, buf, mime)
        if (persisted) {
          const { error: persistErr } = await sb
            .from(table)
            .update({ media_url: persisted })
            .eq('id', rowId)
            .eq('tenant_id', t.tenantId)
          // Es justo lo que evita el "ya no está entre los 50 más recientes" en el futuro.
          if (persistErr)
            console.warn(`[transcribe] ${rowId}: no se pudo guardar la URL de Storage propio:`, persistErr.message)
        }
      }
      // Clave de Groq de ESTA subcuenta (antes: process.env, así que la del panel no se usaba).
      const groqKey = (await getTenantConfigWithFallback(t.tenantId)).GROQ_API_KEY
      const detallada = await transcribeAudioDetallado(buf, mime, groqKey, { filename: 'reel' })
      transcript = detallada.text
      const palabras = limpiarPalabras(detallada.words)
      medicion = palabras.length
        ? { version: 1, duracion: detallada.duration || palabras[palabras.length - 1].t1, palabras }
        : null
    }

    if (!transcript || transcript.trim().length < 10) {
      await setStatus('error')
      return NextResponse.json({ error: 'No se pudo extraer texto del reel (¿sin voz?).' }, { status: 422 })
    }

    if (table === 'social_posts') {
      const { error } = await sb.from('social_posts').update({ transcript }).eq('id', rowId).eq('tenant_id', t.tenantId)
      // El texto ya está pagado: se devuelve aunque no se guarde, y queda rastro.
      if (error) console.error(`[transcribe] ${rowId}: transcripción sin guardar:`, error.message)
      return NextResponse.json({ ok: true, transcript })
    }

    // La transcripción (Groq) ya está lista; si el análisis de Claude falla (p.ej.
    // "overloaded_error" 529 en picos de carga de Anthropic, ya reintentado varias
    // veces por el SDK), guardamos igualmente el transcript para no perder el
    // trabajo hecho: el usuario podrá pulsar "reintentar análisis" sin tener que
    // volver a descargar/transcribir el vídeo.
    let analysis: Awaited<ReturnType<typeof analyzeReel>>
    try {
      analysis = await analyzeReel(transcript, ctx, await tenantAiEnv(t.tenantId), medicion)
      // La medición visual puede haberse guardado MIENTRAS se transcribía (ruta /estilo): se relee justo
      // antes de escribir para no pisarla con la copia leída al principio.
      let visual = previo?.estilo_visual ?? null
      if (table) {
        const { data: fresco } = await sb
          .from(table)
          .select('ai_analysis')
          .eq('id', rowId)
          .eq('tenant_id', t.tenantId)
          .maybeSingle()
        visual = (fresco?.ai_analysis as MedicionPrevia | null)?.estilo_visual ?? visual
      }
      if (visual) analysis.estilo_visual = visual
    } catch (e) {
      let transcriptSaved = true
      if (table === 'ig_media') {
        const { error: saveErr } = await sb
          .from('ig_media')
          .update({ transcript, transcript_status: 'listo' })
          .eq('id', rowId)
          .eq('tenant_id', t.tenantId)
        if (saveErr) {
          transcriptSaved = false
          console.error(`[transcribe] ${rowId}: análisis saturado y transcripción sin guardar:`, saveErr.message)
        }
      } else if (table === 'ig_competitor_media') {
        const { error: saveErr } = await sb
          .from('ig_competitor_media')
          .update({ transcript })
          .eq('id', rowId)
          .eq('tenant_id', t.tenantId)
        if (saveErr) {
          transcriptSaved = false
          console.error(`[transcribe] ${rowId}: análisis saturado y transcripción sin guardar:`, saveErr.message)
        }
      }
      const raw = e instanceof Error ? e.message : String(e)
      const overloaded = /overloaded/i.test(raw)
      return NextResponse.json(
        {
          error: overloaded
            ? `Claude está saturado en este momento (alta demanda). ${transcriptSaved ? 'La transcripción se ha guardado; vuelve' : 'La transcripción NO se pudo guardar; vuelve a transcribir'} en 1-2 minutos para generar el análisis.`
            : `${transcriptSaved ? 'La transcripción se ha guardado, pero' : 'La transcripción tampoco se pudo guardar, y'} el análisis con IA falló: ${raw}`,
          transcript,
        },
        { status: 503 }
      )
    }
    const analyzedAt = new Date().toISOString()

    let saveErr: { message: string } | null = null
    if (table === 'ig_media') {
      ;({ error: saveErr } = await sb
        .from('ig_media')
        .update({ transcript, transcript_status: 'listo', ai_analysis: analysis, ai_analyzed_at: analyzedAt })
        .eq('id', rowId)
        .eq('tenant_id', t.tenantId))
    } else if (table === 'ig_competitor_media') {
      ;({ error: saveErr } = await sb
        .from('ig_competitor_media')
        .update({ transcript, ai_analysis: analysis })
        .eq('id', rowId)
        .eq('tenant_id', t.tenantId))
    }
    // El análisis (Claude) y la transcripción (Groq) ya están pagados: no se puede responder
    // ok con ellos si no quedaron guardados.
    if (saveErr)
      return NextResponse.json(
        { error: `Analizado pero no guardado: ${saveErr.message}`, transcript, analysis },
        { status: 500 }
      )

    return NextResponse.json({ ok: true, transcript, analysis })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
