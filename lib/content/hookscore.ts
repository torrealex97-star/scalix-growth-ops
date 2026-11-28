// Puntuación de un hook ANTES de grabarlo (o de copiar el de otro), y la fórmula que usa.
//
// Port a español de hookscore.py + hooks.json de youtube-agent-skill (Jake Schincariol, MIT): cinco
// propiedades 0-100 y un veredicto que es 60% la media y 40% la PEOR — a propósito: un hook con
// cuatro propiedades fuertes y una muerta se escapa por la muerta, y la media lo esconde.
//
// HONESTIDAD (heredada del original y ampliada): el original se calibró con 74 hooks reales en
// inglés; separa bien hooks malos de reales y apenas distingue los éxitos de un creador de sus
// fallos. Este léxico español NO está calibrado todavía. Úsalo como razón para mirar otra vez un
// hook flojo, nunca como promesa de que uno alto funcionará. Por eso la UI lo etiqueta «heurística».

/** Límites de palabra con letras acentuadas: el \b de JS solo entiende ASCII y fallaría con «qué». */
const re = (p: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${p})(?![\\p{L}\\p{N}])`, flags)
const cuenta = (p: RegExp, t: string) =>
  (t.match(new RegExp(p.source, p.flags.includes('g') ? p.flags : p.flags + 'g')) || []).length

const palabras = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}'%€$.]+/gu) || []

const RELLENO = new Set(
  'básicamente basicamente literalmente realmente simplemente muy pues bueno vale tipo hola chicos chicas bienvenidos bienvenidas hoy vídeo video suscríbete suscribete canal'.split(
    ' '
  )
)
const VAGO = new Set(
  'increíble increible brutal locura loco enorme masivo masiva secreto potente definitivo definitiva mejor revolucionario alucinante épico epico perfecto perfecta bestial impresionante'.split(
    ' '
  )
)
const CONCRETO = re(
  '\\d[\\d.,]*\\s?(%|k|m|x|€|euros?|h)?|[€$]\\s?\\d+|\\d+\\s?(segundos?|minutos?|horas?|días?|dias?|semanas?|meses|mes|años?|anos?)'
)
const TU = re(
  'tú|tu|tus|te|ti|contigo|vosotros|os|usted|tienes|puedes|haces|sabes|quieres|estás|estas|eres|necesitas|vas'
)
const RIESGO = re(
  'perder|pierdes|perdiendo|perdí|tirar|tirando|tiras|cuesta|coste|costando|riesgo|antes|deja|dejar|nunca|fracas\\p{L}*|arruin\\p{L}*|quiebra|error|errores|muere|muerto'
)
const CURIOSIDAD = re(
  'por qué|porqué|cómo|como|qué|cuál|cual|hasta|antes|pero|nadie|casi|excepto|razón|razon|en realidad|realmente'
)
const CERRADO = re('porque|así que|asi que|lo que significa|por eso')

export type Propiedad = 'especificidad' | 'tú' | 'riesgo' | 'curiosidad' | 'brevedad'

function especificidad(t: string) {
  const w = palabras(t)
  if (!w.length) return 0
  const vagas = w.filter((x) => VAGO.has(x)).length
  const relleno = w.filter((x) => RELLENO.has(x)).length
  let s = 34 + cuenta(CONCRETO, t) * 22 - vagas * 16 - relleno * 5
  // Nombres propios que no abren la frase se leen como cosas con nombre.
  s += Math.min(
    18,
    6 *
      t
        .split(/\s+/)
        .slice(1)
        .filter((x) => /^\p{Lu}/u.test(x)).length
  )
  return Math.max(0, Math.min(100, s))
}
const direccion = (t: string) => {
  const primero = TU.test(t.split(/\s+/).slice(0, 6).join(' ')) ? 30 : 0
  return Math.max(0, Math.min(100, 26 + cuenta(TU, t) * 20 + primero))
}
const riesgo = (t: string) => Math.max(0, Math.min(100, 22 + cuenta(RIESGO, t) * 26 + (CONCRETO.test(t) ? 14 : 0)))
const curiosidad = (t: string) => {
  const q = /\?\s*$/.test(t.trim()) ? 18 : 0
  // Un hook que se responde a sí mismo ya no deja hueco.
  const cerrado = CERRADO.test(t) ? -18 : 0
  return Math.max(0, Math.min(100, 24 + cuenta(CURIOSIDAD, t) * 17 + q + cerrado))
}
function brevedad(t: string) {
  const n = palabras(t).length
  if (!n) return 0
  // 9-24 palabras: lo que cabe dicho de un tirón en los primeros segundos.
  if (n >= 9 && n <= 24) return 100
  if (n < 9) return Math.max(30, 100 - (9 - n) * 11)
  return Math.max(10, 100 - (n - 24) * 7)
}

const PROPIEDADES: [Propiedad, (t: string) => number][] = [
  ['especificidad', especificidad],
  ['tú', direccion],
  ['riesgo', riesgo],
  ['curiosidad', curiosidad],
  ['brevedad', brevedad],
]

export const ARREGLO: Record<Propiedad, string> = {
  especificidad: 'cambia un adjetivo por un número, un nombre o una fecha',
  tú: 'di «tú» (o habla a la persona) en las seis primeras palabras',
  riesgo: 'nombra lo que les cuesta seguir haciéndolo como ahora',
  curiosidad: 'quita la mitad de la frase que se responde sola',
  brevedad: 'entre 9 y 24 palabras: léelo en voz alta y para donde te quedes sin aire',
}

/** Las 21 fórmulas de hooks.json, con patrones en español. Clasifican las PALABRAS, no el resultado. */
export const FORMULAS: { id: string; nombre: string; forma: string; fallaCuando: string; patrones: RegExp[] }[] = [
  {
    id: 'the-statistic',
    nombre: 'El dato',
    forma: 'Un número que no sabían, dicho en seco, y su consecuencia.',
    fallaCuando: 'Muere si el número es vago o no verificable: di la fuente.',
    patrones: [re('\\d+([.,]\\d+)?\\s?%'), re('\\d+ de cada \\d+'), re('\\d{1,3}([.,]\\d{3})+')],
  },
  {
    id: 'someone-elses-result',
    nombre: 'El resultado de otro',
    forma: 'El resultado de alguien con nombre, y luego el mecanismo.',
    fallaCuando: 'No inventes la cifra; si no puedes nombrarlo, usa otra fórmula.',
    patrones: [
      re('este (chico|creador|canal|negocio|cliente|alumno)|esta (cuenta|chica|agencia)'),
      re('pasó de .+ a'),
      re('en (una|un|dos|tres|\\d+) (semanas?|mes|meses|años?)'),
    ],
  },
  {
    id: 'the-mistake',
    nombre: 'El error',
    forma: 'Nombra el error que probablemente está cometiendo ahora mismo.',
    fallaCuando: 'Solo funciona si el error es común y se comprueba en un segundo.',
    patrones: [
      re('(probablemente |seguramente )?(estás|estas) (haciendo|cometiendo)'),
      re('el (error|fallo) (que )?(todo el mundo|la mayoría|casi todos)'),
      re('deja de'),
    ],
  },
  {
    id: 'contrarian-flip',
    nombre: 'La contraria',
    forma: 'El consejo aceptado, y luego lo rechazas.',
    fallaCuando: 'Necesita pruebas enseguida o suena a llevar la contraria por llevarla.',
    patrones: [
      re('todo el mundo (dice|piensa|te dice|cree)'),
      re('(es|está) (totalmente )?(mal|equivocado|mentira)'),
      re('nadie (te )?(dice|cuenta|habla de)'),
    ],
  },
  {
    id: 'the-reveal',
    nombre: 'La revelación',
    forma: 'Prometes enseñar algo concreto, y lo enseñas.',
    fallaCuando: 'Hay que enseñarlo de verdad y pronto.',
    patrones: [re('te (voy a )?(enseño|enseñar|muestro|mostrar)'), re('aquí (tienes|está)'), re('en pantalla')],
  },
  {
    id: 'the-superlative',
    nombre: 'El superlativo',
    forma: 'Lo mejor/peor/más rápido de una categoría.',
    fallaCuando: 'Los superlativos son baratos: gánatelo nombrando a qué superó.',
    patrones: [re('(el|la|lo) (mejor|peor|más rápid[oa]|más fácil|únic[oa])'), re('número uno')],
  },
  {
    id: 'the-clock',
    nombre: 'El reloj',
    forma: 'Acotas la recompensa en tiempo.',
    fallaCuando: 'El reloj tiene que ser verdad.',
    patrones: [
      re('en (los próximos )?\\d+ (segundos|minutos|horas)'),
      re('al final de(l| este) vídeo'),
      re('en menos de \\d+'),
    ],
  },
  {
    id: 'i-tried-it',
    nombre: 'Lo probé',
    forma: 'Experimento en primera persona con un coste dicho.',
    fallaCuando: 'Necesita un coste real (tiempo, dinero, riesgo).',
    patrones: [
      re('(probé|gasté|testeé|dejé|invertí|estuve)'),
      re('durante \\d+ (días|semanas|meses)'),
      re('para que tú no (tengas|lo hagas)'),
    ],
  },
  {
    id: 'the-question',
    nombre: 'La pregunta',
    forma: 'La pregunta exacta que escribió en el buscador.',
    fallaCuando: 'Tiene que ser su pregunta, no la tuya.',
    patrones: [/^\s*¿?\s*(por qué|cómo|qué|cuándo|debería|se puede|puedo|es)(?![\p{L}])/iu, /\?\s*$/u],
  },
  {
    id: 'the-before-after',
    nombre: 'Antes y después',
    forma: 'Dos estados y un corte entre ellos.',
    fallaCuando: 'Solo con apoyo visual.',
    patrones: [re('antes.+después'), re('esto era.+esto es'), re('(solía|antes era)')],
  },
  {
    id: 'the-teardown',
    nombre: 'El desmontaje',
    forma: 'Desmontar algo real en público.',
    fallaCuando: 'Di qué y cuántos analizaste: uno es una anécdota.',
    patrones: [
      re('(desmont\\p{L}*|destripo|destripamos)'),
      re('analic\\p{L}*|análisis|analizo|analizamos'),
      re('revisé \\d+'),
    ],
  },
  {
    id: 'the-stack',
    nombre: 'La combinación',
    forma: 'Dos herramientas con nombre combinadas en un resultado.',
    fallaCuando: 'Las dos deben poder nombrarse y hacer falta.',
    patrones: [/[\p{L}\p{N}]+ (\+|más) [\p{L}\p{N}]+/iu, re('combin\\p{L}*'), re('juntos|juntas')],
  },
  {
    id: 'the-warning',
    nombre: 'El aviso',
    forma: 'Un coste que está a punto de pagar.',
    fallaCuando: 'Si el coste es pequeño, el hook miente.',
    patrones: [re('no (subas|publiques|empieces|contrates|hagas)'), re('antes de que'), re('cuidado|ojo')],
  },
  {
    id: 'the-list',
    nombre: 'La lista',
    forma: 'Un conjunto contado, con la cifra en la primera línea.',
    fallaCuando: 'La cifra exacta y cada elemento distinto.',
    patrones: [/^\s*\d+ [\p{L}]+/iu, re('(aquí tienes|estas son|estos son) \\d+')],
  },
  {
    id: 'the-receipt',
    nombre: 'La prueba',
    forma: 'Enseñas el resultado primero y explicas después.',
    fallaCuando: 'Exige una captura real.',
    patrones: [re('esto es (mi|el|la)'), re('captura'), re('prueba|pruebas|facturación real')],
  },
  {
    id: 'the-insider',
    nombre: 'El de dentro',
    forma: 'Información desde dentro de un sistema.',
    fallaCuando: 'No reclames acceso que no tienes.',
    patrones: [re('(nadie|casi nadie|la mayoría) (sabe|conoce|usa|abre)'), re('oculto|oculta|escondido|escondida')],
  },
  {
    id: 'the-impossible',
    nombre: 'Lo imposible',
    forma: 'Algo que suena falso, y luego lo demuestras.',
    fallaCuando: 'La prueba debe empezar enseguida o es clickbait.',
    patrones: [re('sin (\\p{L}+ )?(anuncios|ads|seguidores|experiencia|invertir|dinero)'), re('nunca'), re('cero')],
  },
  {
    id: 'the-comparison',
    nombre: 'La comparación',
    forma: 'Dos opciones con nombre y un ganador.',
    fallaCuando: 'Di la que pierde en voz alta.',
    patrones: [re('vs\\.?|versus|contra'), re('cuál (es mejor|gana)')],
  },
  {
    id: 'the-origin',
    nombre: 'El origen',
    forma: 'De dónde salió de verdad un resultado.',
    fallaCuando: 'Funciona una vez por canal.',
    patrones: [re('todo (empezó|empieza)'), re('la (verdadera )?razón')],
  },
  {
    id: 'the-deadline',
    nombre: 'La fecha',
    forma: 'Algo cambia en una fecha.',
    fallaCuando: 'Solo con una fecha real y comprobable.',
    patrones: [
      re('(esta|la próxima) (semana)|(este|el próximo) (mes|año)'),
      re('va a cambiar|está cambiando'),
      re('ya no'),
    ],
  },
  {
    id: 'the-direct-address',
    nombre: 'A ti directamente',
    forma: 'Nombra al espectador exacto en las seis primeras palabras.',
    fallaCuando: 'Estrecho gana a amplio: «si tienes un negocio» no habla a nadie.',
    patrones: [
      /^\s*si (tienes|eres|estás|quieres)(?![\p{L}])/iu,
      re('para (todos )?(los|las) que'),
      re('esto es para ti'),
    ],
  },
]

export type PuntuacionHook = {
  propiedades: Record<Propiedad, number>
  veredicto: number
  banda: 'fuerte' | 'trabajable' | 'débil'
  formula: string | null
  masDebil: Propiedad
  arreglo: string
}

export function clasificarFormula(t: string): string | null {
  let mejor: string | null = null
  let aciertos = 0
  for (const f of FORMULAS) {
    const n = f.patrones.filter((p) => p.test(t)).length
    if (n > aciertos) {
      mejor = f.nombre
      aciertos = n
    }
  }
  return mejor
}

export function puntuarHook(texto: string): PuntuacionHook | null {
  const t = (texto || '').trim()
  if (!palabras(t).length) return null
  const propiedades = Object.fromEntries(PROPIEDADES.map(([k, fn]) => [k, fn(t)])) as Record<Propiedad, number>
  const vals = Object.values(propiedades)
  const veredicto = Math.round(0.6 * (vals.reduce((s, v) => s + v, 0) / vals.length) + 0.4 * Math.min(...vals))
  const masDebil = PROPIEDADES.map(([k]) => k).reduce((a, b) => (propiedades[b] < propiedades[a] ? b : a))
  return {
    propiedades,
    veredicto,
    banda: veredicto >= 72 ? 'fuerte' : veredicto >= 55 ? 'trabajable' : 'débil',
    formula: clasificarFormula(t),
    masDebil,
    arreglo: ARREGLO[masDebil],
  }
}

/**
 * El hook HABLADO de un reel a partir de las palabras con tiempo: hasta el primer final de frase
 * (tras ≥5 palabras) o hasta los 10 s, con tope de 30 palabras. Los 3 s exactos se quedan cortos
 * para puntuar una frase entera.
 */
export function hookHablado(palabrasConTiempo: { w: string; t0: number }[]): string {
  const out: string[] = []
  for (const p of palabrasConTiempo) {
    if (p.t0 > 10 || out.length >= 30) break
    out.push(p.w)
    if (out.length >= 5 && /[.?!…]$/.test(p.w)) break
  }
  return out.join(' ')
}
