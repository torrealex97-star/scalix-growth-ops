import type { RespuestaFormulario, Veredicto } from '@/lib/metrics/cualificacion'

// QUÉ RESPUESTAS ENCAJAN, elegido por cada negocio (puro). Se guarda en `CONVERSIONES_REGLAS`:
//   { "preguntas": { "<pregunta>": { "<respuesta>": "si" | "no" } }, "fuera": ["typeform:abc", …] }
// La regla va por el TEXTO de la pregunta y no por su id: la misma pregunta en otra versión o en otra herramienta usa
// la misma regla. Lo que no está marcado se ignora. Un «no» descarta; hace falta al menos un «sí».
// Sin ninguna regla se usa la de las métricas (lib/metrics/cualificacion.ts). Aquí solo se decide a quién se avisa.

export type Marca = 'si' | 'no'
export type ReglasEncaje = { preguntas: Record<string, Record<string, Marca>>; fuera: string[] }

export const SIN_REGLAS: ReglasEncaje = { preguntas: {}, fuera: [] }
const MAX_PREGUNTAS = 60
const MAX_RESPUESTAS = 60

/** «¿Cuánto ganas?  » y «cuanto ganas» son la misma pregunta; «1.000€» y «1.000 € /mes», la misma respuesta. */
export function claveTexto(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\/ ?mes\b|\bal mes\b/g, '')
    .replace(/€|\beuros?\b/g, '')
    .replace(/[^\p{L}\p{N}.,+<>%/-]+/gu, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function leerReglas(json: string | undefined | null): ReglasEncaje {
  try {
    return limpiarReglas(JSON.parse(json || '{}'))
  } catch {
    return SIN_REGLAS
  }
}

/** Lo que llega de la pantalla o de la base: se queda solo con lo que se entiende. */
export function limpiarReglas(v: unknown): ReglasEncaje {
  const o = (v ?? {}) as { preguntas?: unknown; fuera?: unknown }
  const preguntas: ReglasEncaje['preguntas'] = {}
  if (o.preguntas && typeof o.preguntas === 'object')
    for (const [p, rs] of Object.entries(o.preguntas).slice(0, MAX_PREGUNTAS)) {
      if (!rs || typeof rs !== 'object') continue
      const marcas = Object.entries(rs)
        .slice(0, MAX_RESPUESTAS)
        .filter((x): x is [string, Marca] => x[1] === 'si' || x[1] === 'no')
        .map(([r, m]) => [claveTexto(r), m] as const)
        .filter(([r]) => r)
      if (claveTexto(p) && marcas.length) preguntas[claveTexto(p)] = Object.fromEntries(marcas)
    }
  const fuera = Array.isArray(o.fuera)
    ? [...new Set(o.fuera.filter((x): x is string => typeof x === 'string' && x.length <= 120))].slice(0, 100)
    : []
  return { preguntas, fuera }
}

export const hayReglas = (r: ReglasEncaje) => Object.keys(r.preguntas).length > 0

export function encajaSegunReglas(respuestas: readonly RespuestaFormulario[], r: ReglasEncaje): Veredicto {
  let si = false
  for (const { pregunta, respuesta } of respuestas) {
    const marcas = r.preguntas[claveTexto(pregunta)]
    if (!marcas) continue
    // Una pregunta de varias opciones llega unida por comas: cuenta cada opción.
    const entera = marcas[claveTexto(respuesta)]
    const partes = entera ? [entera] : respuesta.split(', ').map((x) => marcas[claveTexto(x)])
    if (partes.includes('no')) return false
    if (partes.includes('si')) si = true
  }
  return si ? true : null
}
