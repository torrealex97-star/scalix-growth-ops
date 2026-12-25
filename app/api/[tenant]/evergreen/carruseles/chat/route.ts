import { contextoPropio } from '@/lib/app-settings'
import { NextRequest, NextResponse } from 'next/server'
import { esUrlPublicaSegura } from '@/lib/security/safe-url'
import Anthropic from '@anthropic-ai/sdk'
import { getCarruselUser } from '@/lib/carruseles/auth'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getBrand, getProject, addSlide, updateSlide, deleteSlide, updateProject } from '@/lib/carruseles/store'
import { buildSystemPrompt, type BrandAsset } from '@/lib/carruseles/system-prompt'
import { estiloValido, type EstiloId, type OpcionesEstilo } from '@/lib/carruseles/estilos'
import { MAX_EJEMPLOS_ADJUNTOS } from '@/lib/carruseles/ejemplos'
import { leerEjemplos } from '@/lib/carruseles/ejemplos-store'
import { FUENTES_IG, LAYOUTS, leerSpec, renderHistoria, type Medio } from '@/lib/carruseles/historias/layouts'
import { BUCKET_CARRUSELES, tipoDeMedio } from '@/lib/carruseles/almacen'
import type { BrandConfig } from '@/lib/carruseles/types'
import { MAX_SLIDES } from '@/lib/carruseles/types'
import { getTenantConfigWithFallback, getTenantConfig } from '@/lib/config'
import {
  ejecutarBucleGenerico,
  elegirMotorImagen,
  elegirMotorTexto,
  MENSAJE_SIN_MOTOR,
  type Cfg,
} from '@/lib/carruseles/motor'
import { generarImagenIA, MAX_IMAGENES_POR_PETICION } from '@/lib/carruseles/imagenes'
import type { HerramientaGenerica } from '@/lib/ai/gemini'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = 'claude-sonnet-5'
const MAX_ITERATIONS = 16
// Límite de "reintentos" internos cuando el modelo deja de llamar tools sin haber
// terminado el número de slides pedido. Acotado para no consumir todas las MAX_ITERATIONS
// ni entrar en bucle infinito si el modelo se niega a seguir.
const MAX_AUTO_CONTINUES = 3
// Cuántas imágenes de referencia (las más recientes) y assets de marca se adjuntan como
// bloques de imagen reales en la petición.
const MAX_REFERENCE_IMAGES = 4
const MAX_BRAND_ASSET_IMAGES = 3

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'add_slide',
    description:
      'Añade una slide nueva al final del proyecto. El html es HTML a nivel de body (sin <html>/<head>/<body>).',
    input_schema: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'HTML completo de la slide (nivel body)' },
        notes: { type: 'string', description: 'Descripción corta de la slide' },
      },
      required: ['html'],
    },
  },
  {
    name: 'update_slide',
    description: 'Reemplaza el HTML de una slide existente por su id. Guarda la versión anterior para deshacer.',
    input_schema: {
      type: 'object',
      properties: {
        slideId: { type: 'string' },
        html: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['slideId', 'html'],
    },
  },
  {
    name: 'delete_slide',
    description: 'Elimina una slide por su id.',
    input_schema: {
      type: 'object',
      properties: { slideId: { type: 'string' } },
      required: ['slideId'],
    },
  },
  {
    name: 'set_caption',
    description: 'Guarda el pie de foto (caption) y los hashtags de Instagram del proyecto.',
    input_schema: {
      type: 'object',
      properties: {
        caption: { type: 'string' },
        hashtags: { type: 'array', items: { type: 'string' } },
      },
      required: ['caption'],
    },
  },
]

// HISTORIAS (9:16): la IA elige plantilla y texto; el código compone (lib/carruseles/historias/layouts.ts).
const PROPIEDADES_HISTORIA = {
  layout: { type: 'string', enum: [...LAYOUTS], description: 'Plantilla de la historia' },
  titulo: { type: 'string', description: 'Titular (máx ~8 palabras)' },
  acento: { type: 'string', description: 'Palabra o frase del titular que se resalta' },
  texto: { type: 'string', description: 'Texto de apoyo (máx ~25 palabras)' },
  items: {
    type: 'array',
    description: 'Para comparacion: hasta 2 recuadros',
    items: {
      type: 'object',
      properties: { icono: { type: 'string' }, titulo: { type: 'string' }, texto: { type: 'string' } },
      required: ['titulo'],
    },
  },
  sticker: {
    type: 'object',
    description: 'Para sticker',
    properties: {
      tipo: { type: 'string', enum: ['pregunta', 'escribe'] },
      cabecera: { type: 'string' },
      texto: { type: 'string' },
    },
    required: ['tipo'],
  },
  cifra: { type: 'string', description: 'Para cifra: el dato grande' },
  fecha: { type: 'boolean', description: 'Etiqueta de fecha (solo en la primera)' },
  ultima: { type: 'boolean', description: 'Historia de cierre (lleva el logo)' },
  foto: { type: 'integer', description: 'Número (desde 1) de la foto o vídeo de la lista' },
  foto2: { type: 'integer', description: 'Segunda foto, solo para partida' },
  fotoUrl: { type: 'string', description: 'URL devuelta por generate_image para usarla de fondo' },
  pedido: {
    type: 'object',
    description:
      'Para captura: el material REAL que hace falta (captura de pago, testimonio, resultado, foto de alumna). Si ya está subido (ver «Material real»), usa su misma clave; si no, la app lo pedirá.',
    properties: {
      clave: { type: 'string', description: 'Identificador corto, p. ej. pago-marta' },
      tipo: { type: 'string', enum: ['captura_pago', 'testimonio', 'resultado', 'alumna', 'otro'] },
      titulo: { type: 'string', description: 'Qué material es, p. ej. «Captura del pago de Marta»' },
    },
    required: ['clave', 'tipo'],
  },
  fondo: { type: 'string', enum: ['foto', 'liso'], description: 'liso = fondo de color de la marca sin foto' },
  fuente: { type: 'string', enum: [...FUENTES_IG], description: 'Tipografía del texto (como las de Instagram)' },
  fondoTexto: { type: 'string', enum: ['sin', 'solido', 'translucido'], description: 'Caja detrás del texto' },
  colorTexto: { type: 'string', enum: ['blanco', 'negro', 'marca'], description: 'Color de la caja de texto' },
}

const TOOL_ADD_STORY: Anthropic.Tool = {
  name: 'add_story',
  description:
    'Añade una historia al final usando una PLANTILLA. La app decide dónde va la foto, el velo oscuro, la fecha, el logo y los stickers; tú solo eliges plantilla y texto. No escribas HTML.',
  input_schema: { type: 'object', properties: PROPIEDADES_HISTORIA, required: ['layout'] },
}

const TOOL_UPDATE_STORY: Anthropic.Tool = {
  name: 'update_story',
  description: 'Rehace una historia existente (por su id) con una plantilla y texto nuevos.',
  input_schema: {
    type: 'object',
    properties: { slideId: { type: 'string' }, ...PROPIEDADES_HISTORIA },
    required: ['slideId', 'layout'],
  },
}

type ContextoHistorias = {
  brand: BrandConfig
  estilo: EstiloId
  media: Medio[]
  pedidos: Record<string, string>
  plataforma?: 'tiktok'
  hoy: Date
  total: number
}

// Herramienta de imágenes con IA: solo se ofrece si hay clave de Gemini u OpenAI.
const TOOL_IMAGEN: Anthropic.Tool = {
  name: 'generate_image',
  description:
    'Genera una imagen original con IA (Gemini/OpenAI) y devuelve su URL pública para usarla en el HTML de una slide (fondo o <img>). Escribe el prompt en inglés, concreto y visual, SIN pedir texto dentro de la imagen.',
  input_schema: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description: 'Descripción visual de la imagen (inglés recomendado, sin texto dentro).',
      },
    },
    required: ['prompt'],
  },
}

/** Mismas herramientas en formato neutro para Gemini y OpenAI. */
const aGenericas = (tools: Anthropic.Tool[]): HerramientaGenerica[] =>
  tools.map((t) => ({
    name: t.name,
    description: t.description ?? '',
    parameters: t.input_schema as HerramientaGenerica['parameters'],
  }))

type ContextoHerramientas = {
  cfg: Cfg
  tenantSlug: string
  formato: import('@/lib/carruseles/types').AspectRatio
  marca?: string
  estilo?: string[]
  imagenesGeneradas: { n: number }
  referencias: { mime: string; base64: string }[]
}

async function executeTool(
  tenantId: string,
  projectId: string,
  name: string,
  input: unknown,
  ctx?: ContextoHerramientas,
  hist?: ContextoHistorias
): Promise<string> {
  const b = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  try {
    if (name === 'generate_image') {
      if (!ctx) return 'ERROR: la generación de imágenes no está disponible.'
      if (ctx.imagenesGeneradas.n >= MAX_IMAGENES_POR_PETICION)
        return `ERROR: límite de ${MAX_IMAGENES_POR_PETICION} imágenes por petición alcanzado. Reutiliza las ya generadas.`
      const prompt = String(b.prompt || '').trim()
      if (prompt.length < 8) return 'ERROR: describe la imagen con más detalle (mínimo 8 caracteres).'
      ctx.imagenesGeneradas.n++
      const r = await generarImagenIA({
        cfg: ctx.cfg,
        tenantSlug: ctx.tenantSlug,
        prompt,
        formato: ctx.formato,
        marca: ctx.marca,
        estilo: ctx.estilo,
        referencias: ctx.referencias.slice(0, 3),
      })
      return `OK: imagen generada (${r.motor}). URL pública para usar en el HTML: ${r.url}`
    }
    if ((name === 'add_story' || name === 'update_story') && hist) {
      const r = leerSpec(b)
      if (!r.ok) return `ERROR: ${r.error}.`
      if (hist.plataforma === 'tiktok') r.spec.plataforma = 'tiktok'
      // Imagen generada con IA: solo se acepta una URL de nuestro propio almacén.
      let hctx = hist
      const permitido = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET_CARRUSELES}/`
      if (typeof b.fotoUrl === 'string' && b.fotoUrl.startsWith(permitido)) {
        hctx = { ...hist, media: [...hist.media, { url: b.fotoUrl, kind: 'image', name: 'imagen IA' }] }
        r.spec.foto = hctx.media.length
      }
      const actual = await getProject(tenantId, projectId)
      if (!actual) return 'ERROR: proyecto inexistente.'
      const notes = `${r.spec.layout}: ${r.spec.titulo ?? r.spec.texto ?? ''}`.slice(0, 120)
      if (name === 'add_story') {
        const html = renderHistoria(r.spec, { ...hctx, indice: actual.slides.length, total: 0 })
        const slide = await addSlide(tenantId, projectId, html, notes)
        if (!slide) return `ERROR: no se pudo añadir la historia (límite ${MAX_SLIDES} alcanzado).`
        return `OK: historia añadida con id ${slide.id}.`
      }
      const indice = Math.max(
        0,
        actual.slides.findIndex((x) => x.id === String(b.slideId))
      )
      const slide = await updateSlide(tenantId, projectId, String(b.slideId), {
        html: renderHistoria(r.spec, { ...hctx, indice }),
        notes,
      })
      return slide ? `OK: historia ${slide.id} actualizada.` : `ERROR: no existe la historia ${b.slideId}.`
    }
    if (name === 'add_slide') {
      const slide = await addSlide(tenantId, projectId, String(b.html || ''), String(b.notes || ''))
      if (!slide) return `ERROR: no se pudo añadir la slide (límite ${MAX_SLIDES} alcanzado o proyecto inexistente).`
      return `OK: slide añadida con id ${slide.id}.`
    }
    if (name === 'update_slide') {
      const slide = await updateSlide(tenantId, projectId, String(b.slideId), {
        html: b.html !== undefined ? String(b.html) : undefined,
        notes: b.notes !== undefined ? String(b.notes) : undefined,
      })
      if (!slide) return `ERROR: no existe la slide ${b.slideId}.`
      return `OK: slide ${slide.id} actualizada.`
    }
    if (name === 'delete_slide') {
      const ok = await deleteSlide(tenantId, projectId, String(b.slideId))
      return ok ? `OK: slide ${b.slideId} eliminada.` : `ERROR: no existe la slide ${b.slideId}.`
    }
    if (name === 'set_caption') {
      await updateProject(tenantId, projectId, {
        caption: String(b.caption || ''),
        hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : [],
      })
      return `OK: caption y hashtags guardados.`
    }
    return `ERROR: herramienta desconocida ${name}.`
  } catch (e) {
    return `ERROR: ${(e as Error).message}`
  }
}

const SUPPORTED_IMAGE_TYPES: Array<'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]

interface FetchedImage {
  block: Anthropic.ImageBlockParam | null
  warning: string | null
}

// Descarga una imagen (referencia o asset de marca) y la convierte en un bloque de imagen
// para el mensaje del usuario. En vez de descartarla en silencio cuando falla, devuelve un
// aviso legible para poder informar al usuario (SVG no soportado por el modelo, >4MB, etc).
async function fetchImageBlock(url: string, name: string): Promise<FetchedImage> {
  // El servidor solo descarga URLs públicas por https: una URL guardada que apunte a localhost o a la
  // red interna convertiría esta función en un puente hacia ella (SSRF).
  if (!esUrlPublicaSegura(url))
    return { block: null, warning: `"${name}" no es una URL pública https y no se descarga.` }
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!res.ok) return { block: null, warning: `No se pudo descargar "${name}" (${res.status}).` }
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('svg')) {
      return {
        block: null,
        warning: `"${name}" es SVG: la IA no puede verlo como imagen (usa PNG/JPEG/WEBP para referencias visuales).`,
      }
    }
    const media = SUPPORTED_IMAGE_TYPES.find((m) => ct.includes(m))
    if (!media) return { block: null, warning: `"${name}" tiene un formato no soportado (${ct || 'desconocido'}).` }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 4 * 1024 * 1024) {
      return { block: null, warning: `"${name}" pesa más de 4MB: no se pudo adjuntar a la IA (redúcela de tamaño).` }
    }
    return {
      block: { type: 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } },
      warning: null,
    }
  } catch (e) {
    return { block: null, warning: `Error al descargar "${name}": ${(e as Error).message}` }
  }
}

// Extrae, si el usuario lo indicó explícitamente, el número de slides solicitado
// (ej. "carrusel de 6 slides", "hazme 4 diapositivas"). Null si no hay número claro.
function extractRequestedSlideCount(message: string): number | null {
  const m = message.match(/(\d{1,2})\s*(slides?|diapositivas?|di?ap?os?itivas?|im[aá]genes?|p[aá]ginas?)/i)
  if (!m) return null
  const n = parseInt(m[1], 10)
  if (!Number.isFinite(n) || n <= 0 || n > MAX_SLIDES) return null
  return n
}

function parseBrandAssets(raw: string | undefined): BrandAsset[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((a) => a && typeof a.url === 'string')
      .map((a) => ({ url: a.url, name: typeof a.name === 'string' ? a.name : 'asset' }))
  } catch {
    return []
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  const user = await getCarruselUser()
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  // Clave de ESTA subcuenta, en una instantánea. `ensureConfig` la volcaba en process.env, que es
  // global al proceso y no se limpia: la siguiente petición de OTRA subcuenta atendida por la misma
  // lambda generaba con la clave —y a cuenta— de la primera.
  const cfg = await getTenantConfigWithFallback(t.tenantId, true)
  // Cualquiera de las claves de IA de la subcuenta basta (Anthropic, Gemini u OpenAI): antes, sin la de Anthropic no se
  // creaba ningún carrusel.
  const motor = elegirMotorTexto(cfg)
  if (!motor) return NextResponse.json({ error: MENSAJE_SIN_MOTOR }, { status: 503 })
  const imagenesIA = elegirMotorImagen(cfg) !== null
  const anthropicKey = cfg.ANTHROPIC_API_KEY ?? ''

  const body = await req.json().catch(() => ({}))
  const message: string = typeof body.message === 'string' ? body.message : ''
  const projectId: string = typeof body.projectId === 'string' ? body.projectId : ''
  const history: Array<{ role: string; content: string }> = Array.isArray(body.history) ? body.history : []

  if (!message.trim() || message.length > 10000)
    return NextResponse.json({ error: 'Mensaje inválido' }, { status: 400 })

  const project = await getProject(t.tenantId, projectId)
  if (!project) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 })

  const brand = await getBrand(t.tenantId)
  // Contexto de negocio y assets de ESTA subcuenta, SIN relevo a `process.env`: `cfg` (con relevo) mezcla
  // las variables globales del servidor, y el negocio de una subcuenta acabaría escrito en las de otra.
  const propia = await getTenantConfig(t.tenantId, true)
  const brandAssets = parseBrandAssets(propia.IG_BRAND_ASSETS)
  // Estilo y uso de las fotos elegidos en el panel; un valor desconocido cae al estilo por defecto.
  const opciones: OpcionesEstilo = {
    estilo: estiloValido(body.estilo, project.aspectRatio === '9:16'),
    // Historias: siempre con las fotos detrás. Carruseles: solo si se pide (o el estilo «Con foto»).
    fotosDeFondo: body.fotosDeFondo === true || project.aspectRatio === '9:16' || body.estilo === 'foto',
  }
  // Ejemplos propios del tenant (sus historias/carruseles): guía de estilo + algunos adjuntos como imagen. Los flyers no.
  const tipoEjemplo = project.aspectRatio === '9:16' ? 'historias' : 'carrusel'
  const ejemplosTenant = project.kind === 'flyer' ? null : await leerEjemplos(t.tenantId).catch(() => null)
  // Las imágenes de ejemplo solo se envían en la primera generación: en cada retoque suman latencia y coste sin aportar.
  const adjuntarEjemplos = project.slides.length === 0
  const ejemplosAdjuntos = (ejemplosTenant?.ejemplos ?? [])
    .filter((e) => e.tipo === tipoEjemplo)
    .slice(-MAX_EJEMPLOS_ADJUNTOS)
  const guiaEstilo = ejemplosTenant?.guia[tipoEjemplo]
    ? { texto: ejemplosTenant.guia[tipoEjemplo], adjuntas: adjuntarEjemplos ? ejemplosAdjuntos.length : 0 }
    : undefined
  const system = buildSystemPrompt(
    brand,
    project,
    (await contextoPropio(t.tenantId)) || propia.IG_BUSINESS_CONTEXT,
    brandAssets,
    imagenesIA,
    new Date(),
    opciones,
    guiaEstilo
  )
  const client = new Anthropic({ apiKey: anthropicKey || 'sin-clave' })
  const esHistorias = project.aspectRatio === '9:16' && project.kind !== 'flyer'
  const herramientasBase = esHistorias
    ? [TOOL_ADD_STORY, TOOL_UPDATE_STORY, ...TOOLS.filter((x) => x.name === 'delete_slide' || x.name === 'set_caption')]
    : TOOLS
  const toolsActivas = imagenesIA ? [...herramientasBase, TOOL_IMAGEN] : herramientasBase
  const ctxHistorias: ContextoHistorias | undefined = esHistorias
    ? {
        brand,
        estilo: opciones.estilo,
        media: project.referenceImages
          .filter((r) => !r.pedido)
          .map((r) => ({ url: r.url, name: r.name, kind: tipoDeMedio(r.url) })),
        plataforma: body.plataforma === 'tiktok' ? ('tiktok' as const) : undefined,
        pedidos: Object.fromEntries(
          project.referenceImages.filter((r) => r.pedido).map((r) => [r.pedido as string, r.url])
        ),
        hoy: new Date(),
        total: 0,
      }
    : undefined

  // Construye el historial (solo texto) + mensaje actual con imágenes de referencia/marca.
  const messages: Anthropic.MessageParam[] = []
  for (const h of history.slice(-12)) {
    if ((h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim()) {
      messages.push({ role: h.role, content: h.content })
    }
  }

  const imageWarnings: string[] = []
  const userBlocks: Anthropic.ContentBlockParam[] = [{ type: 'text', text: message }]

  // Las N referencias MÁS RECIENTES (no las primeras) para que una imagen recién subida
  // siempre se adjunte de verdad, aunque ya hubiera otras referencias antes.
  const recentRefs = project.referenceImages.filter((r) => tipoDeMedio(r.url) === 'image').slice(-MAX_REFERENCE_IMAGES)
  for (const ref of recentRefs) {
    const { block, warning } = await fetchImageBlock(ref.url, ref.name)
    if (block) userBlocks.push(block)
    if (warning) imageWarnings.push(warning)
  }

  for (const ej of guiaEstilo && adjuntarEjemplos ? ejemplosAdjuntos : []) {
    const { block, warning } = await fetchImageBlock(ej.url, ej.name)
    if (block) userBlocks.push(block)
    if (warning) imageWarnings.push(warning)
  }

  const recentAssets = brandAssets.slice(0, MAX_BRAND_ASSET_IMAGES)
  for (const asset of recentAssets) {
    const { block, warning } = await fetchImageBlock(asset.url, asset.name)
    if (block) userBlocks.push(block)
    if (warning) imageWarnings.push(warning)
  }

  messages.push({ role: 'user', content: userBlocks })

  // Número objetivo de slides si el usuario lo pidió explícitamente. Si el proyecto ya
  // tenía slides (edición/continuación), se interpreta como "añade N más"; si partía de
  // cero, se interpreta como el total del carrusel.
  const requested = extractRequestedSlideCount(message)
  const baselineCount = project.slides.length
  const targetSlideCount = requested != null ? baselineCount + requested : null

  // Contexto de las herramientas (generación de imágenes): formato del proyecto, marca y referencias ya descargadas.
  const referenciasNeutras = userBlocks
    .filter((b): b is Anthropic.ImageBlockParam => b.type === 'image' && b.source.type === 'base64')
    .map((b) => ({
      mime: (b.source as { media_type: string }).media_type,
      base64: (b.source as { data: string }).data,
    }))
  const ctxHerramientas: ContextoHerramientas | undefined = imagenesIA
    ? {
        cfg,
        tenantSlug: tenant,
        formato: project.aspectRatio,
        marca: brand.name || undefined,
        estilo: brand.styleKeywords,
        imagenesGeneradas: { n: 0 },
        referencias: referenciasNeutras,
      }
    : undefined

  const encoder = new TextEncoder()

  // ── Gemini / OpenAI: mismo trabajo, bucle de herramientas propio (sin streaming; acotado por tiempo) ──
  if (motor !== 'anthropic') {
    const flujo = new ReadableStream({
      async start(controller) {
        const send = (obj: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
          } catch {
            /* cerrado */
          }
        }
        for (const w of imageWarnings) send({ type: 'warning', warning: w })
        try {
          const r = await ejecutarBucleGenerico({
            motor,
            cfg,
            system,
            historial: messages
              .filter((m) => typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
              .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content as string })),
            textoUsuario: message,
            imagenes: referenciasNeutras,
            tools: aGenericas(toolsActivas),
            ejecutar: (nombre, args) => executeTool(t.tenantId, projectId, nombre, args, ctxHerramientas, ctxHistorias),
            continuar: async () => {
              if (targetSlideCount == null) return null
              const actual = await getProject(t.tenantId, projectId)
              const n = actual?.slides.length ?? 0
              return n < targetSlideCount
                ? `Todavía te faltan slides: llevas ${n} de ${targetSlideCount} pedidas. Continúa AHORA llamando a ${esHistorias ? 'add_story' : 'add_slide'} para las que faltan (la última debe ser el CTA). No expliques nada, solo usa las tools.`
                : null
            },
            onTexto: (texto) => send({ type: 'token', text: texto }),
            onCambio: () => send({ type: 'refresh' }),
          })
          if (r.truncado)
            send({
              type: 'warning',
              warning:
                'Se alcanzó el tiempo máximo de generación. Pídeme que continúe para terminar las slides que falten.',
            })
          send({ type: 'done' })
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Error inesperado de la IA'
          console.error('[carruseles/chat] error:', msg)
          send({ type: 'error', error: msg })
          send({ type: 'done' })
        } finally {
          try {
            controller.close()
          } catch {
            /* cerrado */
          }
        }
      },
    })
    return new Response(flujo, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    })
  }
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
        } catch {
          /* closed */
        }
      }

      for (const w of imageWarnings) send({ type: 'warning', warning: w })

      let autoContinues = 0

      try {
        for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
          let final: Anthropic.Message
          try {
            const ms = client.messages.stream({
              model: MODEL,
              max_tokens: 16000,
              // Sonnet 5 activa "adaptive thinking" por defecto y devuelve bloques
              // thinking con texto vacío (display "omitted"). Al reenviar esos bloques
              // en la siguiente vuelta del loop, la API responde 400
              // "each thinking block must contain thinking". Este generador no usa
              // thinking, así que lo desactivamos explícitamente.
              //
              // El SDK instalado (0.36.3) es previo al parámetro `thinking`; se añade por
              // fuera de su tipo en vez de silenciar todo el objeto con `any`.
              thinking: { type: 'disabled' },
              system,
              tools: toolsActivas,
              messages,
            } as Anthropic.MessageStreamParams & { thinking: { type: 'disabled' } })
            ms.on('text', (t: string) => send({ type: 'token', text: t }))
            final = await ms.finalMessage()
          } catch (apiErr) {
            throw enrichApiError(apiErr)
          }

          messages.push({ role: 'assistant', content: final.content })

          const toolUses = final.content.filter(
            (b: Anthropic.ContentBlock): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
          )

          if (toolUses.length === 0) {
            // El modelo dejó de llamar tools. Si aún faltan slides respecto al número
            // pedido explícitamente, empújalo a continuar (acotado para no bucle infinito).
            if (targetSlideCount != null && autoContinues < MAX_AUTO_CONTINUES) {
              const current = await getProject(t.tenantId, projectId)
              const currentCount = current?.slides.length ?? 0
              if (currentCount < targetSlideCount) {
                autoContinues++
                messages.push({
                  role: 'user',
                  content: `Todavía te faltan slides: llevas ${currentCount} de ${targetSlideCount} pedidas. Continúa AHORA llamando a ${esHistorias ? 'add_story' : 'add_slide'} para las que faltan (la última debe ser el CTA). No expliques nada, solo usa las tools.`,
                })
                continue
              }
            }
            break
          }

          const results: Anthropic.ToolResultBlockParam[] = []
          for (const tu of toolUses) {
            const out = await executeTool(t.tenantId, projectId, tu.name, tu.input, ctxHerramientas, ctxHistorias)
            send({ type: 'refresh' }) // el cliente refresca el proyecto tras cada cambio
            results.push({ type: 'tool_result', tool_use_id: tu.id, content: out })
          }
          messages.push({ role: 'user', content: results })
        }
        send({ type: 'done' })
      } catch (e) {
        const { message: msg, detail } = describeError(e)
        console.error('[carruseles/chat] error:', detail)
        send({ type: 'error', error: msg })
        send({ type: 'done' })
      } finally {
        try {
          controller.close()
        } catch {
          /* closed */
        }
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}

/** Forma laxa de un error del SDK de Anthropic: distintas rutas anidan `error` un nivel más u otro. */
interface AnthropicLikeError {
  status?: number
  type?: string
  message?: string
  error?: { type?: string; message?: string; error?: { type?: string; message?: string } }
  __anthropic?: { status?: number; apiType?: string; apiMessage?: string; raw: unknown }
}

// Envuelve un error del SDK de Anthropic conservando el status/type/message reales
// (en vez de perderlos al convertir a Error genérico), para poder diagnosticarlo.
function enrichApiError(e: unknown): Error {
  const err = e as AnthropicLikeError
  const status = err?.status
  const apiType = err?.error?.error?.type || err?.error?.type
  const apiMessage = err?.error?.error?.message || err?.error?.message || err?.message
  const wrapped = new Error(apiMessage || 'Error desconocido de la API de Anthropic') as Error & {
    __anthropic?: AnthropicLikeError['__anthropic']
  }
  wrapped.__anthropic = { status, apiType, apiMessage, raw: err?.error ?? err }
  return wrapped
}

// Construye un mensaje de error legible para el usuario y un detalle completo para logs,
// exponiendo el campo/type exacto que rechazó la API cuando está disponible.
function describeError(e: unknown): { message: string; detail: unknown } {
  const err = e as AnthropicLikeError
  const enriched = err?.__anthropic
  if (enriched) {
    const parts = [enriched.apiType, enriched.status ? `HTTP ${enriched.status}` : null, enriched.apiMessage]
      .filter(Boolean)
      .join(' · ')
    return { message: parts || 'Error de la API de Anthropic', detail: enriched.raw }
  }
  const status = err?.status
  const apiType = err?.error?.error?.type || err?.error?.type || err?.type
  const apiMessage = err?.error?.error?.message || err?.error?.message || err?.message
  const parts = [apiType, status ? `HTTP ${status}` : null, apiMessage].filter(Boolean).join(' · ')
  return { message: parts || (err instanceof Error ? err.message : 'Error inesperado'), detail: err?.error ?? err }
}
