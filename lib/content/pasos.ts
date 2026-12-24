// La pieza en cinco pasos: referencia, guion, vídeo, publicar y resultado. Función pura; solo usa lo que la app sabe.
import { queFalta, type Falta } from './piezas'

export type ClavePaso = 'referencia' | 'guion' | 'video' | 'publicar' | 'resultado'
export type PasoPieza = {
  clave: ClavePaso
  titulo: string
  estado: 'hecho' | 'ahora' | 'pendiente'
  etiqueta: string | null
  tono: Falta['tono'] | null
}

type Pieza = Parameters<typeof queFalta>[0] & { reference_reel_url: string | null; tiene_transcripcion: boolean }

export const DE_VIDEO = new Set(['reel', 'short', 'video_largo'])

/** Paso en el que está el trabajo. La referencia nunca lo es: una pieza puede nacer sin ella. */
export function pasoActual(p: Pieza): ClavePaso {
  if (p.status === 'idea' || (!p.tiene_guion && ['guionizado', 'grabado'].includes(p.status))) return 'guion'
  if (['guionizado', 'grabado', 'editando'].includes(p.status)) return 'video'
  if (p.status === 'publicado' && p.our_reel_url) return 'resultado'
  return 'publicar'
}

export function pasosDePieza(p: Pieza): PasoPieza[] {
  const actual = pasoActual(p)
  const falta = queFalta(p)
  const tieneReferencia = !!p.reference_reel_url || p.tiene_transcripcion
  const hecho: Record<ClavePaso, boolean> = {
    referencia: tieneReferencia,
    guion: p.tiene_guion && p.status !== 'idea',
    video: ['editado', 'publicado'].includes(p.status),
    publicar: p.status === 'publicado' && !!p.our_reel_url,
    resultado: false,
  }
  const titulos: [ClavePaso, string][] = [
    ['referencia', 'Referencia'],
    ['guion', 'Guion'],
    ['video', DE_VIDEO.has(p.content_type) ? 'Vídeo' : 'Producción'],
    ['publicar', 'Publicar'],
    ['resultado', 'Resultado'],
  ]
  return titulos.map(([clave, titulo]) => {
    if (clave === actual)
      return { clave, titulo, estado: 'ahora', etiqueta: falta?.texto ?? null, tono: falta?.tono ?? null }
    if (hecho[clave]) return { clave, titulo, estado: 'hecho', etiqueta: 'Listo', tono: 'lista' }
    // Un paso ya pasado sin su dato se dice tal cual: no se da por hecho.
    const sinDato =
      clave === 'referencia' ? 'Sin referencia' : clave === 'guion' && actual !== 'guion' ? 'Sin guion' : null
    return { clave, titulo, estado: 'pendiente', etiqueta: sinDato, tono: null }
  })
}

/** Segundos aproximados leyendo a ritmo de vídeo (150 palabras por minuto). Las marcas HOOK/CAPTION no se leen. */
export function segundosDeGuion(guion: string | null | undefined): number | null {
  const hablado = (guion || '').split(/^\s*CAPTION\s*:/im)[0].replace(/^\s*(HOOK|GANCHO)\s*:/gim, '')
  const palabras = hablado.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
  return palabras ? Math.max(1, Math.round(palabras / 2.5)) : null
}

export type FraseGuion = { texto: string; segundos: number }

/** El guion en bloques cortos para leer a cámara, cada uno con lo que se tarda en decirlo a ritmo normal. */
export function frasesParaLeer(guion: string | null | undefined): FraseGuion[] {
  const hablado = (guion || '').split(/^\s*CAPTION\s*:/im)[0].replace(/^\s*(HOOK|GANCHO)\s*:/gim, '')
  return hablado
    .split(/\n\s*\n|(?<=[.!?…])\s+(?=[\p{Lu}¿¡«"])/u)
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter((t) => /[\p{L}\p{N}]/u.test(t))
    .map((texto) => ({ texto, segundos: Math.max(1, (texto.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) / 2.5) }))
}
