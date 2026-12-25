import Anthropic from '@anthropic-ai/sdk'
import { completeText, type TextRequest } from '@/lib/ai/provider'
import { groqVision } from '@/lib/ai/groq'
import {
  resumirHabla,
  transcripcionTemporizada,
  type MedicionAudio,
  type MedicionVisual,
} from '@/lib/social/reel-style'

// Tareas de alto nivel de IA. Todo lo que es TEXTO pasa por lib/ai/provider (cadena de relevo:
// DeepSeek → Anthropic → Groq). La excepción es leer facturas, que necesita VISIÓN para imágenes:
// tiene su propia cadena de capacidades (Anthropic nativo → Groq visión → texto del PDF en el
// camino de texto) y una regla dura: a un modelo de texto JAMÁS se le manda una imagen, porque la
// respondería inventada sobre un archivo que no ha visto.
// maxRetries alto porque Anthropic devuelve "overloaded_error" (529) con cierta frecuencia en picos
// de carga; el default del SDK (2) no siempre aguanta hasta que se libera capacidad.
function anthropic(apiKey: string | undefined) {
  return new Anthropic({ apiKey, maxRetries: 1, timeout: 45_000 })
}

const MODEL_FAST = 'claude-haiku-4-5-20251001'

/**
 * Configuración de IA de la subcuenta. Se pasa desde la ruta, que es quien sabe de qué subcuenta es
 * la petición. Si no se pasa, se usa el entorno global — que es lo que hacía todo esto antes.
 */
export type AiEnv = Record<string, string | undefined>

// Extrae el primer bloque JSON del texto devuelto por el modelo.
function parseJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fenced ? fenced[1] : text
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error('La IA no devolvió JSON válido')
  return JSON.parse(raw.slice(start, end + 1)) as T
}

export type InvoiceExtract = {
  concept: string | null
  amount: number | null
  currency: string | null // ISO 4217 detectado en la factura (EUR, USD, GBP...)
  vat: number | null
  category: 'publicidad' | 'sueldos' | 'comisiones' | 'herramientas' | 'eventos' | 'cogs' | 'otros' | null
  counterparty: string | null
  invoice_number: string | null
  invoice_due_date: string | null // YYYY-MM-DD
  counterparty_tax_id: string | null // NIF/CIF/VAT ID del emisor
  counterparty_address: string | null
  counterparty_bank_account: string | null // IBAN/cuenta del EMISOR: no es una cuenta propia ni prueba de pago
  counterparty_bank_name: string | null
  expense_date: string | null // YYYY-MM-DD
  suggested_person: string | null // nombre del miembro del equipo si aparece
  confidence: number // 0-1
}

// Lee una factura (imagen o PDF en base64) y extrae los campos del gasto, con el motor con más
// capacidad que tenga la subcuenta conectada.
export async function extractInvoice(
  base64: string,
  mediaType: string,
  teamNames: string[] = [],
  /** Configuración de IA de la subcuenta: de ahí salen las claves con las que se factura. */
  env?: AiEnv,
  /** Inyectable para pruebas: extractor de texto de PDF (por defecto lib/ai/pdf.ts, con unpdf). */
  deps?: { extraerTextoPdf?: (buf: Buffer) => Promise<string> }
): Promise<InvoiceExtract> {
  const isPdf = mediaType === 'application/pdf'

  const system = `Eres un contable que extrae datos de facturas.
Devuelve SOLO un objeto JSON con estas claves exactas:
{"concept": string, "amount": number, "currency": string, "vat": number|null, "category": one of ["publicidad","sueldos","comisiones","herramientas","eventos","cogs","otros"], "counterparty": string (quien emite/cobra), "invoice_number": string|null, "invoice_due_date": "YYYY-MM-DD"|null, "counterparty_tax_id": string|null (NIF/CIF/VAT del emisor), "counterparty_address": string|null, "counterparty_bank_account": string|null (IBAN/cuenta bancaria DEL EMISOR impresa en la factura), "counterparty_bank_name": string|null (banco del emisor), "expense_date": "YYYY-MM-DD", "suggested_person": string|null, "confidence": number 0-1}
- amount = importe TOTAL de la factura tal cual aparece impreso (con IVA incluido si lo hay), SIN convertir de moneda.
- currency = código ISO 4217 de 3 letras de la moneda en la que está expresado el importe (p.ej. "EUR", "USD", "GBP"). Dedúcelo del símbolo ($, €, £), del texto (USD, dólares, dollars) o del país del emisor. Si no hay ninguna pista, usa "EUR".
- Categoriza según el proveedor/concepto (ads=publicidad, software/SaaS=herramientas, nóminas=sueldos, etc.).
- invoice_number = número de factura impreso. invoice_due_date = fecha de vencimiento impresa. counterparty_tax_id = NIF/CIF/VAT number del emisor. counterparty_address = dirección fiscal del emisor. counterparty_bank_account = la cuenta bancaria DEL EMISOR (para pagarle), NO una cuenta propia. counterparty_bank_name = nombre del banco del emisor.
- NO demuestra que el pago se haya realizado: la factura no es un justificante de pago. No extraigas datos de la cuenta propia desde la que se pagó ni fechas/referencias de pago: no están en la factura.
- Si en la factura aparece el nombre de un miembro del equipo de esta lista, ponlo en suggested_person; si no, null. Equipo: ${teamNames.join(', ') || '(desconocido)'}.
- Usa punto decimal. No inventes datos: si algo no aparece, usa null.`

  // 1. Anthropic: visión nativa — lee imágenes y PDFs directamente. La mejor calidad disponible.
  const anthropicKey = env?.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_API_KEY?.trim()
  if (anthropicKey) {
    const source = isPdf
      ? { type: 'base64' as const, media_type: 'application/pdf' as const, data: base64 }
      : { type: 'base64' as const, media_type: mediaType as 'image/png' | 'image/jpeg' | 'image/webp', data: base64 }
    const msg = await anthropic(anthropicKey).messages.create({
      model: MODEL_FAST,
      max_tokens: 700,
      system,
      messages: [
        {
          role: 'user',
          content: [
            { type: isPdf ? 'document' : 'image', source } as never,
            { type: 'text', text: 'Extrae los datos de esta factura en JSON.' },
          ],
        },
      ],
    })
    const text = msg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('')
    return parseJson<InvoiceExtract>(text)
  }

  // 2. Groq visión: imágenes. Un PDF no entra por aquí — los de texto sí pueden leerlo (paso 3).
  if (!isPdf && env?.GROQ_API_KEY?.trim()) {
    const { text } = await groqVision({
      system,
      user: 'Extrae los datos de esta factura en JSON.',
      base64,
      mediaType,
      maxTokens: 700,
      apiKey: env.GROQ_API_KEY,
    })
    return parseJson<InvoiceExtract>(text)
  }

  // 3. PDF sin ningún motor de visión: el texto del documento sirve para CUALQUIER motor de texto
  // (DeepSeek incluido). Un escaneo sin capa de texto no contiene nada legible de verdad: no se
  // inventa, se pide imagen.
  if (isPdf) {
    const extraer = deps?.extraerTextoPdf ?? (await import('@/lib/ai/pdf')).extraerTextoPdf
    const textoFactura = await extraer(Buffer.from(base64, 'base64'))
    if (!textoFactura.trim()) {
      throw new Error(
        'El PDF no tiene capa de texto (parece un escaneo). Sube una foto o imagen de la factura, o conecta Anthropic en Ajustes › Integraciones para que la lea con visión.'
      )
    }
    const { text } = await completeText(
      {
        system,
        user: `Factura:\n"""\n${textoFactura.slice(0, 60000)}\n"""\n\nExtrae los datos de esta factura en JSON.`,
        maxTokens: 700,
        smart: false,
      },
      env
    )
    return parseJson<InvoiceExtract>(text)
  }

  // 4. Imagen sin ningún motor con visión conectado: una factura que nadie ha visto no se adivina,
  // y devolver campos inventados sería peor que el error.
  throw new Error(
    'Para leer facturas en imagen hace falta un motor con visión: conecta Anthropic o Groq en Ajustes › Integraciones, o sube la factura en PDF (se lee con cualquier motor).'
  )
}

// Toma el texto de un contrato pegado y le inserta las variables {{...}} donde
// corresponda, para no tener que escribirlas a mano. Devuelve el mismo texto con
// las variables sustituidas.
const CONTRACT_VARS = [
  'empresa',
  'cif',
  'empresa_direccion',
  'representante',
  'nombre',
  'email',
  'telefono',
  'rol',
  'fecha',
  'fijo',
  'dni',
  'direccion',
  'codigo_postal',
  'ciudad',
]
export async function contractVariablesFromText(text: string, env?: AiEnv): Promise<string> {
  const system = `Eres un asistente que prepara PLANTILLAS de contrato para una empresa.
Recibes el texto de un contrato y debes SUSTITUIR los datos concretos por variables entre dobles llaves, para reutilizar la plantilla con distintas personas.
Usa EXACTAMENTE estas variables (no inventes otras):
- {{empresa}} razón social · {{cif}} · {{empresa_direccion}} · {{representante}}
- {{nombre}} del colaborador · {{email}} · {{telefono}} · {{rol}} · {{fecha}} de alta · {{fijo}} retribución fija
- {{dni}} · {{direccion}} · {{codigo_postal}} · {{ciudad}} (datos que rellenará el firmante)
Reglas:
- Sustituye nombres propios de personas por {{nombre}}, DNIs por {{dni}}, direcciones por {{direccion}}, la empresa por {{empresa}}, CIF por {{cif}}, fechas de alta por {{fecha}}, importes de sueldo fijo por {{fijo}}, el puesto/rol por {{rol}}.
- NO toques cláusulas ni el sentido del texto. Conserva saltos de línea y estructura.
- Si un dato no aparece, no lo fuerces.
- NO añadas la sección de condiciones económicas ni firmas (se generan aparte).
Devuelve SOLO el texto resultante, sin explicaciones ni comillas de código.`

  const completion = await completeText({ system, user: text.slice(0, 40000), maxTokens: 4000, smart: true }, env)
  let out = completion.text.trim()
  // Quita posibles fences de código
  out = out
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```$/i, '')
    .trim()
  // Sanea variables no reconocidas hacia el conjunto permitido no es necesario; se dejan tal cual.
  void CONTRACT_VARS
  return out
}

type CallTask = { title: string; description?: string }
export type CallAnalysis = {
  call_score: number // 1-10 calidad de la llamada del comercial
  lead_score: number // 1-10 temperatura/calidad del lead
  suggested_stage: string // etapa del pipeline sugerida
  summary: string
  objections: string[]
  next_steps: string[]
  tasks: CallTask[] // tareas accionables para quien llevó la llamada
}

// Analiza la transcripción de una llamada y devuelve valoración + etapa + tareas.
export async function analyzeCall(
  transcript: string,
  context?: { leadName?: string; product?: string },
  env?: AiEnv
): Promise<CallAnalysis> {
  const system = `Eres un sales coach experto en alto ticket.
Analizas la transcripción de una llamada de ventas y devuelves SOLO un objeto JSON:
{"call_score": number 1-10, "lead_score": number 1-10, "suggested_stage": one of ["Nuevo","Contactado","Cita agendada","Presentado/Demo","Oferta hecha","Depósito","Cerrado ganado","Seguimiento","Perdido/No cualifica"], "summary": string (3-4 frases en español), "objections": string[], "next_steps": string[], "tasks": [{"title": string, "description": string}]}
- call_score valora la ejecución del comercial (descubrimiento, manejo de objeciones, cierre).
- lead_score valora encaje/urgencia/presupuesto del lead.
- suggested_stage = dónde queda el lead tras esta llamada.
- tasks = acciones concretas de seguimiento para el comercial (2-5), en español.
No inventes; si la transcripción es pobre, refléjalo en los scores.`

  const user = `${context?.leadName ? `Lead: ${context.leadName}\n` : ''}${context?.product ? `Producto: ${context.product}\n` : ''}Transcripción:\n"""${transcript.slice(0, 60000)}"""`

  const { text } = await completeText({ system, user, maxTokens: 1500, smart: true }, env)
  return parseJson<CallAnalysis>(text)
}

// ── Instagram orgánico ───────────────────────────────────────────────────────

export type ReelAnalysis = {
  hook: string // el gancho de los primeros 3 segundos
  estructura: string // cómo está construido el guión
  tema: string // de qué va, en 1 frase
  por_que_funciona: string // hipótesis de por qué rinde bien
  tags: string[] // temáticas/formato para agrupar contenido similar
  // ── Desde nov-26 (inspirado en Visual Style Builder): estructura anclada a tiempos y reglas para
  // replicar. Opcionales: los análisis guardados antes no los tienen y la UI lo tolera.
  beats?: { desde: number; hasta: number; tipo: string; resumen: string }[]
  angulo?: string // ángulo primario (skill marketing §1)
  nivel_conciencia?: string // Unaware … Most-Aware (skill marketing §2)
  impulso?: string // impulso LF8 que activa el hook (skill marketing §2)
  reglas?: string[] // instrucciones para escribir un guión NUEVO con esta estructura
  /** Medición del audio (Whisper por palabra). La escribe el servidor, nunca la IA. */
  medicion?: MedicionAudio | null
  /** Medición de los píxeles (navegador). La escribe la ruta de estilo, nunca la IA. */
  estilo_visual?: MedicionVisual | null
}

// Analiza la transcripción de un reel y explica QUÉ lo hace funcionar.
export async function analyzeReel(
  transcript: string,
  context?: { caption?: string; views?: number; saves?: number; engagement?: number },
  env?: AiEnv,
  medicion?: MedicionAudio | null
): Promise<ReelAnalysis> {
  // Con timestamps por palabra el análisis deja de ser una opinión sobre texto plano: el hook es lo
  // que se DICE en 0-3 s (medido) y cada beat lleva su segundo real.
  const resumen = medicion ? resumirHabla(medicion) : null
  const temporizada = medicion ? transcripcionTemporizada(medicion.palabras) : ''
  const system = `Eres un estratega de contenido viral en Instagram para un creador de nicho de IA/negocio.
Analizas la transcripción de un reel y devuelves SOLO un objeto JSON:
{"hook": string (el gancho de los primeros 3s${resumen?.textoHook ? ', usa LITERALMENTE lo medido en 0-3 s' : ', literal o parafraseado'}), "estructura": string (cómo está montado el guión: hook→desarrollo→CTA, listicle, storytelling, etc.), "tema": string (de qué va en 1 frase), "por_que_funciona": string (hipótesis concreta de por qué retiene/genera guardados/comparte, en 2-3 frases), "tags": string[] (3-6 etiquetas de temática y formato para agrupar contenido parecido), "beats": [{"desde": number (segundos), "hasta": number, "tipo": "hook"|"contexto"|"problema"|"giro"|"mecanismo"|"prueba"|"lista"|"cta", "resumen": string (máx 12 palabras)}] (de 3 a 8 beats, contiguos, cubriendo el vídeo${temporizada ? '; usa los segundos de la transcripción temporizada, NO los inventes' : '; si no hay tiempos, estímalos por proporción de texto'}), "angulo": string (ángulo primario: resultado, mecanismo, enemigo común, prueba social, historia o contraintuitivo), "nivel_conciencia": "Unaware"|"Problem-Aware"|"Solution-Aware"|"Product-Aware"|"Most-Aware", "impulso": string (impulso LF8 que activa el hook: supervivencia, confort, estatus, libertad del miedo, cuidado de los suyos, aprobación social…), "reglas": string[] (3-5 instrucciones imperativas para escribir un guión NUEVO con esta misma estructura sin copiar el contenido; concretas, con segundos cuando aplique)}
Responde en español. Sé concreto y accionable; nada de generalidades.`
  const metrics = context
    ? `Métricas: ${context.views ?? '?'} views, ${context.saves ?? '?'} guardados, ${context.engagement ?? '?'}% engagement.\n`
    : ''
  const medido = resumen
    ? `Medido en el audio (no lo contradigas): duración ${resumen.duracion.toFixed(1)} s; la voz entra en ${resumen.arranque.toFixed(1)} s; dicho en 0-3 s: "${resumen.textoHook}"; ${resumen.ppm.toFixed(0)} palabras/minuto; ${resumen.pausas} pausas ≥0,6 s${resumen.cta != null ? `; CTA verbal en ${resumen.cta.toFixed(1)} s` : ''}.\n`
    : ''
  const cuerpo = temporizada
    ? `Transcripción temporizada:\n"""${temporizada.slice(0, 20000)}"""`
    : `Transcripción del reel:\n"""${transcript.slice(0, 20000)}"""`
  const user = `${context?.caption ? `Caption: ${context.caption}\n` : ''}${metrics}${medido}${cuerpo}`

  const { text } = await completeText({ system, user, maxTokens: 1600, smart: true }, env)
  const analysis = parseJson<ReelAnalysis>(text)
  // La medición la firma el servidor: se adjunta DESPUÉS de parsear para que la IA no pueda
  // sobrescribirla, y los beats se recortan a la duración real.
  if (medicion) {
    analysis.medicion = medicion
    if (resumen?.textoHook && !analysis.hook) analysis.hook = resumen.textoHook
  } else delete analysis.medicion
  if (Array.isArray(analysis.beats)) {
    const tope = resumen?.duracion ?? Infinity
    analysis.beats = analysis.beats
      .map((b) => ({ ...b, desde: Number(b.desde), hasta: Math.min(Number(b.hasta), tope) }))
      .filter((b) => Number.isFinite(b.desde) && Number.isFinite(b.hasta) && b.hasta > b.desde && b.tipo)
      .slice(0, 10)
  } else delete analysis.beats
  delete analysis.estilo_visual
  return analysis
}

export type ScriptDraft = {
  title: string // título/idea corta del nuevo reel
  hook: string // gancho de los primeros 3s (mantiene el del original)
  script: string // guión completo listo para grabar (con pausas/beats)
  caption: string // caption sugerido con CTA
  notes: string // por qué esta versión debería rendir igual o mejor
  cta_used?: string // código del CTA usado (AGENCIA/INFO/NEGOCIO/CLIENTES/VIDEO/CLASE)
  testimonio_used?: string // nombre del caso de éxito citado, si se pidió prueba social
}

// Genera un guión NUEVO a partir de uno que ya funcionó: MANTIENE el hook y la
// primera parte del original y, a partir de ahí, redirige hacia nuestro modelo de
// negocio cerrando con UNO de nuestros 6 CTAs.
export async function generateScript(
  reference: { transcript?: string; caption?: string; analysis?: ReelAnalysis | null },
  instruction?: string,
  opts?: {
    businessContext?: string
    ctasBlock?: string
    forcedCta?: string
    styleBlock?: string
    /** Prueba social opcional: caso de éxito a mencionar dentro del guión. */
    testimonioBlock?: string
    /** Gancho ya elegido: se respeta palabra por palabra y no hay reel de referencia. */
    gancho?: string
    /** Vídeo largo: guion por bloques en vez de 30-70 s. */
    largo?: boolean
  },
  env?: AiEnv
): Promise<ScriptDraft> {
  const system = `Eres el guionista de vídeos de la marca, tono directo y con autoridad, español de España.

${
  opts?.gancho
    ? `Tu tarea: escribir el guión que sigue a un GANCHO ya elegido, con esta estructura OBLIGATORIA:
1) EMPIEZA con el gancho PALABRA POR PALABRA. No lo cambies.
2) CUMPLE enseguida lo que promete: una sola idea, concreta y útil, que lleve de forma natural a lo que vende el negocio según el CONTEXTO DE NEGOCIO.`
    : `Tu tarea: a partir de la TRANSCRIPCIÓN de un reel de referencia que ya funcionó, escribir un guión NUEVO siguiendo esta estructura OBLIGATORIA:
1) CONSERVA LO QUE LO HIZO FUNCIONAR: el mecanismo del hook (la pregunta que abre, el contraste, la tensión, el ritmo) y el orden de las partes. Escríbelo con palabras NUEVAS, para la persona del CONTEXTO DE NEGOCIO y un problema suyo. No copies frases del original.
2) DESARROLLA la misma estructura con un tema del negocio, de modo que lleve de forma natural a lo que vende. Que tenga sentido para quien nunca vio el original.`
}
3) CIERRA con una sola llamada a la acción: ${opts?.forcedCta ? 'la que se te da abajo, con su palabra clave exacta si la tiene' : 'invita a comentar la palabra clave del CTA que mejor encaje con el tema y con la persona a la que se dirige'}.
4) NO INVENTES: ni cifras, ni casos, ni resultados, ni servicios que no estén en lo que se te da. Si hace falta un dato, escribe [dato] para que lo rellene la persona.

${opts?.businessContext ? `CONTEXTO DE NEGOCIO:\n${opts.businessContext}\n` : ''}
${opts?.ctasBlock && !opts.forcedCta ? `CTAs DISPONIBLES (usa la palabra clave EXACTA entre comillas al cerrar):\n${opts.ctasBlock}\n` : ''}
${opts?.forcedCta ? `LLAMADA A LA ACCIÓN A USAR: "${opts.forcedCta}".\n` : ''}
${opts?.styleBlock ? `ESTILO A RESPETAR SIEMPRE:\n${opts.styleBlock}\n` : ''}
${opts?.testimonioBlock ? `${opts.testimonioBlock}\n` : ''}
Devuelves SOLO un objeto JSON:
{"title": string (título corto de la idea), "hook": string (los primeros 3s, ${opts?.gancho ? 'el gancho dado sin cambiarlo' : 'mismo mecanismo que el original, con palabras nuevas'}), "script": string (lo que se dice DESPUÉS del hook, sin repetirlo; ${opts?.largo ? 'vídeo de 6-10 min: de 4 a 6 bloques separados por una línea en blanco, cada uno con las frases clave que hay que decir' : 'guión completo para grabar con beats/pausas marcadas, 30-70s'}, con el puente al negocio y el CTA al final), "caption": string (caption con el CTA), "notes": string (breve: por qué el puente funciona), "cta_used": string (código del CTA usado)${opts?.testimonioBlock ? ', "testimonio_used": string (nombre del caso de éxito mencionado en el guión)' : ''}}
Responde en español.`
  const ref = `${opts?.gancho ? `GANCHO ELEGIDO: "${opts.gancho}"\n` : ''}${reference.analysis ? `Análisis del original: ${JSON.stringify(reference.analysis)}\n` : ''}${reference.caption ? `Caption original: ${reference.caption}\n` : ''}${reference.transcript ? `Transcripción original:\n"""${reference.transcript.slice(0, 12000)}"""\n` : ''}${instruction ? `\nInstrucción concreta del creador para ESTE guión: ${instruction}` : ''}`

  const { text } = await completeText(
    {
      system,
      user: ref || 'Genera un guión sobre el problema principal del cliente ideal descrito en el contexto de negocio.',
      maxTokens: opts?.largo ? 4000 : 2000,
      smart: true,
    },
    env
  )
  return parseJson<ScriptDraft>(text)
}

/**
 * Cinco aperturas para un tema, cada una con un ángulo distinto. Criterios de la skill de hooks de Scalix: interrumpe,
 * dice de qué va y qué se gana, abre una pregunta y no la responde, y no promete nada que el vídeo no pueda cumplir.
 */
export async function generarHooks(
  p: { tema: string; largo: boolean; businessContext: string; styleBlock?: string; queFunciono: string[] },
  env?: AiEnv
): Promise<string[]> {
  const system = `Escribes la primera frase de vídeos en español de España, para decirla a cámara.

CONTEXTO DE NEGOCIO:
${p.businessContext}
${p.styleBlock ? `\nESTILO A RESPETAR:\n${p.styleBlock}\n` : ''}
REGLAS:
- Cinco hooks sobre el tema, cada uno con un ángulo DISTINTO: error que comete, dato o cifra, pregunta que se hace, creencia que rompes, historia.
- Entre 9 y 24 palabras${p.largo ? ' (vídeo largo: puede llevar una segunda frase corta)' : ''}, lenguaje hablado, una sola idea.
- Se entiende de qué va y qué gana quien se queda, pero NO des la respuesta.
- Háblale de tú a la persona concreta del contexto. Nada de saludos, «hoy te traigo» ni adjetivos vacíos.
- NO inventes cifras, casos ni resultados: usa solo los del tema o del contexto; si el ángulo pide un dato que no tienes, escribe [dato].
Devuelves SOLO un objeto JSON: {"hooks": string[5]}`
  const user = `TEMA:\n"""${p.tema}"""${
    p.queFunciono.length
      ? `\n\nAperturas de esta cuenta con más visualizaciones (referencia de tono, no las copies):\n${p.queFunciono.map((x) => `- ${x}`).join('\n')}`
      : ''
  }`
  const { text } = await completeText({ system, user, maxTokens: 900, smart: true }, env)
  const { hooks } = parseJson<{ hooks?: unknown }>(text)
  const lineas = Array.isArray(hooks) ? hooks.filter((h): h is string => typeof h === 'string' && !!h.trim()) : []
  if (!lineas.length) throw new Error('La IA no devolvió ningún hook. Vuelve a intentarlo.')
  return lineas.slice(0, 5).map((h) => h.replace(/\s+/g, ' ').trim())
}
