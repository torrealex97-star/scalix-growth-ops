// Acceso a la API de reuniones de Fathom y formato de su contenido.
//
// Está aquí y no dentro del sync porque hay DOS sitios que necesitan lo mismo: el sync de historial
// (recorre todas las reuniones) y la resolución manual de la cola de revisión (busca UNA reunión
// concreta que una persona acaba de asignar a una cita). Antes de extraerlo, el formato de la
// transcripción vivía inline en el sync; duplicarlo habría dejado dos versiones del mismo texto
// divergiendo.
//
// Solo se usan parámetros documentados del endpoint (`limit`, `cursor`, `include_summary`,
// `include_transcript`). No se inventa un filtro por id: si la API lo soporta, no consta, y pedir un
// parámetro inexistente devolvería la primera página como si fuera el resultado de la búsqueda.
//
// RATE LIMIT: las peticiones con `include_summary` o `include_transcript` son «heavy» para Fathom
// (30/min y, con carga, hasta 5/min). Un 429 no puede tumbar la pasada ni hacer perder el cursor:
// se respeta `Retry-After` (o `RateLimit-Reset`) y se espacian las páginas según `RateLimit-Limit`.

export type FathomMeeting = Record<string, unknown>

export type FathomRateLimit = {
  limit: number | null
  remaining: number | null
  resetSeconds: number | null
}

/** Estado compartido entre páginas de una misma pasada para no volver a pedir antes de tiempo. */
export type FathomPacer = {
  nextAllowedAt: number
  intervaloMs: number
}

export type FathomApiErrorCode = 'limite_de_uso' | 'red' | 'timeout' | 'clave_invalida' | 'api'

export class FathomApiError extends Error {
  readonly code: FathomApiErrorCode
  readonly status?: number
  readonly retryAfterMs?: number

  constructor(message: string, code: FathomApiErrorCode, opts: { status?: number; retryAfterMs?: number } = {}) {
    super(message)
    this.name = 'FathomApiError'
    this.code = code
    this.status = opts.status
    this.retryAfterMs = opts.retryAfterMs
  }
}

const MEETINGS_URL = 'https://api.fathom.ai/external/v1/meetings'
const MAX_INTENTOS = 4
const REINTENTO_BASE_MS = 5_000

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)))

/** Identificador estable de una reunión: el que se estampa en `appointments.fathom_meeting_id`. */
export function meetingId(meeting: FathomMeeting): string | null {
  return text(meeting.share_url) || text(meeting.url)
}

/** Resumen de Fathom en markdown, o null si esa reunión no lo trae. */
export function meetingSummary(meeting: FathomMeeting): string | null {
  const summary = meeting.default_summary as FathomMeeting | undefined
  return text(summary?.markdown_formatted)
}

/**
 * Transcripción en texto plano, una línea por intervención. null si la reunión no trae
 * transcripción — que NO es lo mismo que una transcripción vacía, y por eso el sync distingue
 * `transcript_status` 'listo' de 'no_aplica'.
 */
export function meetingTranscript(meeting: FathomMeeting): string | null {
  if (!Array.isArray(meeting.transcript)) return null
  return (meeting.transcript as FathomMeeting[])
    .map((line) => {
      const speaker = line.speaker as FathomMeeting | undefined
      return `[${text(line.timestamp) || ''}] ${text(speaker?.display_name) || 'Speaker'}: ${text(line.text) || ''}`
    })
    .join('\n')
}

/** Milisegundos de `Retry-After` (segundos o fecha HTTP). null si no viene o no es válido. */
export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  const raw = value.trim()
  if (!raw) return null
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const seconds = Number(raw)
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null
  }
  const date = Date.parse(raw)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - now)
}

function numericHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name)
  if (!raw) return null
  const n = Number(raw.trim())
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Cabeceras de rate limit de Fathom (IETF `RateLimit-*`). */
export function rateLimitInfo(headers: Headers): FathomRateLimit {
  return {
    limit: numericHeader(headers, 'ratelimit-limit'),
    remaining: numericHeader(headers, 'ratelimit-remaining'),
    resetSeconds: numericHeader(headers, 'ratelimit-reset'),
  }
}

export async function fetchMeetingsPage(
  apiKey: string,
  cursor: string,
  opts: {
    limit?: number
    deadlineMs?: number
    pacer?: FathomPacer
    maxIntentos?: number
    baseRetryMs?: number
  } = {}
): Promise<{ items: FathomMeeting[]; nextCursor: string; rateLimit: FathomRateLimit }> {
  const url = new URL(MEETINGS_URL)
  url.searchParams.set('limit', String(Math.max(1, Math.min(opts.limit ?? 100, 100))))
  url.searchParams.set('include_summary', 'true')
  url.searchParams.set('include_transcript', 'true')
  if (cursor) url.searchParams.set('cursor', cursor)

  const maxIntentos = Math.max(1, opts.maxIntentos ?? MAX_INTENTOS)
  const baseRetry = Math.max(250, opts.baseRetryMs ?? REINTENTO_BASE_MS)
  let ultimoError: FathomApiError | null = null

  for (let intento = 0; intento < maxIntentos; intento++) {
    const ahora = Date.now()
    if (opts.deadlineMs && ahora >= opts.deadlineMs) {
      throw new FathomApiError('Se agotó el tiempo antes de pedir otra página a Fathom.', 'timeout')
    }
    const timeoutMs = opts.deadlineMs ? Math.max(1_000, Math.min(20_000, opts.deadlineMs - ahora)) : 20_000

    let response: Response
    try {
      response = await fetch(url, {
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (e) {
      const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
      ultimoError = new FathomApiError(
        timeout ? 'Fathom tardó demasiado en responder.' : 'No se pudo contactar con Fathom.',
        timeout ? 'timeout' : 'red'
      )
      if (intento < maxIntentos - 1) {
        const espera = Math.min(30_000, baseRetry * 2 ** intento)
        const cabe = !opts.deadlineMs || Date.now() + espera + 500 < opts.deadlineMs
        if (cabe) {
          await sleep(espera)
          if (opts.pacer) {
            opts.pacer.intervaloMs = Math.max(opts.pacer.intervaloMs, Math.min(60_000, espera))
            opts.pacer.nextAllowedAt = Date.now() + opts.pacer.intervaloMs
          }
          continue
        }
      }
      throw ultimoError
    }

    const body = (await response.json().catch(() => ({}))) as {
      items?: FathomMeeting[]
      next_cursor?: string | null
      message?: string
    }
    if (!response.ok) {
      const status = response.status
      const message = body.message || `Fathom respondió ${status}`
      const reintentable = status === 429 || status >= 500
      if (reintentable) {
        const info = rateLimitInfo(response.headers)
        const retryHeader = retryAfterMs(response.headers.get('retry-after'))
        const resetMs = info.resetSeconds !== null ? info.resetSeconds * 1000 : null
        const defaultMs = Math.min(60_000, baseRetry * 2 ** intento)
        const espera = Math.max(status === 429 ? 1_000 : 250, retryHeader ?? resetMs ?? defaultMs)
        ultimoError = new FathomApiError(message, status === 429 ? 'limite_de_uso' : 'red', {
          status,
          retryAfterMs: espera,
        })
        if (intento < maxIntentos - 1) {
          const cabe = !opts.deadlineMs || Date.now() + espera + 500 < opts.deadlineMs
          if (cabe) {
            await sleep(espera)
            if (opts.pacer) {
              // Tras un 429 bajamos el ritmo de las páginas siguientes, no solo esperamos una vez.
              opts.pacer.intervaloMs = Math.max(opts.pacer.intervaloMs, Math.min(60_000, espera))
              opts.pacer.nextAllowedAt = Date.now() + opts.pacer.intervaloMs
            }
            continue
          }
        }
        throw ultimoError
      }
      throw new FathomApiError(message, status === 401 || status === 403 ? 'clave_invalida' : 'api', { status })
    }

    const info = rateLimitInfo(response.headers)
    if (opts.pacer) {
      // Las llamadas con resumen/transcripción son heavy: como máximo 30/min aunque el límite
      // global de Fathom sea 60/min. Si Fathom anuncia un límite menor (bajo carga), se respeta.
      const limite = Math.min(info.limit && info.limit > 0 ? info.limit : 30, 30)
      const intervalo = Math.max(500, Math.ceil(60_000 / limite))
      opts.pacer.intervaloMs = Math.max(opts.pacer.intervaloMs, intervalo)
      let next = Date.now() + opts.pacer.intervaloMs
      if (info.remaining === 0 && info.resetSeconds !== null) {
        next = Math.max(next, Date.now() + info.resetSeconds * 1000 + 250)
      }
      opts.pacer.nextAllowedAt = next
    }
    return { items: body.items ?? [], nextCursor: body.next_cursor || '', rateLimit: info }
  }

  throw ultimoError ?? new FathomApiError('Fathom no respondió.', 'red')
}

/**
 * Busca una reunión por su identificador recorriendo páginas hasta encontrarla.
 *
 * Devuelve `null` si no aparece en las `maxPages` primeras páginas: con 100 por página son las 2.000
 * reuniones más recientes. Que devuelva null NO significa que la reunión no exista — significa que
 * está más atrás de lo que se ha buscado, y quien llama tiene que decirlo así en pantalla en vez de
 * presentarlo como "sin transcripción".
 */
export async function findMeetingById(
  apiKey: string,
  id: string,
  opts: { maxPages?: number } = {}
): Promise<FathomMeeting | null> {
  const maxPages = opts.maxPages ?? 20
  let cursor = ''
  for (let page = 0; page < maxPages; page++) {
    const { items, nextCursor } = await fetchMeetingsPage(apiKey, cursor)
    const found = items.find((m) => meetingId(m) === id)
    if (found) return found
    if (!nextCursor) return null
    cursor = nextCursor
  }
  return null
}

/**
 * ¿Es válida esta clave de Fathom? Una llamada mínima (1 reunión, sin resumen ni transcripción):
 * sirve para rechazar una clave mal pegada ANTES de guardarla, sin descargar contenido.
 */
export async function validarClaveFathom(
  apiKey: string
): Promise<{ ok: true } | { ok: false; motivo: 'clave_invalida' | 'error' | 'red'; detalle?: string }> {
  try {
    const url = new URL(MEETINGS_URL)
    url.searchParams.set('limit', '1')
    const response = await fetch(url, {
      headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) return { ok: true }
    if (response.status === 401 || response.status === 403) return { ok: false, motivo: 'clave_invalida' }
    return { ok: false, motivo: 'error', detalle: `Fathom respondió ${response.status}` }
  } catch {
    return { ok: false, motivo: 'red' }
  }
}
