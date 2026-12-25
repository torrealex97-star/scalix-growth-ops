// Aprobar y publicar una pieza: reglas compartidas por la pantalla y el servidor. Funciones puras, sin red.

export type Red = 'instagram' | 'youtube'
export type EstadoPublicacion = 'programada' | 'enviando' | 'publicada' | 'fallida' | 'dudosa' | 'cancelada'

export const NOMBRE_RED: Record<Red, string> = { instagram: 'Instagram', youtube: 'YouTube' }

/** Quién aprueba. El editor sube el vídeo, pero no aprueba su propio trabajo. */
export const ROLES_APRUEBAN = ['admin', 'director', 'manager', 'marketing']
export const ROLES_VEN_PUBLICACIONES = [...ROLES_APRUEBAN, 'editor']

/** Un vídeo largo no es un reel: solo sale en YouTube. Carruseles, emails y demás se publican a mano. */
export function redesDe(tipo: string): Red[] {
  if (tipo === 'reel' || tipo === 'short') return ['instagram', 'youtube']
  return tipo === 'video_largo' ? ['youtube'] : []
}

export const TOPE_TEXTO: Record<Red, number> = { instagram: 2200, youtube: 4900 }
export const TOPE_TITULO = 100
const DIAS_MAX = 60

/** El texto de la publicación escrito en el guion (lo que va tras «CAPTION:»). Nunca se inventa. */
export function textoDeGuion(guion: string | null | undefined): string {
  return (guion || '').split(/^\s*CAPTION\s*:/im)[1]?.trim() ?? ''
}

export type Aprobacion = { redes: Red[]; texto: string; titulo: string | null; cuando: Date }

/** Comprueba lo que se va a aprobar. Devuelve el motivo, en palabras de la pantalla, si algo no vale. */
export function leerAprobacion(
  cuerpo: { redes?: unknown; texto?: unknown; titulo?: unknown; cuando?: unknown },
  tipo: string,
  ahora: Date
): Aprobacion | { error: string } {
  const posibles = redesDe(tipo)
  const pedidas = Array.isArray(cuerpo.redes) ? [...new Set(cuerpo.redes)] : []
  const redes = posibles.filter((r) => pedidas.includes(r))
  if (!redes.length || redes.length !== pedidas.length) return { error: 'Elige en qué redes se publica.' }

  const texto = typeof cuerpo.texto === 'string' ? cuerpo.texto.trim() : ''
  for (const red of redes)
    if (texto.length > TOPE_TEXTO[red])
      return { error: `El texto tiene ${texto.length} caracteres y ${NOMBRE_RED[red]} admite ${TOPE_TEXTO[red]}.` }
  if (redes.includes('instagram') && (texto.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 30)
    return { error: 'Instagram admite 30 hashtags como mucho.' }

  const titulo = typeof cuerpo.titulo === 'string' ? cuerpo.titulo.trim() : ''
  if (redes.includes('youtube')) {
    if (!titulo) return { error: 'YouTube necesita un título.' }
    if (titulo.length > TOPE_TITULO) return { error: `El título de YouTube admite ${TOPE_TITULO} caracteres.` }
    if (/[<>]/.test(titulo + texto)) return { error: 'YouTube no admite los signos < y > en el título ni en el texto.' }
  }

  let cuando = ahora
  if (cuerpo.cuando != null) {
    cuando = new Date(String(cuerpo.cuando))
    if (Number.isNaN(cuando.getTime())) return { error: 'La fecha no es válida.' }
    if (cuando.getTime() < ahora.getTime() - 60_000) return { error: 'Esa hora ya ha pasado. Elige otra.' }
    if (cuando.getTime() > ahora.getTime() + DIAS_MAX * 86_400_000)
      return { error: `Se puede programar hasta ${DIAS_MAX} días antes.` }
  }
  return { redes, texto, titulo: titulo || null, cuando }
}

export type PublicacionVista = {
  id: string
  red: Red
  estado: EstadoPublicacion
  programada_at: string
  publicada_at: string | null
  enlace: string | null
  aviso: string | null
  aprobada_por: string | null
}

/** La última de cada red, que es la que cuenta. Las filas llegan de más nueva a más vieja. */
export function ultimaPorRed<T extends { red: string }>(filas: T[]): T[] {
  const vistas = new Set<string>()
  return filas.filter((f) => !vistas.has(f.red) && vistas.add(f.red))
}

/** ¿Se puede volver a aprobar esta red? Nunca mientras haya una en marcha, publicada o sin aclarar. */
export function redLibre(ultima: { estado: string } | undefined): boolean {
  return !ultima || ultima.estado === 'fallida' || ultima.estado === 'cancelada'
}
