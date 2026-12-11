// ALIAS DE CANAL (puro): «ig», «IG», «Instagram» e «insta» son el MISMO canal. Sin normalizar, el modelo de
// último/primer toque los cuenta como fuentes distintas y reparte entre ellas agendas y ventas de un solo canal.
//
// Solo se unifican alias INEQUÍVOCOS de redes sociales. Cualquier otro valor (campañas, dominios, «linktr.ee»,
// «meta_ads») se deja tal cual: no se inventa equivalencia entre cosas que pueden no serlo.

/**
 * Texto ÚNICO del hueco «no hay canal» en la pantalla de Atribución: barras, tablas, cobertura y el
 * embudo por fuente lo leen de aquí. Antes convivían «Directo/Sin UTM» y «Directo / Sin atribuir»
 * para lo mismo, y el lector tenía que adivinar si eran dos cosas distintas. No se traduce ni se
 * normaliza: es el nombre declarado del hueco, no un canal.
 */
export const SIN_CANAL = 'Directo/Sin UTM'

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

// Etiquetas de los valores EN INGLÉS que quedan en `source`/`utm_source` (GHL los escribe así cuando
// no sabe más: «Direct traffic», «Referral», «Organic Search», «Social media»). NO son origen de
// registro —son tráfico real— pero pintados en crudo parecen canales distintos de «direct» o de
// «meta_ads». Se traducen para que una sola barra sume el mismo canal; no se inventa equivalencia
// entre canales distintos. Solo aparecen valores medidos en producción.
const ETIQUETAS: Record<string, string> = {
  direct: 'Directo',
  'direct traffic': 'Directo',
  referral: 'Referido',
  'organic search': 'Búsqueda orgánica',
  'social media': 'Social',
  meta_ads: 'Meta Ads',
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
//
// La lista está medida en producción (10-dic-2026, subcuenta Women Digital Closer): no lleva valores
// que nadie escribe ni que existan en la tabla. Conteo sobre `contact_attributions` primarias:
//   ghl 50 · ghl_import 129 · typeform 115 · calendly (webhook y reserva) · manual (alta en la app)
//   admin_override 3 (reasignación desde el CRM) · CRM UI 2 · test 4 · host del formulario LeadConnector 1
// Los valores de tráfico real medidos (direct 32, «Direct traffic» 26, Referral 10, Organic Search 1,
// Social media 3, meta_ads 1) NO entran aquí: son adquisición, solo se traducen en `etiquetaDeCanal`.
const ORIGENES_DE_REGISTRO = new Set([
  'ghl',
  'ghl_import',
  'typeform',
  'calendly',
  'manual',
  'admin_override',
  'crm_ui',
  'crm ui',
  'test',
  'leadgen-vibe-ai-builder.leadconnectorhq.com',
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
 * Etiqueta de canal para las tablas por fuente: unifica alias («IG» → «instagram»), traduce el ID
 * numérico de campaña de Meta a «Meta Ads» y los valores en inglés de GHL a su nombre legible
 * («Organic Search» → «Búsqueda orgánica»). Cadena vacía si no hay valor.
 */
export function etiquetaDeCanal(valor: string | null | undefined): string {
  const limpio = (valor ?? '').trim()
  if (!limpio) return ''
  if (ID_NUMERICO_META.test(limpio)) return 'Meta Ads'
  const canal = normalizarCanal(limpio) as string
  return ETIQUETAS[canal.trim().toLowerCase()] ?? canal
}
