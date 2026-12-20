// DICCIONARIO DE ENTIDADES PUBLICITARIAS (puro): ID de Meta → nombre, siempre.
// No consulta nada: recibe filas ya leídas. Reglas que lo hacen fiable «pase lo que pase»:
//   1. Un ID NUNCA devuelve vacío: alias manual > nombre de Meta > último nombre histórico > etiqueta con
//      el ID visible. Un ID sin sincronizar se declara como tal (un hueco no es un cero ni un nombre inventado).
//   2. Nada de emparejar por nombre (los nombres se repiten): la jerarquía se sigue por IDs.
//   3. La clase consciencia/conversión la decide una persona si quiere; si no, una regla declarada.

export type NivelEntidad = 'campana' | 'conjunto' | 'anuncio' | 'creativo' | 'pagina' | 'contenido'
export type ClaseCampana = 'consciencia' | 'conversion'
export type OrigenNombre = 'alias' | 'meta' | 'historico' | 'sin_sincronizar' | 'sin_id'

export type EntidadMeta = {
  nivel: NivelEntidad
  external_id: string
  nombre: string
  alias_manual?: string | null
  campana_external_id?: string | null
  conjunto_external_id?: string | null
  creativo_external_id?: string | null
  estado?: string | null
  estado_efectivo?: string | null
  objetivo?: string | null
  clase?: ClaseCampana | null
  clase_origen?: 'inferida' | 'manual' | null
  url_tags?: string | null
  destino_url?: string | null
  tracking_ok?: boolean | null
}

export type NombreHistorico = {
  nivel: NivelEntidad
  external_id: string
  nombre: string
  visto_desde: string
  /** null = es el nombre vigente. */
  visto_hasta: string | null
}

export type NombreResuelto = {
  id: string | null
  nivel: NivelEntidad
  nombre: string
  origen: OrigenNombre
  /** false = el ID no está en el diccionario (aún no sincronizado o borrado antes de verlo). */
  sincronizado: boolean
}

const ETIQUETA_NIVEL: Record<NivelEntidad, string> = {
  campana: 'Campaña',
  conjunto: 'Conjunto',
  anuncio: 'Anuncio',
  creativo: 'Creativo',
  pagina: 'Página',
  contenido: 'Contenido',
}

/** Plantilla sin resolver (`{{ad.id}}`), literal vacío o nulo escrito como texto: no es un ID real. */
export function idInvalido(id: string | null | undefined): boolean {
  if (id == null) return true
  const t = String(id).trim().toLowerCase()
  if (!t) return true
  return /\{\{.*\}\}|%7b%7b|^(undefined|null|nan|0)$/.test(t)
}

const limpio = (s: string | null | undefined): string => (s ?? '').trim()

export type Diccionario = {
  resolver: (nivel: NivelEntidad, id: string | null | undefined) => NombreResuelto
  ruta: (anuncioId: string | null | undefined) => {
    anuncio: NombreResuelto
    conjunto: NombreResuelto
    campana: NombreResuelto
    creativo: NombreResuelto
  }
  entidad: (nivel: NivelEntidad, id: string) => EntidadMeta | undefined
  /** IDs que se pidieron y no estaban en el diccionario, para avisar en la salud del tracking. */
  noResueltos: () => { nivel: NivelEntidad; id: string }[]
}

export function crearDiccionario(entidades: EntidadMeta[], historial: NombreHistorico[] = []): Diccionario {
  const clave = (n: NivelEntidad, id: string) => `${n}:${id}`
  const porId = new Map<string, EntidadMeta>()
  for (const e of entidades) porId.set(clave(e.nivel, e.external_id), e)

  // Último nombre histórico por entidad: el vigente si lo hay, si no el de visto_hasta más reciente.
  const mejor = (a: NombreHistorico, b: NombreHistorico): NombreHistorico => {
    if (a.visto_hasta === null) return a
    if (b.visto_hasta === null) return b
    return a.visto_hasta >= b.visto_hasta ? a : b
  }
  const ultimoHistorico = new Map<string, NombreHistorico>()
  for (const h of historial) {
    const k = clave(h.nivel, h.external_id)
    const previo = ultimoHistorico.get(k)
    ultimoHistorico.set(k, previo ? mejor(previo, h) : h)
  }

  const pendientes = new Map<string, { nivel: NivelEntidad; id: string }>()

  const resolver = (nivel: NivelEntidad, id: string | null | undefined): NombreResuelto => {
    if (idInvalido(id)) {
      return {
        id: null,
        nivel,
        nombre: `${ETIQUETA_NIVEL[nivel]} sin identificar`,
        origen: 'sin_id',
        sincronizado: false,
      }
    }
    const idOk = String(id).trim()
    const e = porId.get(clave(nivel, idOk))
    if (e) {
      const alias = limpio(e.alias_manual)
      if (alias) return { id: idOk, nivel, nombre: alias, origen: 'alias', sincronizado: true }
      const nombre = limpio(e.nombre)
      if (nombre) return { id: idOk, nivel, nombre, origen: 'meta', sincronizado: true }
    }
    const h = ultimoHistorico.get(clave(nivel, idOk))
    if (h && limpio(h.nombre)) {
      return { id: idOk, nivel, nombre: limpio(h.nombre), origen: 'historico', sincronizado: !!e }
    }
    pendientes.set(clave(nivel, idOk), { nivel, id: idOk })
    return {
      id: idOk,
      nivel,
      nombre: `${ETIQUETA_NIVEL[nivel]} …${idOk.slice(-6)} (sin sincronizar)`,
      origen: 'sin_sincronizar',
      sincronizado: false,
    }
  }

  return {
    resolver,
    entidad: (nivel, id) => porId.get(clave(nivel, id)),
    ruta: (anuncioId) => {
      const ad = idInvalido(anuncioId) ? undefined : porId.get(clave('anuncio', String(anuncioId).trim()))
      return {
        anuncio: resolver('anuncio', anuncioId),
        conjunto: resolver('conjunto', ad?.conjunto_external_id),
        campana: resolver('campana', ad?.campana_external_id),
        creativo: resolver('creativo', ad?.creativo_external_id),
      }
    },
    noResueltos: () => [...pendientes.values()],
  }
}

// ───────────────────────── clase consciencia / conversión ─────────────────────────

/** Objetivos de Meta cuyo fin es alcance o visualización, no tráfico a una página. */
const OBJETIVOS_CONSCIENCIA = new Set(['OUTCOME_AWARENESS', 'BRAND_AWARENESS', 'REACH', 'VIDEO_VIEWS'])
/** Respaldo para objetivos ambiguos (p. ej. OUTCOME_ENGAGEMENT con ThruPlay): el nombre de la campaña. */
const PISTA_NOMBRE_CONSCIENCIA = /visualiz|alcance|awareness|brand/i

/** Regla declarada, no una verdad: la clase `manual` guardada en la app siempre gana a esta inferencia. */
export function inferirClase(objetivo: string | null | undefined, nombre: string | null | undefined): ClaseCampana {
  if (objetivo && OBJETIVOS_CONSCIENCIA.has(objetivo.toUpperCase())) return 'consciencia'
  if (nombre && PISTA_NOMBRE_CONSCIENCIA.test(nombre)) return 'consciencia'
  return 'conversion'
}

// ───────────────────────── parámetros de URL (url_tags) ─────────────────────────

export type ProblemaUrlTags =
  | 'sin_parametros'
  | 'sin_ad_id'
  | 'sin_adset_id'
  | 'sin_campaign_id'
  | 'utm_source_no_es_meta'
  | 'utm_content_es_nombre'

/**
 * Parámetros de URL que hay que pegar en cada anuncio (Ads Manager → Editar → Seguimiento → Parámetros de URL).
 * Van IDs y no nombres a propósito: los nombres cambian, se repiten y llevan emojis; el nombre se resuelve en la
 * app con este diccionario. `diagnosticoUrlTags(PARAMETROS_URL_RECOMENDADOS)` devuelve [] (lo comprueba un test).
 */
export const PARAMETROS_URL_RECOMENDADOS =
  'utm_source=meta&utm_medium=paid_social&utm_campaign={{campaign.id}}&utm_content={{ad.id}}&utm_term={{adset.id}}&ad_id={{ad.id}}&adset_id={{adset.id}}&campaign_id={{campaign.id}}'

const tieneMacro = (tags: string, clave: string, macro: string): boolean => {
  const t = tags.toLowerCase().replace(/%7b/g, '{').replace(/%7d/g, '}')
  return t.includes(`${clave}={{${macro}}}`)
}

/** Qué le falta a los parámetros de URL de un anuncio para que el ad_id llegue a la app. */
export function diagnosticoUrlTags(urlTags: string | null | undefined): ProblemaUrlTags[] {
  const tags = limpio(urlTags)
  if (!tags) return ['sin_parametros']
  const problemas: ProblemaUrlTags[] = []
  if (!tieneMacro(tags, 'ad_id', 'ad.id')) problemas.push('sin_ad_id')
  if (!tieneMacro(tags, 'adset_id', 'adset.id')) problemas.push('sin_adset_id')
  if (!tieneMacro(tags, 'campaign_id', 'campaign.id')) problemas.push('sin_campaign_id')
  const source = /(?:^|&)utm_source=([^&]*)/i.exec(tags)?.[1]?.toLowerCase()
  if (source !== undefined && !['meta', 'facebook', 'fb', 'instagram', 'ig'].includes(source)) {
    problemas.push('utm_source_no_es_meta')
  }
  if (/(?:^|&)utm_content=(?:\{\{|%7B%7B)ad\.name(?:\}\}|%7D%7D)/i.test(tags)) problemas.push('utm_content_es_nombre')
  return problemas
}

/**
 * true = lleva los tres IDs; false = le falta alguno o no tiene parámetros; null = no se pudo leer el creativo
 * (un hueco no es un false: no se acusa de mal configurado algo que no se ha visto).
 */
export function trackingOk(urlTags: string | null | undefined, creativoLeido: boolean): boolean | null {
  if (!creativoLeido) return null
  const p = diagnosticoUrlTags(urlTags)
  return (
    !p.includes('sin_parametros') &&
    !p.includes('sin_ad_id') &&
    !p.includes('sin_adset_id') &&
    !p.includes('sin_campaign_id')
  )
}

const TEXTO_PROBLEMA: Record<ProblemaUrlTags, string> = {
  sin_parametros: 'no tiene parámetros de URL',
  sin_ad_id: 'falta ad_id={{ad.id}}',
  sin_adset_id: 'falta adset_id={{adset.id}}',
  sin_campaign_id: 'falta campaign_id={{campaign.id}}',
  utm_source_no_es_meta: 'utm_source no es «meta» (suele llevar el ID de campaña)',
  utm_content_es_nombre: 'utm_content lleva el nombre del anuncio, que se repite',
}
export const textoProblemaUrlTags = (p: ProblemaUrlTags): string => TEXTO_PROBLEMA[p]

// ───────────────────────── de la respuesta de Meta a filas del diccionario ─────────────────────────

/** Lo que el sync de anuncios lee de Meta (campos opcionales: un campo ausente es «no leído», no «vacío»). */
export type AnuncioMeta = {
  id: string
  name: string
  status: string
  effective_status?: string
  adset_id?: string
  adset_name?: string
  campaign_id?: string
  campaign_name?: string
  objective?: string
  creative_id?: string
  creative_name?: string
  url_tags?: string
  destino_url?: string
}

export type FilaEntidad = EntidadMeta & { cuenta_id: string | null; ultima_vez: string }

/** Ruta sin query ni barra final (`https://x.com/vsl?a=1` → `x.com/vsl`) para el nivel `pagina`. */
export function paginaDeUrl(url: string | null | undefined): string | null {
  const u = limpio(url)
  if (!u) return null
  const sinProtocolo = u
    .replace(/^[a-z]+:\/\//i, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
  return sinProtocolo || null
}

export function filasDesdeAnuncios(anuncios: AnuncioMeta[], cuentaId: string | null, ahoraIso: string): FilaEntidad[] {
  const filas = new Map<string, FilaEntidad>()
  const poner = (f: FilaEntidad) => filas.set(`${f.nivel}:${f.external_id}`, f)
  for (const ad of anuncios) {
    if (idInvalido(ad.id)) continue
    const creativoLeido = ad.creative_id !== undefined
    const ok = trackingOk(ad.url_tags, creativoLeido)
    if (ad.campaign_id && !idInvalido(ad.campaign_id) && limpio(ad.campaign_name)) {
      poner({
        nivel: 'campana',
        external_id: ad.campaign_id,
        nombre: limpio(ad.campaign_name),
        cuenta_id: cuentaId,
        objetivo: ad.objective ?? null,
        ultima_vez: ahoraIso,
      })
    }
    if (ad.adset_id && !idInvalido(ad.adset_id) && limpio(ad.adset_name)) {
      poner({
        nivel: 'conjunto',
        external_id: ad.adset_id,
        nombre: limpio(ad.adset_name),
        cuenta_id: cuentaId,
        campana_external_id: ad.campaign_id ?? null,
        ultima_vez: ahoraIso,
      })
    }
    if (ad.creative_id && !idInvalido(ad.creative_id)) {
      poner({
        nivel: 'creativo',
        external_id: ad.creative_id,
        nombre: limpio(ad.creative_name) || `Creativo …${ad.creative_id.slice(-6)}`,
        cuenta_id: cuentaId,
        url_tags: ad.url_tags ?? null,
        destino_url: ad.destino_url ?? null,
        tracking_ok: ok,
        ultima_vez: ahoraIso,
      })
    }
    poner({
      nivel: 'anuncio',
      external_id: ad.id,
      nombre: limpio(ad.name) || `Anuncio …${ad.id.slice(-6)}`,
      cuenta_id: cuentaId,
      campana_external_id: ad.campaign_id ?? null,
      conjunto_external_id: ad.adset_id ?? null,
      creativo_external_id: ad.creative_id ?? null,
      estado: ad.status || null,
      estado_efectivo: ad.effective_status ?? null,
      url_tags: ad.url_tags ?? null,
      destino_url: ad.destino_url ?? null,
      tracking_ok: ok,
      ultima_vez: ahoraIso,
    })
    const pagina = paginaDeUrl(ad.destino_url)
    if (pagina) {
      poner({ nivel: 'pagina', external_id: pagina, nombre: pagina, cuenta_id: cuentaId, ultima_vez: ahoraIso })
    }
  }
  return [...filas.values()]
}

// ───────────────────────── auditoría: ¿qué anuncios aún no traen el ad_id? ─────────────────────────

export type AnuncioSinTracking = {
  id: string
  nombre: string
  conjunto: string
  campana: string
  estadoEfectivo: string | null
  /** Gasto de los últimos 90 días; null = sin dato (no es un 0). Ordena la lista: primero lo que más gasta. */
  gasto: number | null
  problemas: ProblemaUrlTags[]
}

export type AuditoriaDiccionario = {
  anuncios: number
  conTrackingOk: number
  sinTrackingOk: number
  /** No se pudo leer el creativo: no se cuenta ni como bien ni como mal. */
  sinLeer: number
  sinTracking: AnuncioSinTracking[]
  campanasPorClase: { consciencia: number; conversion: number; sinClase: number }
}

/** Estados efectivos en los que el anuncio no puede gastar ya: no hace falta avisar por ellos. */
const ESTADOS_INACTIVOS = new Set(['DELETED', 'ARCHIVED'])

export function auditarDiccionario(
  entidades: EntidadMeta[],
  historial: NombreHistorico[] = [],
  gastoPorAnuncio?: Map<string, number>
): AuditoriaDiccionario {
  const d = crearDiccionario(entidades, historial)
  const anuncios = entidades.filter(
    (e) => e.nivel === 'anuncio' && !ESTADOS_INACTIVOS.has(String(e.estado ?? '').toUpperCase())
  )
  const sinTracking: AnuncioSinTracking[] = []
  let ok = 0
  let sinLeer = 0
  for (const a of anuncios) {
    if (a.tracking_ok === true) ok += 1
    else if (a.tracking_ok == null) sinLeer += 1
    else {
      const r = d.ruta(a.external_id)
      sinTracking.push({
        id: a.external_id,
        nombre: r.anuncio.nombre,
        conjunto: r.conjunto.nombre,
        campana: r.campana.nombre,
        estadoEfectivo: a.estado_efectivo ?? null,
        gasto: gastoPorAnuncio?.has(a.external_id) ? (gastoPorAnuncio.get(a.external_id) as number) : null,
        problemas: diagnosticoUrlTags(a.url_tags),
      })
    }
  }
  // Primero lo que más gasta (los que importan); sin dato al final; a igualdad, por nombre para que sea estable.
  sinTracking.sort((x, y) => {
    if (x.gasto === null && y.gasto !== null) return 1
    if (y.gasto === null && x.gasto !== null) return -1
    return (y.gasto ?? 0) - (x.gasto ?? 0) || x.nombre.localeCompare(y.nombre)
  })
  const campanas = entidades.filter((e) => e.nivel === 'campana')
  return {
    anuncios: anuncios.length,
    conTrackingOk: ok,
    sinTrackingOk: sinTracking.length,
    sinLeer,
    sinTracking,
    campanasPorClase: {
      consciencia: campanas.filter((c) => c.clase === 'consciencia').length,
      conversion: campanas.filter((c) => c.clase === 'conversion').length,
      sinClase: campanas.filter((c) => !c.clase).length,
    },
  }
}

// ───────────────────────── respaldo del catálogo de atribución ─────────────────────────

export type AnuncioCatalogoDiccionario = {
  external_id: string
  campaign_external_id: string | null
  name: string
  adset_name: string | null
}

/**
 * Anuncios del diccionario con la forma del catálogo de atribución. Usa el nombre de META (`nombre`), no el alias:
 * el catálogo sirve para casar `utm_content` (que trae el nombre de Meta), y un alias lo rompería.
 */
export function anunciosParaCatalogo(anuncios: EntidadMeta[], conjuntos: EntidadMeta[]): AnuncioCatalogoDiccionario[] {
  const nombreConjunto = new Map(conjuntos.map((c) => [c.external_id, limpio(c.nombre)]))
  return anuncios
    .filter((a) => a.nivel === 'anuncio' && limpio(a.nombre))
    .map((a) => ({
      external_id: a.external_id,
      campaign_external_id: a.campana_external_id ?? null,
      name: limpio(a.nombre),
      adset_name: (a.conjunto_external_id ? nombreConjunto.get(a.conjunto_external_id) : undefined) || null,
    }))
}
