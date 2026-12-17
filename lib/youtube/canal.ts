// Lectura del canal de YouTube de la subcuenta (solo lectura, conexión «youtube»: youtube.readonly).
// Coste de cuota por carga: channels.list (1) + playlistItems.list (1) + videos.list (1) = 3 unidades.

import { google } from 'googleapis'
import { googleRedirectUri } from '@/lib/google/oauth'
import { isYoutubeConfigured, type YoutubeEnv } from '@/lib/youtube/client'
import { parseDuracionISO, type VideoCanal } from '@/lib/youtube/long-form'

export type CanalYoutube = {
  titulo: string
  suscriptores: number | null
  vistas: number | null
  totalVideos: number | null
}

const num = (v: string | null | undefined) => (v == null || v === '' ? null : Number(v))

export async function leerCanal(env: YoutubeEnv, max = 50): Promise<{ canal: CanalYoutube; videos: VideoCanal[] }> {
  if (!isYoutubeConfigured(env)) throw new Error('YouTube no está conectado')
  const auth = new google.auth.OAuth2(env.YOUTUBE_CLIENT_ID, env.YOUTUBE_CLIENT_SECRET, googleRedirectUri())
  auth.setCredentials({ refresh_token: env.YOUTUBE_REFRESH_TOKEN, access_token: env.YOUTUBE_ACCESS_TOKEN })
  const yt = google.youtube({ version: 'v3', auth })

  const ch = await yt.channels.list({ part: ['snippet', 'statistics', 'contentDetails'], mine: true })
  const c = ch.data.items?.[0]
  if (!c) throw new Error('La cuenta conectada no tiene canal de YouTube')
  const canal: CanalYoutube = {
    titulo: c.snippet?.title || 'Canal',
    suscriptores: c.statistics?.hiddenSubscriberCount ? null : num(c.statistics?.subscriberCount),
    vistas: num(c.statistics?.viewCount),
    totalVideos: num(c.statistics?.videoCount),
  }
  const uploads = c.contentDetails?.relatedPlaylists?.uploads
  if (!uploads) return { canal, videos: [] }

  const pl = await yt.playlistItems.list({
    part: ['contentDetails'],
    playlistId: uploads,
    maxResults: Math.min(50, max),
  })
  const ids = (pl.data.items || []).map((i) => i.contentDetails?.videoId).filter((x): x is string => !!x)
  if (!ids.length) return { canal, videos: [] }

  const vs = await yt.videos.list({ part: ['snippet', 'contentDetails', 'statistics'], id: ids })
  const videos: VideoCanal[] = (vs.data.items || []).map((v) => ({
    id: v.id || '',
    titulo: v.snippet?.title || '',
    descripcion: (v.snippet?.description || '').slice(0, 5000),
    publicado: v.snippet?.publishedAt || null,
    duracionSeg: parseDuracionISO(v.contentDetails?.duration),
    views: num(v.statistics?.viewCount),
    likes: num(v.statistics?.likeCount),
    comentarios: num(v.statistics?.commentCount),
    miniatura: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || null,
  }))
  return { canal, videos: videos.filter((v) => v.id) }
}
