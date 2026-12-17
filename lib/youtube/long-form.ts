// Revisión de vídeos de YouTube (long form) — lógica PURA, sin red: se testea sin credenciales.
//
// Reglas portadas de youtube-agent-skill (Jake Schincariol, MIT):
//  - yt-chapters/chapters.py: YouTube solo convierte una lista en capítulos si empieza en 0:00, tiene
//    al menos 3 entradas y cada una dura ≥10 s. Si falla una, no salen y YouTube no avisa.
//  - yt-seo: las dos primeras líneas de la descripción son las únicas que se leen y el snippet de
//    búsqueda; el enlace o recurso va arriba, antes del «…más».
//  - yt-viral/swipe.py: un vídeo se compara con la mediana de SU canal, y solo con ≥4 vídeos.
//  - yt-package/title.py: lintTitulo (lib/youtube/packaging.ts).

import { lintTitulo, type LintTitulo } from '@/lib/youtube/packaging'

/** YouTube admite Shorts de hasta 3 minutos: lo que pasa de ahí es long form. */
export const LIMITE_SHORT_SEG = 180
export const MIN_VIDEOS_MEDIANA = 4

export type VideoCanal = {
  id: string
  titulo: string
  descripcion: string
  publicado: string | null
  duracionSeg: number
  views: number | null
  likes: number | null
  comentarios: number | null
  miniatura: string | null
}

/** Duración ISO 8601 de la API (PT1H2M3S) → segundos. */
export function parseDuracionISO(iso: string | null | undefined): number {
  const m = (iso || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/)
  if (!m) return 0
  const [, d, h, mi, s] = m.map((x) => Number(x || 0))
  return d * 86400 + h * 3600 + mi * 60 + s
}

export function formatoDuracion(seg: number): string {
  const s = Math.max(0, Math.round(seg))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

export const esLongForm = (v: Pick<VideoCanal, 'duracionSeg'>) => v.duracionSeg > LIMITE_SHORT_SEG

function mediana(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 0
  const k = Math.floor(s.length / 2)
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2
}

/** Mediana de views del canal y múltiplo de cada vídeo; null si hay menos de 4 vídeos con views. */
export function multiplosCanal(videos: VideoCanal[]): { mediana: number | null; multiplo: Map<string, number> } {
  const conViews = videos.filter((v) => v.views != null)
  const multiplo = new Map<string, number>()
  if (conViews.length < MIN_VIDEOS_MEDIANA) return { mediana: null, multiplo }
  const med = mediana(conViews.map((v) => v.views!))
  if (med <= 0) return { mediana: med, multiplo }
  for (const v of conViews) multiplo.set(v.id, v.views! / med)
  return { mediana: med, multiplo }
}

// ── Capítulos ────────────────────────────────────────────────────────────────

export type Capitulo = { inicio: number; etiqueta: string; titulo: string }
export type RevisionCapitulos = {
  capitulos: Capitulo[]
  validos: boolean
  problemas: string[]
}

const TS = /^\s*(?:[-•▶►]\s*)?\(?((?:\d{1,2}:)?\d{1,2}:\d{2})\)?\s*[-–—:|]?\s*(.*)$/

function aSegundos(t: string): number {
  return t.split(':').reduce((acc, p) => acc * 60 + Number(p), 0)
}

/** Lee los capítulos de la descripción y los valida con las reglas de YouTube (chapters.py). */
export function revisarCapitulos(descripcion: string, duracionSeg: number): RevisionCapitulos {
  const capitulos: Capitulo[] = []
  for (const linea of (descripcion || '').split('\n')) {
    const m = linea.match(TS)
    if (m) capitulos.push({ inicio: aSegundos(m[1]), etiqueta: m[1], titulo: m[2].trim() })
  }
  const problemas: string[] = []
  if (!capitulos.length) return { capitulos, validos: false, problemas: ['Sin capítulos en la descripción.'] }
  if (capitulos[0].inicio !== 0) problemas.push(`El primero empieza en ${capitulos[0].etiqueta}: tiene que ser 0:00.`)
  if (capitulos.length < 3) problemas.push(`Hay ${capitulos.length}: YouTube pide al menos 3.`)
  for (let i = 0; i < capitulos.length; i++) {
    const fin = i + 1 < capitulos.length ? capitulos[i + 1].inicio : duracionSeg || Infinity
    if (i > 0 && capitulos[i].inicio <= capitulos[i - 1].inicio)
      problemas.push(`${capitulos[i].etiqueta} no va después de ${capitulos[i - 1].etiqueta}.`)
    else if (fin - capitulos[i].inicio < 10) problemas.push(`${capitulos[i].etiqueta} dura menos de 10 s.`)
    if (duracionSeg && capitulos[i].inicio >= duracionSeg)
      problemas.push(`${capitulos[i].etiqueta} está fuera del vídeo (${formatoDuracion(duracionSeg)}).`)
  }
  return { capitulos, validos: problemas.length === 0, problemas }
}

// ── Descripción ──────────────────────────────────────────────────────────────

export type RevisionDescripcion = { snippet: string; problemas: string[]; bien: string[] }

/** Las 2 primeras líneas (lo que se ve antes de «…más» y en el buscador), según yt-seo. */
export function revisarDescripcion(descripcion: string, titulo: string): RevisionDescripcion {
  const lineas = (descripcion || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const arriba = lineas.slice(0, 2)
  const snippet = arriba.join('\n')
  const problemas: string[] = []
  const bien: string[] = []
  if (!lineas.length) return { snippet, problemas: ['Descripción vacía: el buscador no tiene de qué tirar.'], bien }
  if (arriba.every((l) => /^https?:\/\//.test(l) || TS.test(l)))
    problemas.push('Las 2 primeras líneas son solo enlaces o marcas de tiempo: di qué gana quien lo ve.')
  else if (snippet.length < 70)
    problemas.push('Las 2 primeras líneas son muy cortas: di qué gana quien lo ve, con sus palabras.')
  else bien.push('Las 2 primeras líneas explican el vídeo')
  if (/^(suscr[ií]bete|s[ií]gueme|hola)/i.test(lineas[0]))
    problemas.push('Abre con saludo o petición de suscripción: eso no lo busca nadie.')
  const enlaceArriba = lineas.slice(0, 4).some((l) => /https?:\/\//.test(l))
  if (/https?:\/\//.test(descripcion) && !enlaceArriba)
    problemas.push('El enlace/recurso queda debajo del «…más»: súbelo a las primeras líneas.')
  else if (enlaceArriba) bien.push('El enlace está a la vista')
  const clave = (titulo.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) || []).filter(
    (w) => !/^(sobre|desde|hasta|porque)$/.test(w)
  )
  if (clave.length && !clave.some((w) => snippet.toLowerCase().includes(w)))
    problemas.push(
      'Ninguna palabra clave del título aparece en las 2 primeras líneas (la prueba de búsqueda de yt-seo).'
    )
  return { snippet, problemas, bien }
}

// ── Revisión completa ────────────────────────────────────────────────────────

export type Comprobacion = { clave: string; titulo: string; estado: 'bien' | 'mejorable' | 'mal'; detalle: string[] }
export type RevisionVideo = {
  nota: number
  titulo: LintTitulo
  descripcion: RevisionDescripcion
  capitulos: RevisionCapitulos
  comprobaciones: Comprobacion[]
}

export function revisarVideo(v: VideoCanal): RevisionVideo {
  const titulo = lintTitulo(v.titulo)
  const descripcion = revisarDescripcion(v.descripcion, v.titulo)
  const capitulos = revisarCapitulos(v.descripcion, v.duracionSeg)
  // Capítulos: en un vídeo de menos de 3 min no hacen falta; ahí no penalizan.
  const necesitaCapitulos = v.duracionSeg >= 180
  const comprobaciones: Comprobacion[] = [
    {
      clave: 'titulo',
      titulo: 'Título',
      estado: titulo.nota >= 85 ? 'bien' : titulo.nota >= 65 ? 'mejorable' : 'mal',
      // Por gravedad: el corte en móvil es el fallo más leve; si va primero, «Arregla esto primero» lo
      // enseña como motivo aunque el título tenga mayúsculas, palabras vagas o ninguna cifra.
      detalle: titulo.fallos.length
        ? [...titulo.fallos]
            .sort((a, b) => Number(a.tipo === 'móvil') - Number(b.tipo === 'móvil'))
            .map((f) => f.mensaje)
        : titulo.bien,
    },
    {
      clave: 'descripcion',
      titulo: 'Descripción (2 primeras líneas)',
      estado: descripcion.problemas.length === 0 ? 'bien' : descripcion.problemas.length === 1 ? 'mejorable' : 'mal',
      detalle: descripcion.problemas.length ? descripcion.problemas : descripcion.bien,
    },
    {
      clave: 'capitulos',
      titulo: 'Capítulos',
      estado: capitulos.validos
        ? 'bien'
        : !necesitaCapitulos
          ? 'bien'
          : capitulos.capitulos.length
            ? 'mal'
            : 'mejorable',
      detalle: capitulos.validos
        ? [`${capitulos.capitulos.length} capítulos válidos: YouTube los mostrará.`]
        : !necesitaCapitulos
          ? ['Vídeo corto: no necesita capítulos.']
          : capitulos.problemas,
    },
  ]
  const puntos = { bien: 100, mejorable: 60, mal: 20 }
  // El título pesa doble: es la mitad de la superficie de clic (la otra es la miniatura).
  const nota = Math.round(
    (puntos[comprobaciones[0].estado] * 2 + puntos[comprobaciones[1].estado] + puntos[comprobaciones[2].estado]) / 4
  )
  return { nota, titulo, descripcion, capitulos, comprobaciones }
}
