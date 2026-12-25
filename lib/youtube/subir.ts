// Subida por tramos a YouTube. La sesión recuerda por dónde iba, así que un vídeo grande sigue en otra pasada y, si se
// corta al final, se le pregunta si llegó a completarse en vez de repetirlo.
// https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
import type { ArchivoBunny } from '@/lib/vsl/bunny'

const INICIO = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status'
/** Múltiplo de 256 KB, como exige Google. */
export const TRAMO = 16 * 1024 * 1024
const TIMEOUT_MS = 25_000

/** `seguro`: YouTube ha contestado que no; repetir lo mismo daría igual. */
export class ErrorSubirYt extends Error {
  readonly seguro: boolean
  constructor(mensaje: string, seguro: boolean) {
    super(mensaje)
    this.seguro = seguro
  }
}

async function fallo(r: Response): Promise<ErrorSubirYt> {
  const j = (await r.json().catch(() => null)) as {
    error?: { message?: string; errors?: { reason?: string }[] }
  } | null
  const motivo = j?.error?.errors?.[0]?.reason
  if (r.status === 401)
    return new ErrorSubirYt('YouTube pide volver a autorizar la publicación en Integraciones.', true)
  if (motivo === 'quotaExceeded' || motivo === 'uploadLimitExceeded')
    return new ErrorSubirYt('YouTube no admite más subidas hoy. Vuelve a aprobarla mañana.', true)
  if (r.status === 429 || r.status >= 500) return new ErrorSubirYt('YouTube no ha respondido.', false)
  return new ErrorSubirYt(`YouTube ha contestado: ${(j?.error?.message || r.status).toString().slice(0, 300)}`, true)
}

async function pedir(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new ErrorSubirYt('YouTube no ha respondido.', false)
  }
}

/** Abre la sesión de subida. Todavía no hay ningún vídeo en el canal. */
export async function abrirSesion(token: string, titulo: string, texto: string, bytes: number): Promise<string> {
  const r = await pedir(INICIO, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(bytes),
      'X-Upload-Content-Type': 'video/*',
    },
    body: JSON.stringify({
      snippet: { title: titulo, description: texto, categoryId: '22' },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    }),
  })
  if (!r.ok) throw await fallo(r)
  const sesion = r.headers.get('location')
  // La sesión se guarda y luego se le mandan peticiones: solo puede ser de Google.
  if (!sesion || !/^https:\/\/[a-z0-9.-]+\.googleapis\.com\//.test(sesion))
    throw new ErrorSubirYt('YouTube no ha abierto la subida.', false)
  return sesion
}

export type Avance = { videoId: string } | { desde: number } | { caducada: true }

async function leerAvance(r: Response): Promise<Avance> {
  if (r.status === 200 || r.status === 201) {
    const j = (await r.json().catch(() => null)) as { id?: string } | null
    if (!j?.id) throw new ErrorSubirYt('YouTube no ha devuelto el vídeo.', false)
    return { videoId: j.id }
  }
  if (r.status === 308) {
    const hasta = r.headers.get('range')?.match(/-(\d+)$/)?.[1]
    return { desde: hasta ? Number(hasta) + 1 : 0 }
  }
  if (r.status === 404 || r.status === 410) return { caducada: true }
  throw await fallo(r)
}

export async function consultarSesion(sesion: string, bytes: number): Promise<Avance> {
  return leerAvance(await pedir(sesion, { method: 'PUT', headers: { 'Content-Range': `bytes */${bytes}` } }))
}

export async function enviarTramo(sesion: string, archivo: ArchivoBunny, desde: number): Promise<Avance> {
  const hasta = Math.min(desde + TRAMO, archivo.bytes) - 1
  const origen = await pedir(archivo.url, { headers: { Range: `bytes=${desde}-${hasta}` } })
  const trozo = origen.ok ? await origen.arrayBuffer().catch(() => null) : null
  // Sin el tramo exacto no se envía nada: un CDN que ignorase «Range» mandaría el vídeo entero.
  if (trozo?.byteLength !== hasta - desde + 1) throw new ErrorSubirYt('No se pudo leer el vídeo de Bunny.', false)
  return leerAvance(
    await pedir(sesion, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${desde}-${hasta}/${archivo.bytes}` },
      body: trozo,
    })
  )
}
