// Cruce de leads del CRM por campaña Meta (misma regla que `funnel_leads` de `campaigns`,
// pero acotable a un rango de fechas y a un día concreto). Puro: no hace I/O.
//
// El embudo de Ads y el resumen diario deben contar la MISMA unidad: contactos únicos del CRM
// atribuidos a una campaña por UTM (o por el id de campaña de Meta en utm_source). Meta reporta
// sus propios leads aparte (`meta_leads` / `registrosMeta`) para declarar la brecha.

// Fuentes UTM que consideramos "Meta" al cruzar los leads.
export const META_SOURCES = new Set([
  'facebook',
  'fb',
  'meta',
  'meta_ads',
  'facebook_ads',
  'ig',
  'instagram',
  'instagram_ads',
  'an',
  'audience_network',
  'messenger',
])

// Meta reporta el id de LA CAMPAÑA en utm_source; debe reconocerse aunque no diga 'facebook'.
const ETIQUETA_META_ID = /^1\d{14,17}$/
export const esSourceIdMeta = (s: unknown) => ETIQUETA_META_ID.test(String(s ?? '').trim())

export const normCampana = (s: unknown) =>
  String(s ?? '')
    .trim()
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()

export type CampanaMeta = { id: string; externalId?: string | null; name?: string | null }

export type AtribucionMeta = {
  contact_id?: string | null
  utm_source?: string | null
  utm_campaign?: string | null
  first_utm_source?: string | null
  first_utm_campaign?: string | null
  last_utm_source?: string | null
  last_utm_campaign?: string | null
}

/** Un contacto del CRM con la fecha que ya viene filtrada al rango pedido (YYYY-MM-DD). */
export type ContactoLead = { id: string; date: string }

/** ¿Esta atribución pertenece a esta campaña Meta? Misma regla que la sincronización. */
export function atribucionCoincideCampana(a: AtribucionMeta, c: CampanaMeta): boolean {
  const fuentes = [a.utm_source, a.first_utm_source, a.last_utm_source].map(String)
  const srcOk = fuentes.some((s) => META_SOURCES.has(normCampana(s)) || esSourceIdMeta(s))
  if (!srcOk) return false
  const externalId = c.externalId ? String(c.externalId) : ''
  const fuentesId = !!externalId && fuentes.some((s) => esSourceIdMeta(s) && String(s).trim() === externalId)
  const nameKey = normCampana(c.name)
  const camps = [a.utm_campaign, a.first_utm_campaign, a.last_utm_campaign].map(normCampana)
  return fuentesId || camps.some((v) => v && ((!!externalId && v === externalId) || (!!nameKey && v === nameKey)))
}

export type LeadsCrmCampana = {
  /** Contactos únicos del CRM atribuidos a la campaña (en el rango recibido). */
  total: number
  /** Los mismos contactos únicos repartidos por día (fecha del lead). */
  byDate: Record<string, number>
}

/**
 * Reparte los contactos del CRM por campaña Meta. `contacts` ya debe venir filtrado al rango
 * (y con su fecha real de lead); cada contacto cuenta una sola vez por campaña aunque tenga
 * varias filas de atribución o varios toques.
 */
export function leadsCrmPorCampana(
  contacts: readonly ContactoLead[],
  attributions: readonly AtribucionMeta[],
  campaigns: readonly CampanaMeta[]
): Record<string, LeadsCrmCampana> {
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const sets = new Map<string, Set<string>>()
  const byDate = new Map<string, Map<string, Set<string>>>()

  for (const a of attributions) {
    const contactId = String(a.contact_id ?? '')
    const contact = byId.get(contactId)
    if (!contact) continue
    for (const camp of campaigns) {
      if (!atribucionCoincideCampana(a, camp)) continue
      let set = sets.get(camp.id)
      if (!set) {
        set = new Set()
        sets.set(camp.id, set)
      }
      set.add(contactId)
      if (contact.date) {
        let porFecha = byDate.get(camp.id)
        if (!porFecha) {
          porFecha = new Map()
          byDate.set(camp.id, porFecha)
        }
        let dia = porFecha.get(contact.date)
        if (!dia) {
          dia = new Set()
          porFecha.set(contact.date, dia)
        }
        dia.add(contactId)
      }
    }
  }

  const out: Record<string, LeadsCrmCampana> = {}
  for (const camp of campaigns) {
    out[camp.id] = { total: sets.get(camp.id)?.size ?? 0, byDate: {} }
  }
  for (const [campId, porFecha] of byDate) {
    for (const [date, set] of porFecha) out[campId].byDate[date] = set.size
  }
  return out
}
