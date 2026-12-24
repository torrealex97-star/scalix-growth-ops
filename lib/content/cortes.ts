// Cortes propuestos para un vídeo hablado, a partir del segundo en que se dice cada palabra. Función pura y sin IA: un
// silencio, una muletilla o una frase repetida se miden, no se opinan. El original no se toca: esto es una lista.
import type { Palabra } from '@/lib/social/reel-style'

export type MotivoCorte = 'silencio' | 'muletilla' | 'repetida' | 'pausa_final'
export type Corte = { desde: number; hasta: number; motivo: MotivoCorte; texto: string | null; aplicar: boolean }

/** A partir de aquí un silencio se nota. Se deja aire a cada lado para no comerse la palabra. */
const SILENCIO_MIN = 0.8
const AIRE = 0.15
const MULETILLAS = new Set(['eh', 'ehh', 'eeh', 'em', 'emm', 'mmm', 'mm', 'este', 'bueno', 'pues', 'digamos'])
/** Dudas puras: se proponen siempre. El resto son palabras normales y solo cuentan aisladas entre pausas. */
const DUDAS = new Set(['eh', 'ehh', 'eeh', 'em', 'emm', 'mmm', 'mm'])

const limpia = (w: string) =>
  w
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]/g, '')

export function proponerCortes(palabras: Palabra[], duracion: number): Corte[] {
  const ps = palabras.filter((p) => p.t1 >= p.t0 && limpia(p.w))
  if (!ps.length) return []
  const cortes: Corte[] = []
  const usado = new Array<boolean>(ps.length).fill(false)

  // Frases repetidas: de 3 a 12 palabras iguales dichas seguidas. Se quita la primera toma y queda la última.
  for (let i = 0; i < ps.length; i++) {
    for (let n = Math.min(12, Math.floor((ps.length - i) / 2)); n >= 3; n--) {
      let iguales = true
      for (let k = 0; k < n && iguales; k++) iguales = limpia(ps[i + k].w) === limpia(ps[i + n + k].w)
      if (!iguales) continue
      cortes.push({
        desde: ps[i].t0,
        hasta: ps[i + n].t0,
        motivo: 'repetida',
        texto: ps
          .slice(i, i + n)
          .map((p) => p.w.trim())
          .join(' '),
        aplicar: true,
      })
      usado.fill(true, i, i + n)
      i += n - 1
      break
    }
  }

  for (let i = 0; i < ps.length; i++) {
    if (usado[i]) continue
    const antes = i ? ps[i].t0 - ps[i - 1].t1 : ps[i].t0
    const despues = (i < ps.length - 1 ? ps[i + 1].t0 : duracion) - ps[i].t1
    const w = limpia(ps[i].w)
    // «O sea» son dos palabras: solo cuenta si va suelto, como el resto de las que también se usan de verdad.
    const sea = w === 'o' && i < ps.length - 1 && limpia(ps[i + 1].w) === 'sea' ? ps[i + 1] : null
    if (sea && antes >= 0.25 && (i + 2 < ps.length ? ps[i + 2].t0 : duracion) - sea.t1 >= 0.25) {
      cortes.push({ desde: ps[i].t0, hasta: sea.t1, motivo: 'muletilla', texto: 'o sea', aplicar: true })
      continue
    }
    if (DUDAS.has(w) || (MULETILLAS.has(w) && antes >= 0.25 && despues >= 0.25)) {
      cortes.push({ desde: ps[i].t0, hasta: ps[i].t1, motivo: 'muletilla', texto: ps[i].w.trim(), aplicar: true })
    }
    const inicial = i === 0 && ps[0].t0 >= SILENCIO_MIN
    if (inicial) cortes.push({ desde: 0, hasta: ps[0].t0 - AIRE, motivo: 'silencio', texto: null, aplicar: true })
    if (despues >= SILENCIO_MIN) {
      const final = i === ps.length - 1
      // Antes de la última frase una pausa puede ser intencionada: se enseña sin marcar.
      const cierre = !final && ps.slice(i + 1).length <= 12 && duracion > 15
      cortes.push({
        desde: ps[i].t1 + AIRE,
        hasta: final ? duracion : ps[i + 1].t0 - AIRE,
        motivo: cierre ? 'pausa_final' : 'silencio',
        texto: null,
        aplicar: !cierre,
      })
    }
  }
  return cortes.sort((a, b) => a.desde - b.desde)
}

/** Tramos que se quitan, unidos si se tocan, dentro del vídeo. */
function quitados(cortes: Corte[], duracion: number): [number, number][] {
  const r: [number, number][] = []
  for (const c of cortes.filter((x) => x.aplicar).sort((a, b) => a.desde - b.desde)) {
    const a = Math.max(0, c.desde)
    const b = Math.min(duracion, c.hasta)
    if (b <= a) continue
    const ult = r[r.length - 1]
    if (ult && a <= ult[1]) ult[1] = Math.max(ult[1], b)
    else r.push([a, b])
  }
  return r
}

export function tramosQueQuedan(cortes: Corte[], duracion: number): [number, number][] {
  const r: [number, number][] = []
  let t = 0
  for (const [a, b] of quitados(cortes, duracion)) {
    if (a > t) r.push([t, a])
    t = b
  }
  if (duracion > t) r.push([t, duracion])
  return r
}

export const duracionFinal = (cortes: Corte[], duracion: number) =>
  tramosQueQuedan(cortes, duracion).reduce((s, [a, b]) => s + b - a, 0)

const dos = (n: number, k = 2) => String(n).padStart(k, '0')
function tiempoSrt(s: number): string {
  const ms = Math.round(s * 1000)
  return `${dos(Math.floor(ms / 3_600_000))}:${dos(Math.floor(ms / 60_000) % 60)}:${dos(Math.floor(ms / 1000) % 60)},${dos(ms % 1000, 3)}`
}

/** Subtítulos del vídeo YA cortado: los tiempos se recalculan y lo quitado no aparece. */
export function subtitulosSrt(palabras: Palabra[], cortes: Corte[], duracion: number): string {
  const quedan = tramosQueQuedan(cortes, duracion)
  const mover = (t: number) => {
    let acc = 0
    for (const [a, b] of quedan) {
      if (t < a) return acc
      if (t <= b) return acc + t - a
      acc += b - a
    }
    return acc
  }
  const vivas = palabras
    .filter((p) => p.w.trim() && quedan.some(([a, b]) => (p.t0 + p.t1) / 2 >= a && (p.t0 + p.t1) / 2 < b))
    .map((p) => ({ w: p.w.trim(), t0: mover(p.t0), t1: mover(p.t1) }))
  const bloques: { t0: number; t1: number; texto: string }[] = []
  let b: (typeof bloques)[number] | null = null
  for (const p of vivas) {
    if (b && b.texto.length + p.w.length < 38 && p.t0 - b.t1 < 0.6 && !/[.!?…]$/.test(b.texto)) {
      b.texto += ` ${p.w}`
      b.t1 = p.t1
    } else bloques.push((b = { t0: p.t0, t1: p.t1, texto: p.w }))
  }
  return bloques
    .map((x, i) => `${i + 1}\n${tiempoSrt(x.t0)} --> ${tiempoSrt(Math.max(x.t1, x.t0 + 0.3))}\n${x.texto}\n`)
    .join('\n')
}

/** Lista de montaje (EDL CMX3600), la que abren Premiere, DaVinci Resolve y Avid. */
export function listaDeMontaje(cortes: Corte[], duracion: number, titulo: string, fps = 30): string {
  const tc = (s: number) => {
    const f = Math.round(s * fps)
    return `${dos(Math.floor(f / fps / 3600))}:${dos(Math.floor(f / fps / 60) % 60)}:${dos(Math.floor(f / fps) % 60)}:${dos(f % fps)}`
  }
  const lineas = [`TITLE: ${titulo.replace(/[\r\n]+/g, ' ').slice(0, 70)}`, 'FCM: NON-DROP FRAME', '']
  let t = 0
  tramosQueQuedan(cortes, duracion).forEach(([a, b], i) => {
    lineas.push(`${dos(i + 1, 3)}  AX       B     C        ${tc(a)} ${tc(b)} ${tc(t)} ${tc(t + b - a)}`)
    t += b - a
  })
  return lineas.join('\n') + '\n'
}

/** Lo que se guarda con la pieza: las palabras medidas y los cortes con lo que la persona marcó. */
export type CortesGuardados = { version: 1; duracion: number; palabras: Palabra[]; cortes: Corte[] }

/** Viene de una columna libre: lo que no cuadra se descarta entero, nunca se pinta a medias. */
export function leerCortes(raw: unknown): CortesGuardados | null {
  const g = raw as Partial<CortesGuardados> | null
  if (!g || g.version !== 1 || !(Number(g.duracion) > 0) || !Array.isArray(g.palabras) || !Array.isArray(g.cortes))
    return null
  const ok = g.cortes.every(
    (c) => c && Number.isFinite(c.desde) && Number.isFinite(c.hasta) && c.motivo in TEXTO_MOTIVO
  )
  return ok ? (g as CortesGuardados) : null
}

export const TEXTO_MOTIVO: Record<MotivoCorte, string> = {
  silencio: 'Silencio',
  muletilla: 'Muletilla',
  repetida: 'Frase repetida',
  pausa_final: 'Pausa antes del cierre',
}

/** 72 → «1:12». */
export const minutoSegundo = (s: number) => `${Math.floor(Math.round(s) / 60)}:${dos(Math.round(s) % 60)}`

/** Une las palabras de varios trozos de audio, cada uno medido desde su propio cero. */
export function unirTrozos(trozos: { desde: number; palabras: Palabra[] }[]): Palabra[] {
  const r2 = (n: number) => Math.round(n * 100) / 100
  return trozos.flatMap((t) => t.palabras.map((p) => ({ w: p.w, t0: r2(p.t0 + t.desde), t1: r2(p.t1 + t.desde) })))
}
