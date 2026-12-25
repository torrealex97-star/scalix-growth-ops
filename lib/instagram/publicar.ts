// Publicar un reel con la API oficial de Instagram: contenedor → esperar a FINISHED → publicar.
// https://developers.facebook.com/documentation/instagram-platform/content-publishing (comprobada el 25-dic-2026).
// Crear el contenedor no publica nada; `media_publish` sí, y por eso su fallo se distingue de «no se sabe».
import { graphUrl } from '@/lib/meta/api-version'
import { camposDeFirma, type IgConfig } from '@/lib/instagram/client'

const TIMEOUT_MS = 20_000

type Respuesta = Record<string, unknown>
type ErrorGraph = { code?: number; error_subcode?: number; message?: string; error_user_msg?: string }

/** `seguro`: Meta ha contestado que no. Si es falso (corte, 5xx), no se sabe si llegó a hacerse. */
export class ErrorPublicarIg extends Error {
  readonly seguro: boolean
  constructor(mensaje: string, seguro: boolean) {
    super(mensaje)
    this.seguro = seguro
  }
}

function causaErrorIg(e: ErrorGraph): string {
  if (e.code === 190) return 'La conexión con Instagram ha caducado. Vuelve a conectarla en Integraciones.'
  if (e.code === 10 || e.code === 200)
    return 'Falta el permiso para publicar en Instagram (instagram_content_publish). Dáselo en Meta y vuelve a conectar.'
  if (e.error_subcode === 2207042) return 'Instagram no admite más publicaciones hoy (100 cada 24 horas).'
  return `Instagram ha contestado: ${(e.error_user_msg || e.message || 'error desconocido').slice(0, 300)}`
}

async function pedir(cfg: IgConfig, ruta: string, campos: Record<string, string>, post = false): Promise<Respuesta> {
  const datos = new URLSearchParams({ ...campos, ...camposDeFirma(cfg) })
  const url = graphUrl(cfg.version, ruta)
  let r: Response
  try {
    r = await fetch(post ? url : `${url}?${datos}`, {
      method: post ? 'POST' : 'GET',
      body: post ? datos : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new ErrorPublicarIg('Instagram no ha respondido.', false)
  }
  const j = (await r.json().catch(() => null)) as (Respuesta & { error?: ErrorGraph }) | null
  if (!j) throw new ErrorPublicarIg('Instagram no ha respondido bien.', false)
  if (j.error || !r.ok) {
    const e = j.error ?? {}
    // 1 y 2 son los fallos pasajeros de Meta: no dicen si la acción llegó a hacerse.
    const seguro = r.status < 500 && e.code !== 1 && e.code !== 2
    throw new ErrorPublicarIg(causaErrorIg(e), seguro)
  }
  return j
}

/** Comprueba, sin publicar nada, que la cuenta deja publicar. La lectura del cupo exige el mismo permiso. */
export async function comprobarPermisoIg(cfg: IgConfig, ig: string): Promise<void> {
  await pedir(cfg, `${ig}/content_publishing_limit`, { fields: 'quota_usage' })
}

export async function crearContenedor(cfg: IgConfig, ig: string, videoUrl: string, texto: string): Promise<string> {
  const campos = { media_type: 'REELS', video_url: videoUrl, caption: texto, share_to_feed: 'true' }
  const j = await pedir(cfg, `${ig}/media`, campos, true)
  if (!j.id) throw new ErrorPublicarIg('Instagram no ha devuelto el envío.', false)
  return String(j.id)
}

export type EstadoContenedor = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED'

export async function estadoContenedor(cfg: IgConfig, id: string): Promise<{ estado: EstadoContenedor; nota: string }> {
  const j = await pedir(cfg, id, { fields: 'status_code,status' })
  return { estado: String(j.status_code) as EstadoContenedor, nota: String(j.status ?? '').slice(0, 300) }
}

export async function publicarContenedor(cfg: IgConfig, ig: string, contenedor: string): Promise<string> {
  const j = await pedir(cfg, `${ig}/media_publish`, { creation_id: contenedor }, true)
  if (!j.id) throw new ErrorPublicarIg('Instagram no ha confirmado la publicación.', false)
  return String(j.id)
}

export async function enlaceDeMedia(cfg: IgConfig, id: string): Promise<string | null> {
  const j = await pedir(cfg, id, { fields: 'permalink' })
  return j.permalink ? String(j.permalink) : null
}

/** El reel publicado desde `desde` con ese mismo texto. Si hay dudas entre varios, ninguno. */
export async function buscarPublicado(
  cfg: IgConfig,
  ig: string,
  texto: string,
  desde: number
): Promise<{ id: string; enlace: string | null } | null> {
  const j = await pedir(cfg, `${ig}/media`, { fields: 'id,permalink,timestamp,caption', limit: '10' })
  const iguales = (Array.isArray(j.data) ? (j.data as Respuesta[]) : []).filter(
    (m) => Date.parse(String(m.timestamp)) >= desde - 60_000 && String(m.caption ?? '').trim() === texto.trim()
  )
  if (iguales.length !== 1) return null
  return { id: String(iguales[0].id), enlace: iguales[0].permalink ? String(iguales[0].permalink) : null }
}
