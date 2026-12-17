// Medición de los píxeles de un reel EN EL NAVEGADOR: se muestrea el vídeo a 8 fps en un canvas de
// 54x96 y se pasa a analizarFotogramas (puro, en reel-style.ts). Coste de servidor: cero.

import { analizarFotogramas, type MedicionVisual } from '@/lib/social/reel-style'

const FPS = 8
const ANCHO = 54
const ALTO = 96
const MAX_SEGUNDOS = 120

const SIN_ACCESO =
  'No se pudo leer el vídeo: el enlace caducó o su origen no permite medir sus píxeles. Transcríbelo primero: se guarda en tu almacenamiento y ya se podrá medir.'

/**
 * Tras «seeked» Chromium aún puede no haber pintado el fotograma nuevo (se mediría el anterior una
 * y otra vez: cero cortes). requestVideoFrameCallback avisa cuando el fotograma está presentado; con
 * tope de tiempo porque si el seek cae en el mismo fotograma no llega ningún aviso.
 */
function fotogramaPresentado(video: HTMLVideoElement): Promise<void> {
  const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
  if (typeof v.requestVideoFrameCallback !== 'function') return new Promise((ok) => setTimeout(ok, 40))
  return new Promise((ok) => {
    const t = setTimeout(ok, 250)
    v.requestVideoFrameCallback!(() => (clearTimeout(t), ok()))
  })
}

const esperar = (el: HTMLMediaElement, evento: string, signal: AbortSignal) =>
  new Promise<void>((ok, ko) => {
    // Un abort que llegó ANTES de escuchar no dispara 'abort' nunca más: se comprueba aquí.
    if (signal.aborted) return ko(new DOMException('Cancelado', 'AbortError'))
    const fin = () => {
      el.removeEventListener(evento, listo)
      el.removeEventListener('error', fallo)
      signal.removeEventListener('abort', abortar)
    }
    const listo = () => (fin(), ok())
    const fallo = () => (fin(), ko(new Error(SIN_ACCESO)))
    const abortar = () => (fin(), ko(new DOMException('Cancelado', 'AbortError')))
    el.addEventListener(evento, listo, { once: true })
    el.addEventListener('error', fallo, { once: true })
    signal.addEventListener('abort', abortar, { once: true })
  })

/** Muestrea el vídeo a 8 fps en un canvas de 54x96 y mide cortes, transiciones y color. */
export async function medirVideo(
  url: string,
  onProgreso: (p: number) => void,
  signal: AbortSignal
): Promise<MedicionVisual> {
  // Se descarga UNA vez como Blob: un blob: URL siempre admite saltos (no depende de que el servidor
  // soporte peticiones Range — sin ellas el seek se queda en 0 y se mediría «cero cortes» en silencio)
  // y sus píxeles son legibles porque la descarga ya pasó por CORS.
  let blobUrl: string | null = null
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.playsInline = true
  try {
    let resp: Response
    try {
      resp = await fetch(url, { signal })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new Error(SIN_ACCESO)
    }
    if (!resp.ok) throw new Error(SIN_ACCESO)
    blobUrl = URL.createObjectURL(await resp.blob())
    video.src = blobUrl
    await esperar(video, 'loadeddata', signal)
    const dur = Math.min(Number.isFinite(video.duration) ? video.duration : 0, MAX_SEGUNDOS)
    if (dur <= 0) throw new Error('El vídeo no tiene duración legible.')
    const canvas = document.createElement('canvas')
    canvas.width = ANCHO
    canvas.height = ALTO
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Este navegador no permite medir el vídeo.')
    const frames: { t: number; px: Uint8ClampedArray }[] = []
    for (let k = 0; k * (1 / FPS) < dur; k++) {
      const t = k / FPS
      const presentado = fotogramaPresentado(video)
      video.currentTime = t
      await esperar(video, 'seeked', signal)
      await presentado
      if (signal.aborted) throw new DOMException('Cancelado', 'AbortError')
      // Guarda: si el seek no llegó a su sitio, mejor fallar en voz alta que medir el fotograma equivocado.
      if (Math.abs(video.currentTime - t) > 0.5) throw new Error('El navegador no pudo recorrer este vídeo.')
      ctx.drawImage(video, 0, 0, ANCHO, ALTO)
      try {
        frames.push({ t, px: ctx.getImageData(0, 0, ANCHO, ALTO).data })
      } catch {
        // Canvas «contaminado»: el servidor del vídeo no permite leer sus píxeles (CORS).
        throw new Error(SIN_ACCESO)
      }
      if (k % 8 === 0) onProgreso(t / dur)
    }
    onProgreso(1)
    return analizarFotogramas(frames, ANCHO, ALTO, FPS)
  } finally {
    video.removeAttribute('src')
    video.load()
    if (blobUrl) URL.revokeObjectURL(blobUrl)
  }
}
