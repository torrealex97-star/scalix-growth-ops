// QUIÉN ASISTE Y QUIÉN COMPRA (ficha M-08). Núcleo puro: sin red, sin base de datos y SIN IA.
//
// Todo es recuento sobre lo que la persona escribió o dijo: respuestas del formulario, sus mensajes en el chat y sus
// frases en la llamada (nunca las del closer ni el resumen de una IA). Reglas:
//   1. Se cuentan personas, no citas ni menciones.
//   2. Una respuesta se compara solo con otras respuestas a la MISMA pregunta.
//   3. La compra se mide sobre quienes asistieron (docs/MONEY.md, D8).
//   4. La llamada no sirve para explicar la asistencia: solo existe si la persona asistió.
//   5. Solo se enseña lo que no explica el azar (prueba exacta de Fisher). Es coincidencia, nunca causa.

export type FuenteDicho = 'formulario' | 'chat' | 'llamada'
export type Respuesta = { pregunta: string; respuesta: string }
/** Frase literal de la persona por tema. */
export type Dichos = Partial<Record<string, string>>

export type PersonaPerfil = {
  id: string
  /** null: aún no se sabe (por celebrar, cancelada o sin marcar). */
  asistio: boolean | null
  compro: boolean
  /** Citas a las que faltó. */
  faltas: number
  respuestas: Respuesta[]
  /** Lo que se sabe de su cita: fuente, campaña, mes, día, hora y antelación. */
  contexto: Respuesta[]
  /** Mensajes suyos ANTES de la cita. */
  chat: Dichos | null
  /** null: no hay llamada leída. */
  llamada: Dichos | null
}

export type Certeza = 'clara' | 'pista'
export type Senal = {
  /** Pregunta del formulario o dato de la cita; null si es algo que dijo. */
  pregunta: string | null
  texto: string
  personas: number
  exitos: number
  pct: number
  restoPersonas: number
  restoExitos: number
  restoPct: number
  certeza: Certeza
  /** De dónde sale, en personas. Una persona puede decirlo en varios sitios. */
  fuentes: Record<FuenteDicho, number>
  cita: string | null
}

export type InformePerfiles = {
  /** Cada persona está en uno solo: suman quienes ya tienen resultado. */
  grupos: { compran: number; asistenSinComprar: number; noAsisten: number; noAsistenVariasCitas: number }
  asistencia: { base: number; pct: number | null; mas: Senal[]; menos: Senal[] }
  compra: { base: number; pct: number | null; mas: Senal[]; menos: Senal[] }
  /** Quienes cumplen a la vez la mejor señal de asistencia y la mejor de compra. */
  ambas: { rasgos: string[]; personas: number; asisten: number; compran: number } | null
  cobertura: { personas: number; formulario: number; chat: number; llamada: number }
}

export const MINIMO_PERSONAS = 20
const P_CLARA = 0.01
const P_PISTA = 0.05
const MAX_SENALES = 6

export const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Frases concretas, en primera persona. Mejor perder una que contar una que no dijo. */
export const FRASES: readonly { id: string; label: string; re: RegExp }[] = [
  {
    id: 'dinero',
    label: 'Dice que no tiene el dinero o que es caro',
    re: /\bno (?:tengo|dispongo de|me llega)(?: (?:ahora|mismo|ese|el|tanto|mucho|esa))* (?:dinero|pasta|ahorros|cantidad)\b|\bno me lo puedo permitir\b|\bno puedo permitirme|\bno puedo pagar|\b(?:muy|bastante) caro\b/,
  },
  {
    id: 'plazos',
    label: 'Pregunta por pagar a plazos',
    re: /\ba plazos\b|\bfinancia(?:r|cion|do|rlo)\b|\bfraccionar|\ben cuotas\b/,
  },
  {
    id: 'tiempo',
    label: 'Dice que no tiene tiempo',
    re: /\bno tengo (?:mucho |casi |apenas |tanto )?tiempo\b|\b(?:poco|falta de) tiempo\b|\bno me da (?:la vida|tiempo)\b/,
  },
  {
    id: 'desconfianza',
    label: 'Habla de estafas o desconfianza',
    re: /\bestafa|\bvend\w* humo\b|\bno me fio\b|\bdesconfi/,
  },
  {
    id: 'capacidad',
    label: 'Duda de si será capaz',
    re: /\bno se si (?:voy a )?(?:ser|sere|podre|sabre|valgo|valdre)\b|\bno (?:ser|soy|me veo) capaz\b|\bno valgo para\b|\bmiedo (?:a|de) no\b/,
  },
  {
    id: 'sin_experiencia',
    label: 'Dice que empieza sin experiencia',
    re: /\b(?:sin|no tengo|nada de|cero) (?:ninguna )?experiencia\b|\bdesde cero\b|\bempez(?:ar|ando) de cero\b/,
  },
  { id: 'pareja', label: 'Menciona a su pareja', re: /\bmi (?:pareja|mujer|marido|novi[oa]|espos[oa])\b/ },
  { id: 'hijos', label: 'Menciona a sus hijos', re: /\bmis? hij[oa]s?\b/ },
  {
    id: 'pensarlo',
    label: 'Dice que tiene que pensarlo',
    re: /\b(?:tengo que|necesito|quiero|dejame|me lo voy a) pensar|\bpensarmelo\b|\bdarle una vuelta\b/,
  },
  {
    id: 'dejar_empleo',
    label: 'Quiere dejar su empleo o ser su propio jefe',
    re: /\bdejar (?:mi|el) (?:trabajo|empleo|curro)\b|\bpropi[oa] jef[ea]\b/,
  },
  {
    id: 'ingreso_extra',
    label: 'Busca un ingreso extra o llegar a fin de mes',
    re: /\b(?:ingresos?|dinero) extra\b|\bfin de mes\b/,
  },
  {
    id: 'urgencia',
    label: 'Quiere empezar cuanto antes',
    re: /\bcuanto antes\b|\blo antes posible\b|\bempezar (?:ya|hoy)\b/,
  },
]

const ETIQUETAS = new Map(FRASES.map((f) => [f.id, f.label]))

/** Tema → la frase donde lo dijo, tal cual (recortada alrededor). */
export function dichosDe(textos: readonly string[]): Dichos {
  const out: Dichos = {}
  for (const texto of textos) {
    // Frase a frase: la cita que se enseña es la que contiene lo que se ha contado.
    for (const frase of texto.split(/(?<=[.!?…])\s+|\n+/)) {
      const n = normalizar(frase)
      if (n.length < 6) continue
      for (const f of FRASES) if (!out[f.id] && f.re.test(n)) out[f.id] = frase.trim().slice(0, 220)
    }
  }
  return out
}

const primerNombre = (s: string | null | undefined) => normalizar(s ?? '').split(' ')[0] ?? ''

/**
 * Solo las frases del lead. null si no se puede saber con seguridad quién es quién: entonces la llamada no cuenta.
 * Formato: «[00:00:04] Nombre Apellido: texto».
 */
export function frasesDelLead(transcripcion: string, lead: string | null, closer: string | null): string[] | null {
  const porHablante = new Map<string, string[]>()
  let actual: string[] | null = null
  for (const linea of transcripcion.split('\n')) {
    const m = linea.match(/^(?:\[[\d:]+\]\s*)?([^\n:[\]]{2,60}):\s+(.*)$/)
    if (m) {
      const quien = normalizar(m[1])
      actual = porHablante.get(quien) ?? []
      porHablante.set(quien, actual)
      actual.push(m[2])
    } else if (actual && linea.trim()) actual.push(linea.trim())
  }
  const hablantes = [...porHablante.keys()]
  const l = primerNombre(lead)
  const c = primerNombre(closer)
  const suyos = l.length > 2 && l !== c ? hablantes.filter((h) => primerNombre(h) === l) : []
  if (suyos.length === 1) return porHablante.get(suyos[0])!
  if (hablantes.length === 2 && c.length > 2) {
    const otros = hablantes.filter((h) => primerNombre(h) !== c)
    if (otros.length === 1) return porHablante.get(otros[0])!
  }
  return null
}

// ── Estadística ──────────────────────────────────────────────────────────────

const logFactorial: number[] = [0]
const lf = (n: number) => {
  for (let i = logFactorial.length; i <= n; i++) logFactorial[i] = logFactorial[i - 1] + Math.log(i)
  return logFactorial[n]
}

/** Fisher, dos colas: probabilidad de ver una diferencia así (o mayor) si no hubiera ninguna. */
export function pFisher(a: number, n1: number, b: number, n2: number): number {
  const k = a + b
  const n = n1 + n2
  const log = (x: number) =>
    lf(n1) - lf(x) - lf(n1 - x) + lf(n2) - lf(k - x) - lf(n2 - k + x) - (lf(n) - lf(k) - lf(n - k))
  const observado = log(a) + 1e-9
  let p = 0
  for (let x = Math.max(0, k - n2); x <= Math.min(n1, k); x++) {
    const v = log(x)
    if (v <= observado) p += Math.exp(v)
  }
  return Math.min(1, p)
}

// ── Informe ──────────────────────────────────────────────────────────────────

type Candidata = {
  pregunta: string | null
  texto: string
  con: PersonaPerfil[]
  sin: PersonaPerfil[]
  fuentes: Record<FuenteDicho, number>
  cita: string | null
}

const opciones = (respuesta: string) =>
  respuesta
    .split('\n')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o.length <= 160)

function candidatasDeRespuestas(personas: PersonaPerfil[], de: 'respuestas' | 'contexto'): Candidata[] {
  const preguntas = new Map<string, { titulo: string; quien: Map<PersonaPerfil, Map<string, string>> }>()
  for (const p of personas)
    for (const r of p[de]) {
      const k = normalizar(r.pregunta)
      const q = preguntas.get(k) ?? { titulo: r.pregunta.trim(), quien: new Map() }
      preguntas.set(k, q)
      q.quien.set(p, new Map(opciones(r.respuesta).map((o) => [normalizar(o), o])))
    }
  const out: Candidata[] = []
  // Lo que no se sabe cuenta en «el resto», pero no es un rasgo de nadie.
  const desconocido = (texto: string) => de === 'contexto' && /^sin (campaña|fuente)$/i.test(texto)
  for (const { titulo, quien } of preguntas.values()) {
    const porOpcion = new Map<string, { texto: string; con: PersonaPerfil[] }>()
    for (const [p, suyas] of quien)
      for (const [k, texto] of suyas) {
        const e = porOpcion.get(k) ?? { texto, con: [] }
        porOpcion.set(k, e)
        e.con.push(p)
      }
    for (const { texto, con } of porOpcion.values()) {
      if (desconocido(texto)) continue
      const dentro = new Set(con)
      out.push({
        pregunta: titulo,
        texto,
        con,
        sin: [...quien.keys()].filter((p) => !dentro.has(p)),
        fuentes: { formulario: de === 'respuestas' ? con.length : 0, chat: 0, llamada: 0 },
        cita: null,
      })
    }
  }
  return out
}

function candidatasDichas(personas: PersonaPerfil[], conLlamada: boolean): Candidata[] {
  // Base: quien tuvo ocasión de decirlo. Para la compra, llamada leída; para la asistencia, haber escrito en el chat.
  const base = personas.filter((p) => (conLlamada ? p.llamada : p.chat))
  const dichos = new Map(
    base.map((p) => [
      p,
      {
        formulario: dichosDe(p.respuestas.map((r) => r.respuesta)),
        chat: p.chat ?? {},
        llamada: (conLlamada && p.llamada) || {},
      },
    ])
  )
  return [...ETIQUETAS].map(([id, label]) => {
    const fuentes: Record<FuenteDicho, number> = { formulario: 0, chat: 0, llamada: 0 }
    const con: PersonaPerfil[] = []
    const sin: PersonaPerfil[] = []
    let cita: string | null = null
    for (const [p, d] of dichos) {
      let lo = false
      for (const f of ['llamada', 'chat', 'formulario'] as const) {
        const frase = d[f][id]
        if (!frase) continue
        lo = true
        fuentes[f]++
        cita ??= frase
      }
      ;(lo ? con : sin).push(p)
    }
    return { pregunta: null, texto: label, con, sin, fuentes, cita }
  })
}

function medir(candidatas: Candidata[], exito: (p: PersonaPerfil) => boolean) {
  const mas: (Senal & { p: number; con: PersonaPerfil[] })[] = []
  const menos: typeof mas = []
  for (const c of candidatas) {
    if (c.con.length < MINIMO_PERSONAS || c.sin.length < MINIMO_PERSONAS) continue
    const exitos = c.con.filter(exito).length
    const restoExitos = c.sin.filter(exito).length
    const p = pFisher(exitos, c.con.length, restoExitos, c.sin.length)
    if (p > P_PISTA) continue
    const pct = (exitos / c.con.length) * 100
    const restoPct = (restoExitos / c.sin.length) * 100
    ;(pct > restoPct ? mas : menos).push({
      pregunta: c.pregunta,
      texto: c.texto,
      personas: c.con.length,
      exitos,
      pct,
      restoPersonas: c.sin.length,
      restoExitos,
      restoPct,
      certeza: p <= P_CLARA ? 'clara' : 'pista',
      fuentes: c.fuentes,
      cita: c.cita,
      p,
      con: c.con,
    })
  }
  const orden = (xs: typeof mas) => xs.sort((a, b) => a.p - b.p).slice(0, MAX_SENALES)
  return { mas: orden(mas), menos: orden(menos) }
}

const publica = ({ p: _p, con: _con, ...s }: Senal & { p: number; con: PersonaPerfil[] }): Senal => s
const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null)

/** Lo que se sabe antes de la llamada. */
const conocidas = (personas: PersonaPerfil[]) => [
  ...candidatasDeRespuestas(personas, 'respuestas'),
  ...candidatasDeRespuestas(personas, 'contexto'),
]

const tiene = (p: PersonaPerfil, pregunta: string, texto: string) =>
  [...p.respuestas, ...p.contexto].some(
    (r) =>
      normalizar(r.pregunta) === normalizar(pregunta) &&
      opciones(r.respuesta).some((o) => normalizar(o) === normalizar(texto))
  )

export function informePerfiles(personas: PersonaPerfil[]): InformePerfiles {
  const conResultado = personas.filter((p) => p.asistio !== null)
  const asistieron = conResultado.filter((p) => p.asistio)
  const asistencia = medir(
    [...conocidas(conResultado), ...candidatasDichas(conResultado, false)],
    (p) => p.asistio === true
  )
  const compra = medir([...conocidas(asistieron), ...candidatasDichas(asistieron, true)], (p) => p.compro)

  // Solo con lo que se sabe de antemano: lo dicho en la llamada solo se conoce de quien ya asistió.
  const a = asistencia.mas.find((s) => s.pregunta !== null)
  const c = compra.mas.find((s) => s.pregunta !== null && s.pregunta !== a?.pregunta)
  let ambas: InformePerfiles['ambas'] = null
  if (a && c) {
    const juntos = a.con.filter((p) => tiene(p, c.pregunta!, c.texto))
    const vinieron = juntos.filter((p) => p.asistio)
    ambas = {
      rasgos: [a.texto, c.texto],
      personas: juntos.length,
      asisten: vinieron.length,
      compran: vinieron.filter((p) => p.compro).length,
    }
  }
  const noAsisten = conResultado.filter((p) => !p.asistio)
  const compran = asistieron.filter((p) => p.compro).length
  return {
    grupos: {
      compran,
      asistenSinComprar: asistieron.length - compran,
      noAsisten: noAsisten.length,
      noAsistenVariasCitas: noAsisten.filter((p) => p.faltas > 1).length,
    },
    asistencia: {
      base: conResultado.length,
      pct: pct(asistieron.length, conResultado.length),
      mas: asistencia.mas.map(publica),
      menos: asistencia.menos.map(publica),
    },
    compra: {
      base: asistieron.length,
      pct: pct(compran, asistieron.length),
      mas: compra.mas.map(publica),
      menos: compra.menos.map(publica),
    },
    ambas,
    cobertura: {
      personas: personas.length,
      formulario: personas.filter((p) => p.respuestas.length > 0).length,
      chat: personas.filter((p) => p.chat).length,
      llamada: personas.filter((p) => p.llamada).length,
    },
  }
}
