// CUALIFICACIÓN DE UN CONTACTO (pura): cómo se combinan las respuestas nuevas de un formulario con las que
// la persona ya tenía (Calendly, otro formulario). Compartida por Typeform y por el módulo de Formularios.

type Json = Record<string, unknown>
type Respuesta = { q: string; a: string }

const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

// La misma pregunta puede venir con otra puntuación, mayúsculas o tilde entre versiones del form.
const clavePregunta = (q: string) =>
  q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

// Un dato mal formado o una respuesta vacía no son una respuesta: no deben borrar lo que ya había.
function respuestasValidas(v: unknown): Respuesta[] {
  if (!Array.isArray(v)) return []
  return v
    .filter((r): r is Respuesta => esObjeto(r) && typeof r.q === 'string' && typeof r.a === 'string')
    .filter((r) => r.q.trim() !== '' && r.a.trim() !== '')
    .map((r) => ({ q: r.q.trim(), a: r.a }))
}

// En las claves superiores, un hueco (`''`, `null`) tampoco sustituye a un valor previo.
function clavesConDato(v: unknown): Json {
  if (!esObjeto(v)) return {}
  const salida: Json = {}
  for (const [clave, valor] of Object.entries(v)) {
    if (clave === 'respuestas') continue
    if (valor === '' || valor === null || valor === undefined) continue
    salida[clave] = valor
  }
  return salida
}

/**
 * Combina la cualificación NUEVA con la que el contacto ya tenía. Lo nuevo gana en las claves que
 * trae con valor; lo que Typeform no preguntó (y Calendly sí) se conserva. Las `respuestas` se unen
 * sin repetir la misma pregunta: gana la más reciente.
 */
export function fusionarCualificacion(
  previa: Record<string, unknown> | null | undefined,
  nueva: Record<string, unknown>
): Record<string, unknown> {
  const base = esObjeto(previa) ? previa : {}
  const resultado: Record<string, unknown> = { ...base, ...clavesConDato(nueva) }
  const previas = respuestasValidas(base.respuestas)
  const nuevas = respuestasValidas(nueva?.respuestas)
  const preguntasNuevas = new Set(nuevas.map((r) => clavePregunta(r.q)))
  resultado.respuestas = [...previas.filter((r) => !preguntasNuevas.has(clavePregunta(r.q))), ...nuevas]
  return resultado
}
