// Qué tienen en común los reels que mejor van. Sin IA: cada etiqueta sale de leer la primera frase o el tema que ya
// guardó el análisis, y se dice sobre cuántos reels se ha contado. Lo que no se puede leer, no se etiqueta.
import { median, MIN_POSTS_MEDIANA, outlierScore } from './intelligence'

export type ReelMedible = {
  id: string
  views: number
  permalink: string | null
  external_id: string
  transcript: string | null
  ai_analysis: { hook?: string | null; tema?: string | null } | null
}

export type Apertura = 'pregunta' | 'dato' | 'error' | 'historia'
export const TEXTO_APERTURA: Record<Apertura, { corto: string; frase: string }> = {
  pregunta: { corto: 'Abre con una pregunta', frase: 'abren con una pregunta' },
  dato: { corto: 'Abre con un dato', frase: 'abren con un dato' },
  error: { corto: 'Señala un error', frase: 'señalan un error' },
  historia: { corto: 'Cuenta una historia', frase: 'cuentan una historia' },
}

const NUMERO =
  /\d|\b(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|cien|mil|millones|mitad|doble|triple)\b|por ciento/i
const ERROR =
  /\b(error|errores|deja de|dejad de|no hagas|nunca|te equivocas|estás perdiendo|pierdes|lo estás haciendo mal)\b/i
const HISTORIA =
  /\b(ayer|hace (un|una|dos|tres|unos|unas|\d+)|cuando (empecé|tenía|era)|el otro día|me pasó|mi primer|mi primera)\b/i

/** Primera frase dicha: la del análisis si existe; si no, la de la transcripción. */
export function primeraFrase(r: Pick<ReelMedible, 'transcript' | 'ai_analysis'>): string | null {
  const texto = (r.ai_analysis?.hook || r.transcript || '').trim()
  if (!texto) return null
  return (texto.match(/^[^.!?\n]+[.!?]?/)?.[0] ?? texto).trim().slice(0, 200) || null
}

export function aperturaDe(frase: string | null): Apertura | null {
  if (!frase) return null
  if (/[¿?]/.test(frase)) return 'pregunta'
  if (NUMERO.test(frase)) return 'dato'
  if (ERROR.test(frase)) return 'error'
  if (HISTORIA.test(frase)) return 'historia'
  return null
}

/** Veces que supera la mediana de la cuenta. Con pocos reels no hay «normal» con el que comparar. */
export function vecesLoNormal(reels: Pick<ReelMedible, 'id' | 'views'>[]): Map<string, number> {
  const con = reels.filter((r) => r.views > 0)
  const mediana = con.length >= MIN_POSTS_MEDIANA ? median(con.map((r) => r.views)) : null
  const m = new Map<string, number>()
  for (const r of con) {
    const x = outlierScore(r.views, mediana)
    if (x !== null) m.set(r.id, x)
  }
  return m
}

const normalizar = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export type EnComun = {
  mejores: string[]
  leidos: number
  faltan: string[]
  apertura: { tipo: Apertura; n: number } | null
  tema: { texto: string; n: number } | null
}

const masRepetido = <T>(xs: T[]): { valor: T; n: number } | null => {
  const m = new Map<T, number>()
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1)
  const orden = [...m].sort((a, b) => b[1] - a[1])
  // Un empate en cabeza no es un patrón: elegir uno sería inventarlo.
  if (!orden.length || (orden[1] && orden[1][1] === orden[0][1])) return null
  return { valor: orden[0][0], n: orden[0][1] }
}

/** Los `n` reels con más visualizaciones y lo que comparten. Patrón = al menos 3 reels y la mitad de los leídos. */
export function enComun(reels: ReelMedible[], n = 10): EnComun {
  const top = [...reels]
    .filter((r) => r.views > 0)
    .sort((a, b) => b.views - a.views)
    .slice(0, n)
  const leidos = top.filter((r) => primeraFrase(r))
  const basta = (x: { n: number } | null) => !!x && x.n >= 3 && x.n * 2 >= leidos.length
  const ap = masRepetido(leidos.map((r) => aperturaDe(primeraFrase(r))).filter((x): x is Apertura => x !== null))
  const originales = new Map<string, string>()
  const te = masRepetido(
    leidos.flatMap((r) => {
      const t = r.ai_analysis?.tema?.trim()
      if (!t) return []
      const k = normalizar(t)
      if (!originales.has(k)) originales.set(k, t)
      return [k]
    })
  )
  return {
    mejores: top.map((r) => r.id),
    leidos: leidos.length,
    faltan: top.filter((r) => !r.ai_analysis).map((r) => r.id),
    apertura: ap && basta(ap) ? { tipo: ap.valor, n: ap.n } : null,
    tema: te && basta(te) ? { texto: originales.get(te.valor)!, n: te.n } : null,
  }
}

/** Valores con los que un enlace puede identificar este reel (utm_content): su id o su código público. */
export function clavesDeReel(r: Pick<ReelMedible, 'external_id' | 'permalink'>): string[] {
  const codigo = r.permalink?.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/)?.[1]
  return [r.external_id, codigo].filter((x): x is string => !!x)
}

/** Agendas por reel. `null` si ningún contacto trae el identificador de ningún reel: no se sabe, no es cero. */
export function agendasPorReel(
  reels: Pick<ReelMedible, 'id' | 'external_id' | 'permalink'>[],
  origenes: { contact_id: string; utm_content: string | null }[],
  agendados: ReadonlySet<string>
): Map<string, number> | null {
  const reelDe = new Map(reels.flatMap((r) => clavesDeReel(r).map((k) => [k, r.id] as const)))
  const personas = new Map<string, Set<string>>()
  for (const o of origenes) {
    const id = o.utm_content ? reelDe.get(o.utm_content) : undefined
    if (id) personas.set(id, (personas.get(id) ?? new Set()).add(o.contact_id))
  }
  if (!personas.size) return null
  return new Map([...personas].map(([id, cs]) => [id, [...cs].filter((c) => agendados.has(c)).length]))
}

/**
 * Solo quien puede leer TODOS los orígenes y citas de la subcuenta. A los demás la base de datos les devuelve una parte o
 * nada, sin error: contarla daría un número falso o un «sin dato» que no es verdad.
 */
export const veAgendasPorReel = (rol: string | null | undefined) => rol === 'admin' || rol === 'director'
