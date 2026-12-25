// «Probar hooks» en el día a día: de un tema a cinco ganchos y de un gancho a la pieza que se graba. Funciones puras.
import { primeraFrase, type ReelMedible } from '@/lib/social/que-funciona'

export type Formato = 'corto' | 'largo'
export const TIPO_DE_FORMATO: Record<Formato, 'reel' | 'video_largo'> = { corto: 'reel', largo: 'video_largo' }
export const TEMA_MAXIMO = 500

/** Una línea por hook, sin viñetas, numeración ni comillas de adorno, sin repetidos. */
export function lineasDeHooks(texto: string, max = 12): string[] {
  const vistos = new Set<string>()
  return texto
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, '')
        .replace(/^["«“](.*)["»”]$/, '$1')
        .trim()
    )
    .filter((l) => l && !vistos.has(l.toLowerCase()) && vistos.add(l.toLowerCase()))
    .slice(0, max)
}

export type Inspiracion = { id: string; frase: string; views: number; dicho: boolean }

/** Aperturas que ya tuvieron visualizaciones. `dicho` = se leyó del vídeo; si no, es la primera línea de su texto. */
export function aperturasConDatos(
  reels: (Pick<ReelMedible, 'id' | 'views' | 'transcript' | 'ai_analysis'> & { caption: string | null })[],
  n = 6
): Inspiracion[] {
  const vistos = new Set<string>()
  return [...reels]
    .filter((r) => r.views > 0)
    .sort((a, b) => b.views - a.views)
    .flatMap((r) => {
      const dicha = primeraFrase(r)
      const frase = dicha ?? primeraFrase({ transcript: r.caption, ai_analysis: null })
      const clave = frase?.toLowerCase()
      if (!frase || !clave || frase.split(/\s+/).length < 4 || vistos.has(clave)) return []
      vistos.add(clave)
      return [{ id: r.id, frase, views: r.views, dicho: !!dicha }]
    })
    .slice(0, n)
}

/** Lo que se guarda en la pieza al elegir un gancho: solo la marca HOOK, para que el guion se siga pidiendo. */
export const guionDeGancho = (gancho: string) => `HOOK: ${gancho.trim()}`

/** El gancho de un guion que todavía no tiene nada más, o `null` si ya hay texto escrito: ese no se sustituye. */
export function soloGancho(guion: string | null | undefined): string | null {
  const m = (guion || '').trim().match(/^HOOK:[ \t]*(\S[^\n]*)$/i)
  return m ? m[1].trim() : null
}
