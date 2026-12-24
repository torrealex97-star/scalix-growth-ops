// Clips de un vídeo largo. La IA solo elige DÓNDE (número de la primera y la última frase): el texto y los minutos salen
// siempre de la transcripción. Así un clip no puede llevar una frase que no se dijo.
import type { Palabra } from '@/lib/social/reel-style'

export type Segmento = { t: number; texto: string }
export type Clip = { desde: number; hasta: number; frase: string; texto: string; tipo: TipoClip }

export const TIPOS_CLIP = {
  dato: 'Dato y solución',
  contracorriente: 'Va a contracorriente',
  historia: 'Historia cerrada',
  consejo: 'Consejo que se aplica solo',
  error: 'Error y cómo evitarlo',
} as const
export type TipoClip = keyof typeof TIPOS_CLIP

const MIN_S = 15
const MAX_S = 70
export const MAX_CLIPS = 5
export const MAX_SEGMENTOS = 1500

const segundos = (h: string | undefined, m: string, s: string) => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s)

/**
 * Lo que se copia de «Mostrar transcripción» en YouTube (minuto y texto, en la misma línea o en dos), o un SRT/VTT.
 * Sin minutos no hay clips que señalar: devuelve vacío.
 */
export function leerTranscripcion(texto: string): Segmento[] {
  const r: Segmento[] = []
  let ultimo: Segmento | null = null
  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.replace(/<[^>]+>/g, '').trim()
    if (!linea || /^\d+$/.test(linea) || /^WEBVTT/i.test(linea)) continue
    const m = linea.match(/^\[?(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,]\d+)?\]?(?:\s*-->\s*[\d:.,]+.*)?\s*(.*)$/)
    if (m) {
      ultimo = { t: segundos(m[1], m[2], m[3]), texto: m[4] }
      r.push(ultimo)
    } else if (ultimo) ultimo.texto = `${ultimo.texto} ${linea}`.trim()
  }
  return r.filter((s, i) => s.texto && (i === 0 || s.t >= r[i - 1].t)).slice(0, MAX_SEGMENTOS)
}

/** Palabras medidas → frases, cortando en el punto, en una pausa o a las 25 palabras. */
export function segmentosDePalabras(palabras: Palabra[]): Segmento[] {
  const r: Segmento[] = []
  let act: string[] = []
  let t = 0
  palabras.forEach((p, i) => {
    if (!act.length) t = p.t0
    act.push(p.w)
    const sig = palabras[i + 1]
    if (!sig || /[.!?…]$/.test(p.w) || sig.t0 - p.t1 > 0.7 || act.length >= 25) {
      r.push({ t, texto: act.join(' ') })
      act = []
    }
  })
  return r.slice(0, MAX_SEGMENTOS)
}

/** Descarta lo que la IA señale fuera de la transcripción, demasiado corto o largo, o pisando otro clip. */
export function clipsValidos(raw: unknown, segs: Segmento[], duracion: number): Clip[] {
  const lista = (raw as { clips?: unknown } | null)?.clips
  if (!Array.isArray(lista)) return []
  const r: Clip[] = []
  for (const x of lista as { inicio?: unknown; fin?: unknown; tipo?: unknown }[]) {
    const a = Number(x?.inicio)
    const b = Number(x?.fin)
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a || b >= segs.length) continue
    const desde = segs[a].t
    const hasta = segs[b + 1]?.t ?? duracion
    const d = hasta - desde
    if (d < MIN_S || d > MAX_S || r.some((c) => desde < c.hasta && hasta > c.desde)) continue
    const texto = segs
      .slice(a, b + 1)
      .map((s) => s.texto)
      .join(' ')
    const frase = texto.match(/^.*?[.!?…](?=\s|$)/)?.[0] ?? texto
    r.push({
      desde,
      hasta,
      texto,
      frase: frase.length > 110 ? `${frase.slice(0, 109).trimEnd()}…` : frase,
      tipo: typeof x.tipo === 'string' && x.tipo in TIPOS_CLIP ? (x.tipo as TipoClip) : 'consejo',
    })
    if (r.length === MAX_CLIPS) break
  }
  return r
}
