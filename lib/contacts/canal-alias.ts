// ALIAS DE CANAL (puro): «ig», «IG», «Instagram» e «insta» son el MISMO canal. Sin normalizar, el modelo de
// último/primer toque los cuenta como fuentes distintas y reparte entre ellas agendas y ventas de un solo canal.
//
// Solo se unifican alias INEQUÍVOCOS de redes sociales. Cualquier otro valor (campañas, dominios, «linktr.ee»,
// «meta_ads») se deja tal cual: no se inventa equivalencia entre cosas que pueden no serlo.

const ALIAS: Record<string, string> = {
  ig: 'instagram',
  insta: 'instagram',
  instagram: 'instagram',
  fb: 'facebook',
  face: 'facebook',
  facebook: 'facebook',
  tk: 'tiktok',
  tiktok: 'tiktok',
  yt: 'youtube',
  youtube: 'youtube',
}

/** Canal canónico si el valor es un alias conocido; en otro caso, el valor original sin tocar. */
export function normalizarCanal<T extends string | null | undefined>(valor: T): T | string {
  if (typeof valor !== 'string') return valor
  const clave = valor.trim().toLowerCase()
  return ALIAS[clave] ?? valor
}

// ORIGEN DE REGISTRO ≠ CANAL DE ADQUISICIÓN.
//
// `contact_attributions.source` guarda por qué vía se CREÓ la fila (typeform, calendly, la importación de
// GHL…). Eso no dice nada de cómo llegó la persona: mientras se pintaba como fuente, todo lead de Meta
// salía como «typeform» y todo lead de una colaboradora como «tiktok». Estas etiquetas se descartan al
// elegir canal y se usa el toque (utm_source), que es la evidencia de adquisición.
const ORIGENES_DE_REGISTRO = new Set([
  'ghl',
  'ghl_import',
  'typeform',
  'calendly',
  'crm',
  'crm_ui',
  'crm ui',
  'forms',
  'formularios',
  'manual',
  'alta manual',
  'webhook',
  'import',
  'importacion',
  'api',
])

/** ¿Este valor es un origen de registro (quién creó la fila) y no un canal de adquisición? */
export function esOrigenDeRegistro(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && ORIGENES_DE_REGISTRO.has(valor.trim().toLowerCase())
}

// Meta entrega el ID de campaña cuando el enlace usa `{{campaign.id}}`: 12+ dígitos, la misma forma que
// reconoce `lib/appointments/lead-origin.ts`. Un número no es un nombre de canal, pero sí es tráfico de pago.
const ID_NUMERICO_META = /^\d{12,}$/

/** ¿El valor es el ID numérico de una campaña/anuncio de Meta, servido como utm_source? */
export function esIdMetaEnFuente(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && ID_NUMERICO_META.test(valor.trim())
}

/**
 * Etiqueta de canal para las tablas por fuente: unifica alias («IG» → «instagram») y traduce el ID
 * numérico de campaña de Meta a «Meta Ads». Cadena vacía si no hay valor.
 */
export function etiquetaDeCanal(valor: string | null | undefined): string {
  const limpio = (valor ?? '').trim()
  if (!limpio) return ''
  if (ID_NUMERICO_META.test(limpio)) return 'Meta Ads'
  return normalizarCanal(limpio) as string
}
