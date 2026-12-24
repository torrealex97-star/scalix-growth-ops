// Dominio de la BÚSQUEDA DE COLABORACIONES (prospección de colaboradores y partners).
//
// Piezas puras y testables: vocabulario, validación de la búsqueda y normalización de lo que
// devuelve un actor de Apify. Nada de red ni de Supabase aquí.

export const PLATAFORMAS_COLAB = [
  'youtube',
  'instagram',
  'tiktok',
  'linkedin',
  'google_maps',
  'podcast',
  'empleo',
  'web',
] as const
export type PlataformaColab = (typeof PLATAFORMAS_COLAB)[number]

export const PLATAFORMA_LABEL: Record<PlataformaColab, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  google_maps: 'Google Maps',
  podcast: 'Podcast',
  empleo: 'Empleo',
  web: 'Web / Directorios',
}

export const TIPOS_COLABORADOR = [
  'influencer',
  'b2b',
  'podcast',
  'canal_youtube',
  'empresa_local',
  'trabajador',
  'afiliado',
  'otro',
] as const
export type TipoColaborador = (typeof TIPOS_COLABORADOR)[number]

export const TIPO_LABEL: Record<TipoColaborador, string> = {
  influencer: 'Influencer / creadora',
  b2b: 'Empresa B2B / partner',
  podcast: 'Podcast',
  canal_youtube: 'Canal de YouTube',
  empresa_local: 'Empresa local',
  trabajador: 'Trabajador / candidato',
  afiliado: 'Afiliado / embajador',
  otro: 'Otro',
}

export const ESTADOS_PROSPECTO = [
  'nuevo',
  'cualificado',
  'contactado',
  'respondido',
  'reunion',
  'ganado',
  'descartado',
] as const
export type EstadoProspecto = (typeof ESTADOS_PROSPECTO)[number]

export const ESTADO_PROSPECTO_LABEL: Record<EstadoProspecto, string> = {
  nuevo: 'Por escribir',
  cualificado: 'Encaja · por escribir',
  contactado: 'Escrita',
  respondido: 'Responde',
  reunion: 'Reunión',
  ganado: 'Entró',
  descartado: 'Descartada',
}

export const CANALES_CONTACTO = ['email', 'instagram', 'tiktok', 'linkedin', 'whatsapp', 'telefono', 'otro'] as const
export type CanalContacto = (typeof CANALES_CONTACTO)[number]

export const CANAL_CONTACTO_LABEL: Record<CanalContacto, string> = {
  email: 'Email',
  instagram: 'Instagram DM',
  tiktok: 'TikTok DM',
  linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp',
  telefono: 'Teléfono',
  otro: 'Otro',
}

export function esCanalContacto(v: unknown): v is CanalContacto {
  return (CANALES_CONTACTO as readonly string[]).includes(String(v))
}

export function enlaceWhatsapp(telefono: string | null | undefined): string | null {
  if (!telefono) return null
  const digitos = telefono.replace(/[^0-9]/g, '').replace(/^00/, '')
  if (digitos.length < 7) return null
  return `https://wa.me/${digitos}`
}

/** Mensaje base editable para contactar por email o DM. No inventa oferta ni condiciones. */
export function mensajeContactoColaborador(prospecto: {
  nombre: string
  nicho?: string | null
  plataforma: string
}): string {
  const nombre = prospecto.nombre.trim().split(/\s+/)[0] || 'hola'
  const plataforma = PLATAFORMA_LABEL[prospecto.plataforma as PlataformaColab] ?? prospecto.plataforma
  const nicho = prospecto.nicho?.trim()
  const interes = nicho ? `sobre ${nicho}` : 'sobre tu contenido'
  return [
    `Hola ${nombre}:`,
    '',
    `Vi tu perfil de ${plataforma} y me gustó tu enfoque ${interes}. Estamos buscando colaboradores para un proyecto y creo que puedes encajar.`,
    '',
    '¿Te abriría la puerta a hablar unos minutos esta semana?',
    '',
    'Un saludo,',
    '[Tu nombre]',
  ].join('\n')
}

export const LIMITES_COLAB = {
  resultadosMin: 5,
  resultadosMax: 100,
  resultadosDefault: 25,
  maxConcurrentes: 2,
  maxProspectosListado: 200,
} as const

export function esPlataformaColab(v: unknown): v is PlataformaColab {
  return (PLATAFORMAS_COLAB as readonly string[]).includes(String(v))
}

export function esTipoColaborador(v: unknown): v is TipoColaborador {
  return (TIPOS_COLABORADOR as readonly string[]).includes(String(v))
}

export function esEstadoProspecto(v: unknown): v is EstadoProspecto {
  return (ESTADOS_PROSPECTO as readonly string[]).includes(String(v))
}

export type BusquedaColaborador = {
  tipo: TipoColaborador
  plataforma: PlataformaColab
  palabrasClave: string
  nicho: string
  cargo: string
  pais: string
  ciudad: string
  idioma: string
  seguidoresMin: number | null
  seguidoresMax: number | null
  limite: number
}

export type ResultadoValidacion<T> = { ok: true; data: T } | { ok: false; error: string }

function texto(valor: unknown, max: number): string {
  if (typeof valor !== 'string') return ''
  return valor.trim().replace(/\s+/g, ' ').slice(0, max)
}

function enteroNoNegativo(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null
  const n = typeof valor === 'number' ? valor : Number.parseInt(String(valor), 10)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.min(Math.floor(n), 1_000_000_000)
}

export function validarBusquedaColaborador(raw: unknown): ResultadoValidacion<BusquedaColaborador> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Introduce los datos de la búsqueda' }
  const r = raw as Record<string, unknown>
  if (!esTipoColaborador(r.tipo)) return { ok: false, error: 'Elige un tipo de colaborador válido' }
  if (!esPlataformaColab(r.plataforma)) return { ok: false, error: 'Elige una plataforma válida' }
  const palabrasClave = texto(r.palabrasClave, 200)
  if (palabrasClave.length < 2) return { ok: false, error: 'Escribe al menos una palabra clave o tema' }
  const seguidoresMin = enteroNoNegativo(r.seguidoresMin)
  const seguidoresMax = enteroNoNegativo(r.seguidoresMax)
  if (seguidoresMin !== null && seguidoresMax !== null && seguidoresMin > seguidoresMax) {
    return { ok: false, error: 'El mínimo de seguidores no puede superar al máximo' }
  }
  const limitePedido = enteroNoNegativo(r.limite)
  const limite =
    limitePedido === null
      ? LIMITES_COLAB.resultadosDefault
      : Math.min(LIMITES_COLAB.resultadosMax, Math.max(LIMITES_COLAB.resultadosMin, limitePedido))
  return {
    ok: true,
    data: {
      tipo: r.tipo,
      plataforma: r.plataforma,
      palabrasClave,
      nicho: texto(r.nicho, 120),
      cargo: texto(r.cargo, 120),
      pais: texto(r.pais, 80),
      ciudad: texto(r.ciudad, 80),
      idioma: texto(r.idioma, 20),
      seguidoresMin,
      seguidoresMax,
      limite,
    },
  }
}

export type ContextoNormalizacion = {
  plataforma: PlataformaColab
  tipo: TipoColaborador
}

export type ProspectoNormalizado = {
  nombre: string
  handle: string | null
  urlPerfil: string | null
  email: string | null
  telefono: string | null
  seguidores: number | null
  nicho: string | null
  pais: string | null
  ciudad: string | null
  bio: string | null
  emailOrigen: 'perfil' | 'bio' | 'web' | null
  dedupeKey: string
  metadata: Record<string, unknown> | null
}

const CLAVES_BUSQUEDA: Record<PlataformaColab, string> = {
  youtube: 'site:youtube.com',
  instagram: 'site:instagram.com',
  tiktok: 'site:tiktok.com',
  linkedin: 'site:linkedin.com/in',
  google_maps: '',
  podcast: 'site:podcasts.apple.com OR site:open.spotify.com OR site:youtube.com podcast',
  empleo: 'site:linkedin.com/jobs',
  web: '',
}

/** Construye una consulta legible para la plataforma; el tipo de colaborador orienta el verbo. */
export function consultaDeBusqueda(busqueda: BusquedaColaborador): string {
  const base = [busqueda.palabrasClave, busqueda.nicho, busqueda.cargo].filter(Boolean).join(' ')
  const matiz =
    busqueda.tipo === 'trabajador'
      ? 'freelance disponible'
      : busqueda.tipo === 'b2b'
        ? 'empresa colaboración'
        : busqueda.tipo === 'podcast'
          ? 'podcast entrevista'
          : ''
  return [base, matiz].filter(Boolean).join(' ').trim()
}

export function consultaWebDeBusqueda(busqueda: BusquedaColaborador): string {
  const filtro = CLAVES_BUSQUEDA[busqueda.plataforma]
  return [filtro, consultaDeBusqueda(busqueda), busqueda.pais].filter(Boolean).join(' ').trim()
}

function primerValor(item: Record<string, unknown>, claves: string[]): unknown {
  for (const clave of claves) {
    const v = item[clave]
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

function primerTexto(item: Record<string, unknown>, claves: string[], max: number): string | null {
  const v = primerValor(item, claves)
  if (typeof v === 'string') {
    const t = texto(v, max)
    return t || null
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v).slice(0, max)
  if (Array.isArray(v)) {
    for (const x of v) {
      if (typeof x === 'string') {
        const t = texto(x, max)
        if (t) return t
      }
    }
  }
  return null
}

export function parseSeguidores(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.floor(v)
  if (typeof v !== 'string') return null
  const limpio = v.trim().toLowerCase().replace(/\s+/g, '').replace(',', '.')
  const m = limpio.match(/^([0-9]+(?:\.[0-9]+)?)(k|m|mil|millones)?/)
  if (!m) return null
  const n = Number.parseFloat(m[1])
  if (!Number.isFinite(n) || n < 0) return null
  const mult = m[2] === 'k' || m[2] === 'mil' ? 1_000 : m[2] === 'm' || m[2] === 'millones' ? 1_000_000 : 1
  return Math.floor(n * mult)
}

function urlValida(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  if (!/^https?:\/\//i.test(t)) return null
  try {
    const u = new URL(t)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.toString().slice(0, 2000)
  } catch {
    return null
  }
}

function limpiarHandle(v: string | null): string | null {
  if (!v) return null
  const h = v
    .trim()
    .replace(/^https?:\/\/[^/]+\/@?/i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '')
    .toLowerCase()
  return h && h.length <= 200 ? h : null
}

function emailDeTexto(v: string | null): string | null {
  if (!v) return null
  const m = v.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)
  if (!m) return null
  const email = m[0].trim().toLowerCase()
  return email.length <= 320 ? email : null
}

/** Aplana respuestas de buscadores (Google Search trae `searchResults`/`organicResults` anidados). */
export function expandirItemsApify(items: unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    let anidado = false
    for (const clave of ['searchResults', 'organicResults', 'results']) {
      const lista = item[clave]
      if (!Array.isArray(lista)) continue
      anidado = true
      for (const r of lista) {
        if (!r || typeof r !== 'object') continue
        const fila = r as Record<string, unknown>
        out.push({
          ...fila,
          _consulta:
            (typeof item.searchQuery === 'string' && item.searchQuery) ||
            (typeof item.query === 'string' && item.query) ||
            null,
        })
      }
    }
    if (!anidado) out.push(item)
  }
  return out
}

export function normalizarProspecto(raw: unknown, ctx: ContextoNormalizacion): ProspectoNormalizado | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>

  const handle = limpiarHandle(
    primerTexto(
      item,
      [
        'username',
        'userName',
        'user_name',
        'handle',
        'screenName',
        'channelHandle',
        'publicIdentifier',
        'ownerUsername',
      ],
      200
    )
  )
  const nombre =
    primerTexto(
      item,
      [
        'fullName',
        'full_name',
        'displayName',
        'display_name',
        'channelName',
        'companyName',
        'company_name',
        'title',
        'name',
        'nombre',
      ],
      300
    ) ||
    handle ||
    null
  if (!nombre) return null

  const clavesUrl =
    ctx.plataforma === 'empleo'
      ? ['companyUrl', 'companyLink', 'organizationUrl', 'link', 'url', 'profileUrl', 'profile_url']
      : ['profileUrl', 'profile_url', 'url', 'link', 'webUrl', 'profileLink', 'channelUrl', 'inputUrl', 'companyUrl']
  const urlPerfil =
    urlValida(primerValor(item, clavesUrl)) || urlValida(primerValor(item, ['website', 'canonicalUrl'])) || null

  const bio = primerTexto(item, ['biography', 'bio', 'description', 'about', 'headline', 'summary', 'snippet'], 2000)
  const emailExplicito = emailDeTexto(
    primerTexto(item, ['businessEmail', 'contactEmail', 'publicEmail', 'email'], 320) ?? null
  )
  const email = emailExplicito ?? emailDeTexto(bio)
  const emailOrigen: ProspectoNormalizado['emailOrigen'] = emailExplicito ? 'perfil' : email ? 'bio' : null

  const telefono = primerTexto(item, ['phoneNumber', 'phone', 'phoneUnformatted', 'contactPhone', 'telefono'], 80)
  const seguidoresRaw = primerValor(item, [
    'followersCount',
    'followers_count',
    'followers',
    'followerCount',
    'followersNumber',
    'subscribers',
    'subscribersCount',
    'subscriberCount',
  ])
  const seguidores = parseSeguidores(seguidoresRaw)
  const nicho = primerTexto(item, ['category', 'categories', 'niche', 'industry', 'businessCategory', 'vertical'], 300)
  const pais = primerTexto(item, ['country', 'countryName', 'countryCode', 'pais'], 120)
  const direccion = primerTexto(item, ['city', 'address', 'neighborhood', 'location', 'ubicacion'], 120)
  const ciudad = direccion ? direccion.slice(0, 120) : null

  const externalId = primerTexto(item, ['id', 'externalId', 'profileId', 'placeId', 'cid', 'jobId'], 200)
  const origenDedupe = externalId || urlPerfil || handle || email
  if (!origenDedupe) return null
  const dedupeKey = `${ctx.plataforma}:${origenDedupe}`.toLowerCase().replace(/\s+/g, '').slice(0, 500)

  const extra: Record<string, unknown> = {}
  const cargo = primerTexto(item, ['jobTitle', 'position', 'role', 'occupation'], 200)
  if (cargo) extra.cargo = cargo
  const empresa = primerTexto(item, ['company', 'organization', 'employer'], 200)
  if (empresa) extra.empresa = empresa
  const consulta = primerTexto(item, ['_consulta'], 200)
  if (consulta) extra.consulta = consulta
  const rating = primerValor(item, ['totalScore', 'rating'])
  if (typeof rating === 'number' && Number.isFinite(rating)) extra.valoracion = rating
  if (typeof direccion === 'string' && direccion !== ciudad) extra.direccion = direccion

  return {
    nombre,
    handle,
    urlPerfil,
    email,
    telefono,
    seguidores,
    nicho,
    pais,
    ciudad,
    bio,
    emailOrigen,
    dedupeKey,
    metadata: Object.keys(extra).length ? extra : null,
  }
}
