// Reglas del recorrido de contenido: referencia → pieza → publicación. Funciones puras, sin red.
import { median, MIN_POSTS_MEDIANA, outlierScore, parseSocialVideoUrl } from '@/lib/social/intelligence'

/** Misma clave para el mismo vídeo aunque cambie la forma del enlace (/p/, /reel/, parámetros…). */
export function claveReferencia(url: string | null | undefined): string | null {
  if (!url?.trim()) return null
  const video = parseSocialVideoUrl(url)
  // El identificador distingue mayúsculas: en Instagram «ABC» y «abc» son vídeos distintos.
  if (video) return `${video.platform}:${video.externalId}`
  // En YouTube el vídeo va en «?v=»: sin mirarlo, todos los vídeos largos serían el mismo. Un clip lleva además su segundo.
  const largo = url.match(/^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(.*)$/i)
  const q = largo && new URLSearchParams(largo[1].split('#')[0])
  if (q && q.get('v')) return `youtube:${q.get('v')}${q.get('t') ? `@${parseInt(q.get('t')!, 10)}` : ''}`
  return url.trim().split(/[?#]/)[0].replace(/\/$/, '').toLowerCase() || null
}

export type Falta = { texto: string; tono: 'pendiente' | 'siguiente' | 'lista' | 'curso' }

const DE_VIDEO = new Set(['reel', 'short', 'video_largo'])

/** Qué le falta a la pieza para avanzar. Solo afirma lo que la app sabe: no dice si el material está subido. */
export function queFalta(p: {
  status: string
  content_type: string
  tiene_guion: boolean
  assigned_to: string | null
  our_reel_url: string | null
}): Falta | null {
  if (['idea', 'guionizado', 'grabado'].includes(p.status) && !p.tiene_guion)
    return { texto: 'Falta guion', tono: 'pendiente' }
  if (p.status === 'idea') return { texto: 'Falta cerrar el guion', tono: 'pendiente' }
  if (p.status === 'guionizado')
    return { texto: DE_VIDEO.has(p.content_type) ? 'Falta grabar' : 'Falta producir', tono: 'siguiente' }
  if (['grabado', 'editando'].includes(p.status) && !p.assigned_to) return { texto: 'Falta editor', tono: 'pendiente' }
  if (p.status === 'grabado') return { texto: 'Lista para editar', tono: 'lista' }
  if (p.status === 'editando') return { texto: 'En edición', tono: 'curso' }
  if (p.status === 'editado') return { texto: 'Falta publicar', tono: 'siguiente' }
  if (p.status === 'publicado' && !p.our_reel_url) return { texto: 'Falta el enlace', tono: 'pendiente' }
  return null
}

export type ParteReferencia = { titulo: string; tiempo: string | null; texto: string }

const PIDE_ACCION =
  /\b(comenta|escr[ií]be(me|nos)?|s[ií]gue(me|nos)|gu[aá]rda(lo|te)|comp[aá]rte(lo)?|enlace|link|bio)\b/i

/**
 * La referencia por partes. Con análisis se usan sus tramos con tiempo; sin él, solo se separa el texto real
 * (primera frase, resto y, si pide algo, la última). Sin transcripción no hay partes: nunca se inventan.
 */
export function partesDeReferencia(
  transcript: string | null | undefined,
  beats?: { desde: number; hasta: number; tipo: string; resumen: string }[] | null
): ParteReferencia[] {
  if (beats?.length)
    return beats.map((b) => ({
      titulo: b.tipo,
      tiempo: `${Math.round(b.desde)}–${Math.round(b.hasta)} s`,
      texto: b.resumen,
    }))
  const frases = (transcript || '')
    .replace(/\s+/g, ' ')
    .trim()
    .match(/[^.!?…]+(?:[.!?…]+|$)/g)
  if (!frases?.length) return []
  const limpias = frases.map((f) => f.trim()).filter(Boolean)
  const partes: ParteReferencia[] = [{ titulo: 'Gancho', tiempo: null, texto: limpias[0] }]
  const ultima = limpias.length > 1 ? limpias[limpias.length - 1] : ''
  const cierre = PIDE_ACCION.test(ultima)
  const resto = limpias.slice(1, cierre ? -1 : undefined).join(' ')
  if (resto) partes.push({ titulo: 'Desarrollo', tiempo: null, texto: resto })
  if (cierre) partes.push({ titulo: 'Llamada a la acción', tiempo: null, texto: ultima })
  return partes
}

/** Guion en el formato que ya usa el tablero (HOOK / texto / CAPTION). */
export function componerGuion(gancho: string, guion: string, caption?: string): string | null {
  if (!guion.trim()) return null
  return [gancho.trim() && `HOOK: ${gancho.trim()}`, guion.trim(), caption?.trim() && `CAPTION: ${caption.trim()}`]
    .filter(Boolean)
    .join('\n\n')
}

/** Título de una pieza a partir de su guion: la primera línea con texto, sin la marca HOOK. */
export function tituloDeGuion(guion: string | null | undefined, respaldo: string | null | undefined): string {
  for (const texto of [guion, respaldo]) {
    const linea = (texto || '')
      .split('\n')
      .map((l) => l.replace(/^\W*(hook|gancho)\W*:\W*/i, '').trim())
      .find(Boolean)
    if (linea) return linea.length > 120 ? `${linea.slice(0, 119)}…` : linea
  }
  return 'Pieza sin título'
}

export type ReelPropio = { permalink: string | null; views: number | null }

/**
 * Resultado del reel publicado, si es de la cuenta conectada. El múltiplo compara con la mediana de la cuenta y
 * solo existe con MIN_POSTS_MEDIANA reels medidos; 0 visualizaciones es «sin medir», no un cero real.
 */
export function rendimientoPropio(
  url: string | null | undefined,
  reels: ReelPropio[]
): { views: number; multiplo: number | null } | null {
  const clave = claveReferencia(url)
  if (!clave) return null
  const views = reels.find((r) => claveReferencia(r.permalink) === clave)?.views
  if (!views || views <= 0) return null
  const medidos = reels.map((r) => r.views || 0).filter((v) => v > 0)
  return { views, multiplo: medidos.length >= MIN_POSTS_MEDIANA ? outlierScore(views, median(medidos)) : null }
}
