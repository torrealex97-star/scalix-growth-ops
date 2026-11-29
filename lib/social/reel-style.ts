// Estilo de un reel MEDIDO, no adivinado.
//
// Inspirado en Visual Style Builder (KallawayContent/visual-style-builder, MIT): un vídeo corto se
// descompone en piezas de estilo (montaje, color, transiciones, hook, ritmo de habla, estructura) y
// cada pieza sale con un titular, unas medidas (specs) y unas REGLAS para que un editor —humano o
// IA— la reproduzca con material nuevo. Las piezas buenas de varios reels se guardan y combinan en
// una guía de estilo propia.
//
// Lo que adaptamos y por qué:
//  - Ellos miden con OpenCV/Apple Vision en local. Aquí no hay Python ni ffmpeg en el servidor, y el
//    free tier no admite procesar vídeo en la función: los píxeles se miden EN EL NAVEGADOR (canvas)
//    con los mismos algoritmos (histograma HSV 12x4x4 + distancia de Bhattacharyya para los cortes,
//    percentiles de L* en Lab para el color, picos de luma para los flashes) y el audio con los
//    timestamps por palabra de Whisper. Este módulo es puro: recibe números, devuelve números.
//  - Se guarda la MEDICIÓN BRUTA (cortes, palabras, grado) y las piezas se derivan al pintar: si
//    mañana cambian los umbrales, no hay que volver a medir nada.
//  - Cada pieza declara su origen: 'medido' (píxeles/audio) o 'estimado' (IA). La IA nunca firma
//    como medido algo que solo ha inferido.

import { formatNumber } from '@/lib/utils'
import { hookHablado, puntuarHook } from '@/lib/content/hookscore'

// ── Tipos ────────────────────────────────────────────────────────────────────

export type Origen = 'medido' | 'estimado'
export type ClavePieza = 'hook' | 'habla' | 'estructura' | 'montaje' | 'transiciones' | 'color'

export const ORDEN_PIEZAS: ClavePieza[] = ['hook', 'habla', 'estructura', 'montaje', 'transiciones', 'color']
export const TITULO_PIEZA: Record<ClavePieza, string> = {
  hook: 'Hook (0-3 s)',
  habla: 'Ritmo de habla',
  estructura: 'Estructura del guion',
  montaje: 'Ritmo de montaje',
  transiciones: 'Transiciones',
  color: 'Color y luz',
}

export type PiezaEstilo = {
  clave: ClavePieza
  titulo: string
  titular: string
  specs: [string, string][]
  reglas: string[]
  origen: Origen
  /** De dónde sale el dato, en palabras del usuario: «audio», «píxeles», «IA». */
  fuente: 'audio' | 'píxeles' | 'IA'
}

export type Palabra = { w: string; t0: number; t1: number }

/** Medición del audio (Whisper con timestamps por palabra). Se guarda en ai_analysis.medicion. */
export type MedicionAudio = { version: 1; duracion: number; palabras: Palabra[] }

export type Grado = {
  negro: number
  blanco: number
  medio: number
  contraste: number
  saturacion: number
  calidez: number
  sombras: string
  medios: string
  luces: string
  tinteSombras: [number, number]
  tinteLuces: [number, number]
}

export type TipoTransicion = 'corte seco' | 'flash blanco' | 'fundido / desenfoque'

/** Medición de los píxeles (navegador). Se guarda en ai_analysis.estilo_visual. */
export type MedicionVisual = {
  version: 1
  fps: number
  duracion: number
  cortes: number[]
  transiciones: { t: number; tipo: TipoTransicion }[]
  grado: Grado | null
}

export type Beat = { desde: number; hasta: number; tipo: string; resumen: string }

/** Lo que de ai_analysis/analysis_json interesa aquí (todo opcional: análisis antiguos no lo tienen). */
export type AnalisisConMedicion = {
  hook?: string
  estructura?: string
  beats?: Beat[]
  angulo?: string
  nivel_conciencia?: string
  impulso?: string
  reglas?: string[]
  medicion?: MedicionAudio | null
  estilo_visual?: MedicionVisual | null
}

// ── Formato ──────────────────────────────────────────────────────────────────

const d1 = (x: number) => formatNumber(x, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const d0 = (x: number) => formatNumber(Math.round(x))
const pct = (x: number) => `${d0(x * 100)}%`
const seg = (x: number) => `${d1(x)} s`
const mayus = (t: string) => t.slice(0, 1).toUpperCase() + t.slice(1)

export function mediana(xs: number[]): number {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  if (!s.length) return 0
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function percentil(sorted: Float32Array | number[], p: number): number {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))
  return sorted[i]
}

// ── Audio: hook y ritmo de habla ─────────────────────────────────────────────

/** Normaliza lo que devuelve Whisper (verbose_json) y descarta basura: tiempos no finitos o al revés. */
export function limpiarPalabras(raw: unknown, max = 900): Palabra[] {
  if (!Array.isArray(raw)) return []
  const out: Palabra[] = []
  for (const r of raw) {
    const o = r as { word?: unknown; w?: unknown; start?: unknown; end?: unknown; t0?: unknown; t1?: unknown }
    const w = String(o.word ?? o.w ?? '').trim()
    const t0 = Number(o.start ?? o.t0)
    const t1 = Number(o.end ?? o.t1)
    if (!w || !Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0 || t0 < 0) continue
    out.push({ w, t0: Math.round(t0 * 100) / 100, t1: Math.round(t1 * 100) / 100 })
    if (out.length >= max) break
  }
  return out.sort((a, b) => a.t0 - b.t0)
}

/** Transcripción con marcas de tiempo cada `cada` segundos, para que la IA ancle beats a tiempos reales. */
export function transcripcionTemporizada(palabras: Palabra[], cada = 3): string {
  if (!palabras.length) return ''
  const bloques = new Map<number, string[]>()
  for (const p of palabras) {
    const k = Math.floor(p.t0 / cada)
    bloques.set(k, [...(bloques.get(k) || []), p.w])
  }
  return [...bloques.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, ws]) => `[${k * cada}-${(k + 1) * cada}s] ${ws.join(' ')}`)
    .join('\n')
}

const CTA_VERBAL =
  /^(comenta|comentad|comenten|escribe|escribid|link|enlace|bio|sígueme|sigueme|guarda|guárdalo|comparte|dm|mensaje)/i

export type ResumenHabla = {
  arranque: number
  textoHook: string
  palabrasHook: number
  ppsHook: number
  pps: number
  ppm: number
  pausas: number
  pausaMax: number
  silencio: number
  por5s: number[]
  cta: number | null
  duracion: number
}

export function resumirHabla(m: MedicionAudio): ResumenHabla | null {
  const ps = m.palabras
  if (!ps.length) return null
  const duracion = Math.max(m.duracion || 0, ps[ps.length - 1].t1)
  const hook = ps.filter((p) => p.t0 < 3)
  const habladoDesde = ps[0].t0
  const habladoHasta = ps[ps.length - 1].t1
  const tramo = Math.max(0.5, habladoHasta - habladoDesde)
  const huecos: number[] = []
  for (let i = 1; i < ps.length; i++) huecos.push(Math.max(0, ps[i].t0 - ps[i - 1].t1))
  const pausas = huecos.filter((g) => g >= 0.6)
  const voz = ps.reduce((s, p) => s + (p.t1 - p.t0), 0)
  const por5s = Array.from({ length: Math.max(1, Math.ceil(duracion / 5)) }, (_, k) =>
    ps.reduce((n, p) => n + (p.t0 >= k * 5 && p.t0 < (k + 1) * 5 ? 1 : 0), 0)
  )
  // El CTA verbal solo cuenta en el último 40%: un «comenta» en el segundo 2 es parte del hook.
  const cta = ps.find((p) => p.t0 >= duracion * 0.6 && CTA_VERBAL.test(p.w.replace(/^[^\p{L}]+/u, '')))
  return {
    arranque: habladoDesde,
    textoHook: hook.map((p) => p.w).join(' '),
    palabrasHook: hook.length,
    ppsHook: hook.length / 3,
    pps: ps.length / tramo,
    ppm: (ps.length / tramo) * 60,
    pausas: pausas.length,
    pausaMax: huecos.length ? Math.max(...huecos) : 0,
    silencio: Math.max(0, Math.min(1, 1 - voz / duracion)),
    por5s,
    cta: cta ? cta.t0 : null,
    duracion,
  }
}

/** Umbrales para español en vídeo corto (conversación normal ≈ 2,5 palabras/s). */
export function velocidadHabla(pps: number): string {
  return pps >= 3.4 ? 'muy rápido' : pps >= 2.8 ? 'rápido' : pps >= 2.2 ? 'conversacional' : 'pausado'
}

export function piezasDeAudio(m: MedicionAudio | null | undefined): PiezaEstilo[] {
  const r = m ? resumirHabla(m) : null
  if (!r || !m) return []
  // Puntuación del hook hablado (port de hookscore.py de youtube-agent-skill). Es una HEURÍSTICA sobre
  // palabras medidas: se dice en la propia etiqueta para que nadie la lea como predicción.
  const frase = hookHablado(m.palabras)
  const nota = puntuarHook(frase)
  const hook: PiezaEstilo = {
    clave: 'hook',
    titulo: TITULO_PIEZA.hook,
    titular:
      r.arranque <= 0.4
        ? `Habla desde el primer fotograma: ${r.palabrasHook} palabras en 3 s`
        : `Arranca a hablar en el ${seg(r.arranque)}: ${r.palabrasHook} palabras en 3 s`,
    specs: [
      ['Primera palabra', seg(r.arranque)],
      ['Palabras en 0-3 s', String(r.palabrasHook)],
      ['Velocidad del hook', `${d1(r.ppsHook)} palabras/s`],
      ['Dicho en 0-3 s', r.textoHook ? `«${r.textoHook}»` : '—'],
      ...(nota
        ? ([
            ['Nota del hook (heurística)', `${nota.veredicto}/100 · ${nota.banda}`],
            ['Fórmula', nota.formula ?? 'ninguna (suena a resumen, no a hook)'],
            ['Propiedad más floja', `${nota.masDebil} (${nota.propiedades[nota.masDebil]})`],
          ] as [string, string][])
        : []),
    ],
    reglas: [
      r.arranque <= 0.4
        ? 'Empieza a hablar en el primer fotograma: nada de silencio ni de intro.'
        : `Recorta el arranque: aquí la voz entra en el ${seg(r.arranque)}; en tu versión, que entre antes de 0,4 s.`,
      `Mete unas ${r.palabrasHook} palabras en los 3 primeros segundos (${d1(r.ppsHook)} por segundo).`,
      ...(r.textoHook ? [`Estructura del gancho a imitar (no copiar): «${r.textoHook}».`] : []),
      ...(nota && nota.banda !== 'fuerte' ? [`Para mejorarlo: ${nota.arreglo}.`] : []),
      ...(nota?.formula ? [`Fórmula a reutilizar: «${nota.formula}».`] : []),
    ],
    origen: 'medido',
    fuente: 'audio',
  }
  const habla: PiezaEstilo = {
    clave: 'habla',
    titulo: TITULO_PIEZA.habla,
    titular: `${mayus(velocidadHabla(r.pps))}: ${d1(r.pps)} palabras por segundo`,
    specs: [
      ['Palabras por minuto', d0(r.ppm)],
      ['Pausas de 0,6 s o más', String(r.pausas)],
      ['Pausa más larga', seg(r.pausaMax)],
      ['Tiempo sin voz', pct(r.silencio)],
      ['CTA verbal', r.cta == null ? 'no detectado' : `en el ${seg(r.cta)} (${pct(r.cta / r.duracion)} del vídeo)`],
    ],
    reglas: [
      `Habla a unas ${d0(r.ppm)} palabras por minuto (${velocidadHabla(r.pps)}).`,
      r.pausas <= 1
        ? 'Sin pausas: corta cada silencio en edición (jump cuts).'
        : `Deja ${r.pausas} pausas marcadas como máximo; el resto, fuera en edición.`,
      ...(r.cta != null ? [`Lanza el CTA hacia el ${pct(r.cta / r.duracion)} del vídeo, no antes.`] : []),
    ],
    origen: 'medido',
    fuente: 'audio',
  }
  return [hook, habla]
}

// ── Píxeles: color (sRGB → Lab) ──────────────────────────────────────────────

const lin = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const fLab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116)

/** sRGB 0-255 → CIE Lab (D65). L 0-100, a/b con 0 = neutro. */
export function rgbALab(r: number, g: number, b: number): [number, number, number] {
  const R = lin(r)
  const G = lin(g)
  const B = lin(b)
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883
  const fx = fLab(x)
  const fy = fLab(y)
  const fz = fLab(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`

/** Grado de color de un conjunto de fotogramas RGBA (mismo cálculo que grade_of de Visual Style Builder). */
export function medirGrado(frames: Uint8ClampedArray[]): Grado | null {
  const total = frames.reduce((n, f) => n + f.length / 4, 0)
  if (total < 50) return null
  const L = new Float32Array(total)
  const A = new Float32Array(total)
  const Bv = new Float32Array(total)
  const rgb = new Uint8Array(total * 3)
  let sat = 0
  let k = 0
  for (const f of frames) {
    for (let i = 0; i < f.length; i += 4, k++) {
      const r = f[i]
      const g = f[i + 1]
      const b = f[i + 2]
      const [l, a, bb] = rgbALab(r, g, b)
      L[k] = l
      A[k] = a
      Bv[k] = bb
      rgb[k * 3] = r
      rgb[k * 3 + 1] = g
      rgb[k * 3 + 2] = b
      const mx = Math.max(r, g, b)
      sat += mx === 0 ? 0 : (mx - Math.min(r, g, b)) / mx
    }
  }
  const orden = Float32Array.from(L).sort()
  const q1 = percentil(orden, 1)
  const q25 = percentil(orden, 25)
  const q50 = percentil(orden, 50)
  const q75 = percentil(orden, 75)
  const q99 = percentil(orden, 99)
  const tono = (sel: (l: number) => boolean) => {
    let n = 0
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    let bb = 0
    for (let i = 0; i < total; i++) {
      if (!sel(L[i])) continue
      n++
      r += rgb[i * 3]
      g += rgb[i * 3 + 1]
      b += rgb[i * 3 + 2]
      a += A[i]
      bb += Bv[i]
    }
    if (n < 20) return { hex: '#808080', tinte: [0, 0] as [number, number] }
    return {
      hex: hex(r / n, g / n, b / n),
      tinte: [Math.round((a / n) * 10) / 10, Math.round((bb / n) * 10) / 10] as [number, number],
    }
  }
  const sh = tono((l) => l < q25)
  const mi = tono((l) => l >= q25 && l <= q75)
  const hi = tono((l) => l > q75)
  let calidez = 0
  for (let i = 0; i < total; i++) calidez += Bv[i]
  const r1 = (x: number) => Math.round(x * 10) / 10
  return {
    negro: r1(q1),
    blanco: r1(q99),
    medio: r1(q50),
    contraste: r1(q99 - q1),
    saturacion: Math.round((sat / total) * 1000) / 1000,
    calidez: r1(calidez / total),
    sombras: sh.hex,
    medios: mi.hex,
    luces: hi.hex,
    tinteSombras: sh.tinte,
    tinteLuces: hi.tinte,
  }
}

export function nombreTinte([a, b]: [number, number]): string {
  if (Math.abs(a) < 2 && Math.abs(b) < 2) return 'neutras'
  const ang = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  const nombres: [number, string][] = [
    [30, 'magenta-rojizas'],
    [75, 'anaranjadas'],
    [105, 'amarillas'],
    [160, 'verdosas'],
    [220, 'turquesa'],
    [275, 'azuladas'],
    [330, 'violetas'],
    [360, 'magenta-rojizas'],
  ]
  return nombres.find(([lim]) => ang <= lim)![1]
}

export function piezaColor(g: Grado | null | undefined): PiezaEstilo | null {
  if (!g) return null
  const clave = g.medio < 32 ? 'clave baja (oscuro)' : g.medio > 62 ? 'clave alta (luminoso)' : 'clave media'
  const satW = g.saturacion < 0.22 ? 'apagada' : g.saturacion > 0.42 ? 'intensa' : 'natural'
  const contW = g.contraste < 55 ? 'suave' : g.contraste > 80 ? 'marcado' : 'normal'
  const temp = g.calidez > 6 ? 'cálido' : g.calidez < -3 ? 'frío' : 'neutro'
  return {
    clave: 'color',
    titulo: TITULO_PIEZA.color,
    titular: `${mayus(clave)}, saturación ${satW}, sombras ${nombreTinte(g.tinteSombras)}, luces ${nombreTinte(g.tinteLuces)}`,
    specs: [
      ['Clave', clave],
      ['Contraste', `${contW} (${d0(g.contraste)})`],
      ['Saturación', `${satW} (${pct(g.saturacion)})`],
      ['Balance de blancos', temp],
      ['Punto negro / blanco', `L ${d0(g.negro)} / L ${d0(g.blanco)}`],
      ['Paleta (sombras · medios · luces)', `${g.sombras} · ${g.medios} · ${g.luces}`],
    ],
    reglas: [
      `Etalona en ${clave}, saturación ${satW}, contraste ${contW}, balance ${temp}.`,
      g.negro < 3
        ? `Negros aplastados (L ${d0(g.negro)}); blancos cerca de L ${d0(g.blanco)}.`
        : `Negros levantados a L ${d0(g.negro)} aprox.; blancos cerca de L ${d0(g.blanco)}.`,
      `Sombras ${nombreTinte(g.tinteSombras)} y luces ${nombreTinte(g.tinteLuces)}.`,
    ],
    origen: 'medido',
    fuente: 'píxeles',
  }
}

// ── Píxeles: cortes (histograma HSV + Bhattacharyya, como analyze.py) ───────

const BINS_H = 12
const BINS_S = 4
const BINS_V = 4
export const BINS_HSV = BINS_H * BINS_S * BINS_V

/** Histograma HSV 12x4x4 (rangos de OpenCV) de las filas [y0, y1) de un fotograma RGBA. */
export function histogramaHsv(px: Uint8ClampedArray, ancho: number, y0: number, y1: number): Float32Array {
  const h = new Float32Array(BINS_HSV)
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < ancho; x++) {
      const i = (y * ancho + x) * 4
      const r = px[i] / 255
      const g = px[i + 1] / 255
      const b = px[i + 2] / 255
      const mx = Math.max(r, g, b)
      const mn = Math.min(r, g, b)
      const dl = mx - mn
      let hue = 0
      if (dl > 0) {
        if (mx === r) hue = 60 * (((g - b) / dl) % 6)
        else if (mx === g) hue = 60 * ((b - r) / dl + 2)
        else hue = 60 * ((r - g) / dl + 4)
      }
      if (hue < 0) hue += 360
      const s = mx === 0 ? 0 : dl / mx
      const bh = Math.min(BINS_H - 1, Math.floor((hue / 360) * BINS_H))
      const bs = Math.min(BINS_S - 1, Math.floor(s * BINS_S))
      const bv = Math.min(BINS_V - 1, Math.floor(mx * BINS_V))
      h[(bh * BINS_S + bs) * BINS_V + bv]++
    }
  }
  return h
}

/** Distancia de Bhattacharyya con la fórmula de OpenCV (HISTCMP_BHATTACHARYYA): 0 = iguales, 1 = disjuntos. */
export function bhattacharyya(a: Float32Array, b: Float32Array): number {
  let sa = 0
  let sb = 0
  let s = 0
  for (let i = 0; i < a.length; i++) {
    sa += a[i]
    sb += b[i]
    s += Math.sqrt(a[i] * b[i])
  }
  if (sa <= 0 || sb <= 0) return sa === sb ? 0 : 1
  return Math.sqrt(Math.max(0, 1 - s / Math.sqrt(sa * sb)))
}

/** Picos locales por encima del umbral, separados al menos `ventana` muestras (peaks() de analyze.py). */
export function picos(d: number[], umbral: number, ventana: number): number[] {
  const out: number[] = []
  for (let i = 1; i < d.length; i++) {
    if (d[i] <= umbral) continue
    let max = -Infinity
    for (let k = Math.max(0, i - ventana); k <= Math.min(d.length - 1, i + ventana); k++) max = Math.max(max, d[k])
    if (d[i] === max && (!out.length || i - out[out.length - 1] > ventana)) out.push(i)
  }
  return out
}

export type Fotograma = { t: number; px: Uint8ClampedArray }

/**
 * Analiza una secuencia de fotogramas RGBA pequeños (p. ej. 54x96 a 8 fps) y devuelve la medición
 * visual bruta. Cortes: mitad superior, inferior y fotograma completo por separado (así se detectan
 * también los cambios de B-roll en un split screen), con los umbrales de Visual Style Builder.
 */
export function analizarFotogramas(frames: Fotograma[], ancho: number, alto: number, fps: number): MedicionVisual {
  const n = frames.length
  const mitad = Math.floor(alto / 2)
  const dTop: number[] = [0]
  const dBot: number[] = [0]
  const dFull: number[] = [0]
  const luma: number[] = []
  const dif: number[] = [0]
  let prev: { top: Float32Array; bot: Float32Array; full: Float32Array; g: Float32Array } | null = null
  for (const f of frames) {
    const top = histogramaHsv(f.px, ancho, 0, mitad)
    const bot = histogramaHsv(f.px, ancho, mitad, alto)
    const full = new Float32Array(BINS_HSV)
    for (let i = 0; i < BINS_HSV; i++) full[i] = top[i] + bot[i]
    const g = new Float32Array(ancho * alto)
    let suma = 0
    for (let i = 0; i < g.length; i++) {
      const v = 0.299 * f.px[i * 4] + 0.587 * f.px[i * 4 + 1] + 0.114 * f.px[i * 4 + 2]
      g[i] = v
      suma += v
    }
    luma.push(suma / g.length)
    if (prev) {
      dTop.push(bhattacharyya(prev.top, top))
      dBot.push(bhattacharyya(prev.bot, bot))
      dFull.push(bhattacharyya(prev.full, full))
      let dd = 0
      for (let i = 0; i < g.length; i++) dd += Math.abs(g[i] - prev.g[i])
      dif.push(dd / g.length)
    }
    prev = { top, bot, full, g }
  }
  // 4 fotogramas a 30 fps ≈ 0,13 s: misma separación mínima en segundos, a la fps que se muestree.
  const ventana = Math.max(1, Math.round(0.13 * fps))
  const todos = [
    ...new Set([...picos(dTop, 0.38, ventana), ...picos(dBot, 0.38, ventana), ...picos(dFull, 0.33, ventana)]),
  ]
  todos.sort((a, b) => a - b)
  const idx: number[] = []
  for (const c of todos) if (!idx.length || c - idx[idx.length - 1] > ventana) idx.push(c)

  const transiciones = idx.map((c) => {
    const pre = luma.slice(Math.max(0, c - ventana), c)
    const preMedia = pre.length ? pre.reduce((s, v) => s + v, 0) / pre.length : luma[c]
    const pico = Math.max(...luma.slice(c, Math.min(n, c + ventana + 1)))
    let tipo: TipoTransicion = 'corte seco'
    if (pico > preMedia + 45 && pico > 170) tipo = 'flash blanco'
    else {
      // Fundido: el cambio se reparte en varias muestras seguidas en vez de concentrarse en una.
      const alrededor = dif.slice(Math.max(1, c - ventana), Math.min(n, c + ventana + 1))
      const grandes = alrededor.filter((x) => x > 9).length
      if (alrededor.length >= 3 && grandes / alrededor.length >= 0.6) tipo = 'fundido / desenfoque'
    }
    return { t: Math.round(frames[c].t * 100) / 100, tipo }
  })

  // Color: una muestra cada ~0,75 s basta y mantiene el cálculo ligero.
  const paso = Math.max(1, Math.round(0.75 * fps))
  const muestras = frames.filter((_, i) => i % paso === 0).map((f) => f.px)
  const duracion = n ? frames[n - 1].t + 1 / fps : 0
  return {
    version: 1,
    fps,
    duracion: Math.round(duracion * 100) / 100,
    cortes: transiciones.map((x) => x.t),
    transiciones,
    grado: medirGrado(muestras),
  }
}

// ── Piezas visuales ──────────────────────────────────────────────────────────

/** Velocidad de montaje por plano mediano (umbrales de Visual Style Builder). */
export function velocidadMontaje(planoMediano: number): string {
  return planoMediano < 1.2 ? 'muy rápido' : planoMediano < 2.2 ? 'rápido' : planoMediano < 4 ? 'constante' : 'lento'
}

export function resumirMontaje(v: MedicionVisual, palabras: Palabra[] = []) {
  const limites = [0, ...v.cortes, v.duracion]
  const planos = limites
    .slice(1)
    .map((t, i) => Math.max(0, t - limites[i]))
    .filter((x) => x > 0.04)
  const planoMediano = mediana(planos)
  const marcas = palabras.flatMap((p) => [p.t0, p.t1])
  // Tolerancia 0,12 s como el original; a fps bajas el corte se conoce con ±1/fps de error, así que
  // se amplía para no castigar la resolución del muestreo.
  const tol = Math.max(0.12, 0.6 / v.fps)
  const sobrePalabra = marcas.length ? v.cortes.filter((c) => marcas.some((m) => Math.abs(m - c) <= tol)).length : null
  return {
    planos,
    planoMediano,
    cortesMinuto: v.duracion > 0 ? (v.cortes.length / v.duracion) * 60 : 0,
    cortesHook: v.cortes.filter((c) => c < 3).length,
    sobrePalabra: sobrePalabra == null ? null : sobrePalabra / Math.max(1, v.cortes.length),
    por5s: Array.from({ length: Math.max(1, Math.ceil(v.duracion / 5)) }, (_, k) =>
      v.cortes.reduce((n, c) => n + (c >= k * 5 && c < (k + 1) * 5 ? 1 : 0), 0)
    ),
  }
}

export function piezasVisuales(v: MedicionVisual | null | undefined, palabras: Palabra[] = []): PiezaEstilo[] {
  if (!v || v.duracion <= 0) return []
  const r = resumirMontaje(v, palabras)
  const out: PiezaEstilo[] = []
  if (!v.cortes.length) {
    out.push({
      clave: 'montaje',
      titulo: TITULO_PIEZA.montaje,
      titular: 'Plano secuencia: ningún corte en todo el vídeo',
      specs: [
        ['Cortes', '0'],
        ['Duración', seg(v.duracion)],
      ],
      reglas: ['Una sola toma continua: la retención depende 100% del guion y de la energía a cámara.'],
      origen: 'medido',
      fuente: 'píxeles',
    })
  } else {
    out.push({
      clave: 'montaje',
      titulo: TITULO_PIEZA.montaje,
      titular: `${mayus(velocidadMontaje(r.planoMediano))}: un plano nuevo cada ${seg(r.planoMediano)}`,
      specs: [
        ['Cortes por minuto', d0(r.cortesMinuto)],
        ['Plano mediano', seg(r.planoMediano)],
        ['Más corto / más largo', `${seg(Math.min(...r.planos))} / ${seg(Math.max(...r.planos))}`],
        ['Cortes en los 3 primeros s', String(r.cortesHook)],
        ['Cortes sobre una palabra', r.sobrePalabra == null ? 'sin audio medido' : pct(r.sobrePalabra)],
      ],
      reglas: [
        `Cambia de plano cada ${seg(r.planoMediano)} de media (${d0(r.cortesMinuto)} cortes por minuto).`,
        r.cortesHook
          ? `Mete ${r.cortesHook} corte${r.cortesHook === 1 ? '' : 's'} en los 3 primeros segundos.`
          : 'Aguanta el primer plano los 3 primeros segundos: el hook va a cámara, sin cortes.',
        ...(r.sobrePalabra != null ? [`Corta sobre una palabra el ${pct(r.sobrePalabra)} de las veces.`] : []),
      ],
      origen: 'medido',
      fuente: 'píxeles',
    })
    const cuenta = new Map<TipoTransicion, number>()
    for (const t of v.transiciones) cuenta.set(t.tipo, (cuenta.get(t.tipo) || 0) + 1)
    const ranking = [...cuenta.entries()].sort((a, b) => b[1] - a[1])
    // Una fila guardada con cortes pero sin transiciones (mal formada) no debe tumbar la pantalla.
    if (ranking.length)
      out.push({
        clave: 'transiciones',
        titulo: TITULO_PIEZA.transiciones,
        titular: `${mayus(ranking[0][0])} en el ${pct(ranking[0][1] / v.transiciones.length)} de los cambios`,
        specs: ranking.map(([k, n]) => [mayus(k), pct(n / v.transiciones.length)] as [string, string]),
        reglas: [
          `Transiciones: ${ranking.map(([k, n]) => `${k} ${pct(n / v.transiciones.length)}`).join(', ')}.`,
          ...(cuenta.get('flash blanco') ? ['Usa el flash blanco solo para marcar los cambios de bloque.'] : []),
        ],
        origen: 'medido',
        fuente: 'píxeles',
      })
  }
  const color = piezaColor(v.grado)
  if (color) out.push(color)
  return out
}

// ── Pieza de IA: estructura ──────────────────────────────────────────────────

export function piezaEstructura(a: AnalisisConMedicion | null | undefined): PiezaEstilo | null {
  if (!a) return null
  const beats = (a.beats || []).filter((b) => b && Number.isFinite(b.desde) && Number.isFinite(b.hasta))
  if (!beats.length && !a.estructura) return null
  const specs: [string, string][] = beats.map((b) => [`${seg(b.desde)}–${seg(b.hasta)} · ${b.tipo}`, b.resumen])
  if (a.angulo) specs.push(['Ángulo', a.angulo])
  if (a.nivel_conciencia) specs.push(['Nivel de conciencia', a.nivel_conciencia])
  if (a.impulso) specs.push(['Impulso (LF8)', a.impulso])
  return {
    clave: 'estructura',
    titulo: TITULO_PIEZA.estructura,
    titular: beats.length ? beats.map((b) => b.tipo).join(' → ') : a.estructura || '',
    specs,
    reglas: a.reglas?.length ? a.reglas : a.estructura ? [a.estructura] : [],
    origen: 'estimado',
    fuente: 'IA',
  }
}

/** Todas las piezas disponibles de un análisis, en orden fijo. */
export function piezasDelReel(a: AnalisisConMedicion | null | undefined): PiezaEstilo[] {
  if (!a) return []
  const palabras = a.medicion?.palabras || []
  const todas = [...piezasDeAudio(a.medicion), piezaEstructura(a), ...piezasVisuales(a.estilo_visual, palabras)].filter(
    (p): p is PiezaEstilo => !!p
  )
  return ORDEN_PIEZAS.flatMap((k) => todas.filter((p) => p.clave === k))
}

/** Validación de lo que el navegador envía para guardar (nunca se confía en el cuerpo de la petición). */
export function validarMedicionVisual(raw: unknown): MedicionVisual | null {
  const o = raw as Partial<MedicionVisual> | null
  if (!o || o.version !== 1) return null
  const fps = Number(o.fps)
  const duracion = Number(o.duracion)
  if (!Number.isFinite(fps) || fps <= 0 || fps > 60) return null
  if (!Number.isFinite(duracion) || duracion <= 0 || duracion > 600) return null
  if (!Array.isArray(o.transiciones) || o.transiciones.length > 1000) return null
  const tipos: TipoTransicion[] = ['corte seco', 'flash blanco', 'fundido / desenfoque']
  const transiciones = o.transiciones
    .map((t) => ({ t: Number(t?.t), tipo: t?.tipo as TipoTransicion }))
    .filter((t) => Number.isFinite(t.t) && t.t >= 0 && t.t <= duracion && tipos.includes(t.tipo))
    // resumirMontaje calcula los planos como diferencias consecutivas: los cortes deben ir en orden.
    .sort((a, b) => a.t - b.t)
  let grado: Grado | null = null
  if (o.grado) {
    const g = o.grado
    const nums = [g.negro, g.blanco, g.medio, g.contraste, g.saturacion, g.calidez].map(Number)
    const hexOk = [g.sombras, g.medios, g.luces].every((h) => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h))
    const par = (p: unknown): [number, number] | null =>
      Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(Number(x)))
        ? [Number(p[0]), Number(p[1])]
        : null
    const ts = par(g.tinteSombras)
    const tl = par(g.tinteLuces)
    if (nums.every(Number.isFinite) && hexOk && ts && tl) {
      grado = {
        negro: nums[0],
        blanco: nums[1],
        medio: nums[2],
        contraste: nums[3],
        saturacion: nums[4],
        calidez: nums[5],
        sombras: g.sombras,
        medios: g.medios,
        luces: g.luces,
        tinteSombras: ts,
        tinteLuces: tl,
      }
    }
  }
  return { version: 1, fps, duracion, cortes: transiciones.map((t) => t.t), transiciones, grado }
}

// ── Mi estilo: piezas guardadas de varios reels → una guía ───────────────────

export type PiezaGuardada = { pieza: PiezaEstilo; fuente: string; guardadaEn: string }
export type MiEstilo = Partial<Record<ClavePieza, PiezaGuardada>>

export function guiaMarkdown(nombre: string, estilo: MiEstilo): string {
  const claves = ORDEN_PIEZAS.filter((k) => estilo[k])
  const fuentes = [...new Set(claves.map((k) => estilo[k]!.fuente))]
  let md = `# ${nombre}\n\nGuía de estilo para vídeo vertical (9:16) construida a partir de ${fuentes.length} reel${fuentes.length === 1 ? '' : 's'} de referencia: ${fuentes.join(', ')}.\n`
  md +=
    'Cada valor marcado como MEDIDO sale del audio o de los píxeles del original; lo ESTIMADO lo infirió la IA. Úsala para grabar y editar contenido NUEVO con este estilo, no para copiar el contenido de la referencia.\n\n'
  claves.forEach((k, i) => {
    const { pieza, fuente } = estilo[k]!
    md += `## ${String(i + 1).padStart(2, '0')} ${pieza.titulo} — ${pieza.origen.toUpperCase()} (${pieza.fuente})\nDe: ${fuente}\n\n**${pieza.titular}**\n\n`
    md += pieza.specs.map(([a, b]) => `- ${a}: ${b}`).join('\n')
    md += `\n\nReglas:\n${pieza.reglas.map((r) => `- ${r}`).join('\n')}\n\n`
  })
  return md.trimEnd() + '\n'
}

/** Solo las reglas que sirven para ESCRIBIR (hook, habla, estructura): lo que se pasa al generador de guiones. */
export function reglasParaGuion(estilo: MiEstilo): string {
  return (['hook', 'habla', 'estructura'] as ClavePieza[])
    .filter((k) => estilo[k])
    .flatMap((k) => estilo[k]!.pieza.reglas.map((r) => `- [${TITULO_PIEZA[k]}] ${r}`))
    .join('\n')
}

const MARCA_INICIO = '<!-- mi-estilo:inicio -->'
const MARCA_FIN = '<!-- mi-estilo:fin -->'

/**
 * Inserta (o sustituye) el bloque de reglas de Mi estilo dentro del prompt de estilo de guiones,
 * entre marcas: enviarlo dos veces no duplica nada y lo que el usuario escribió a mano se respeta.
 */
export function fusionarEnEstilo(promptActual: string, reglas: string): string {
  const actual = promptActual || ''
  const i = actual.indexOf(MARCA_INICIO)
  const j = actual.indexOf(MARCA_FIN)
  const base = i >= 0 && j > i ? (actual.slice(0, i) + actual.slice(j + MARCA_FIN.length)).trim() : actual.trim()
  if (!reglas.trim()) return base
  const bloque = `${MARCA_INICIO}\nReglas de Mi estilo (medidas en reels de referencia):\n${reglas.trim()}\n${MARCA_FIN}`
  return base ? `${base}\n\n${bloque}` : bloque
}

/**
 * Lo mínimo de un análisis para pintar una TARJETA sin abrirlo: nota del hook (del hook hablado si
 * hay audio medido; si no, del hook que escribió la IA) y velocidad de montaje si se midió.
 */
export function resumenEstilo(a: AnalisisConMedicion | null | undefined): {
  analizado: boolean
  notaHook: number | null
  bandaHook: string | null
  formulaHook: string | null
  hookMedido: boolean
  montaje: string | null
  planoMediano: number | null
} {
  if (!a)
    return {
      analizado: false,
      notaHook: null,
      bandaHook: null,
      formulaHook: null,
      hookMedido: false,
      montaje: null,
      planoMediano: null,
    }
  const hablado = a.medicion?.palabras?.length ? hookHablado(a.medicion.palabras) : ''
  const nota = puntuarHook(hablado || a.hook || '')
  const v = a.estilo_visual
  const plano = v && v.duracion > 0 && v.cortes.length ? resumirMontaje(v).planoMediano : null
  return {
    analizado: true,
    notaHook: nota?.veredicto ?? null,
    bandaHook: nota?.banda ?? null,
    formulaHook: nota?.formula ?? null,
    hookMedido: !!hablado,
    montaje: v ? (v.cortes.length ? velocidadMontaje(plano!) : 'plano secuencia') : null,
    planoMediano: plano,
  }
}
