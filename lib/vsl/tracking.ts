import { originAllowed } from '@/lib/tracking/ingest'

// Tope de un vídeo razonable (24 h): comparten el saneado de seconds sueltos, posiciones y
// duraciones que llegan del cliente. Cualquier cosa igual o mayor es basura, no visión.
export const MAX_VIDEO_SECONDS = 86_400

export type SitioOrigen = { allowed_origins: string[] | null; allow_localhost: boolean }

/**
 * ¿Puede este `Origin` identificar una sesión de la subcuenta?
 *
 * `identify` escribe email/nombre (PII) sobre una sesión, así que el UUID por sí solo no basta.
 * Se reutiliza la allowlist que ya existe para el pixel (`tracking_sites.allowed_origins`, con
 * `originAllowed`): los dominios donde el cliente instaló su pixel son los mismos donde vive su
 * embed. El propio origen de la app siempre vale porque el reproductor se sirve desde aquí y su
 * `fetch` es same-origin. Sin `Origin`/`Referer` no hay credencial: se rechaza (a diferencia del
 * pixel, donde un `null` solo ocurre en same-origin y no escribe PII).
 */
export function origenIdentidadPermitido(origen: string | null, origenPropio: string, sitios: SitioOrigen[]): boolean {
  if (!origen) return false
  const limpio = origen.replace(/\/+$/, '')
  if (limpio === origenPropio.replace(/\/+$/, '')) return true
  return sitios.some((sitio) => originAllowed(limpio, sitio.allowed_origins ?? [], sitio.allow_localhost))
}

export interface VslWatchInterval {
  start: number
  end: number
  rate: number
}

export function sanitizeWatchIntervals(input: unknown): VslWatchInterval[] {
  if (!Array.isArray(input)) return []

  return input
    .slice(0, 240)
    .map((value) => {
      const row = value as Partial<VslWatchInterval>
      const start = Number(row.start)
      const end = Number(row.end)
      const rate = Number(row.rate) || 1
      return { start, end, rate }
    })
    .filter(
      ({ start, end, rate }) =>
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        Number.isFinite(rate) &&
        start >= 0 &&
        end > start &&
        end <= MAX_VIDEO_SECONDS &&
        end - start <= 5 &&
        rate > 0 &&
        rate <= 4
    )
}

/** Hueco entre dos muestras seguidas del reproductor (microsegundos). Un salto real mueve el vídeo mucho más. */
const HUECO_ENTRE_MUESTRAS = 0.05

/**
 * Une las muestras seguidas en un solo tramo. El reproductor mide cada ~0,25 s y cada muestra ocupaba una fila con sus
 * índices: el mismo rato visto cabe en una. Un salto, un rebobinado o un cambio de velocidad empiezan tramo nuevo.
 */
export function unirIntervalos(intervals: VslWatchInterval[]): VslWatchInterval[] {
  const out: VslWatchInterval[] = []
  for (const i of intervals) {
    const ultimo = out[out.length - 1]
    if (
      ultimo &&
      ultimo.rate === i.rate &&
      Math.abs(i.start - ultimo.end) <= HUECO_ENTRE_MUESTRAS &&
      i.end > ultimo.end
    )
      ultimo.end = i.end
    else out.push({ ...i })
  }
  return out
}

export function secondsFromIntervals(intervals: VslWatchInterval[]): number[] {
  const seconds = new Set<number>()
  for (const interval of intervals) {
    const first = Math.floor(interval.start)
    const last = Math.ceil(interval.end)
    for (let second = first; second < last; second += 1) seconds.add(second)
  }
  return Array.from(seconds).sort((a, b) => a - b)
}
