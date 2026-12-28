import { utmRoto } from '@/lib/data-health/calidad-tracking'

// PARTE · FORMULARIOS DE CUALIFICACIÓN POR ORIGEN (puro): de dónde vienen las personas que envían el Typeform.
// El evento de Typeform trae el CONTACTO pero no la sesión ni los UTM, así que el origen sale de la atribución del
// contacto (contact_attributions). No consulta nada: recibe filas ya leídas. Un contacto sin atribución se declara
// como hueco («sin atribución»), nunca se esconde en «orgánico».

export type ClaseOrigenForm = 'pago' | 'dm' | 'organico' | 'prueba' | 'roto' | 'sin_atribucion'

export type EnvioForm = { contactId: string; occurredAt: string }

export type AtribucionContacto = {
  contactId: string
  utmSource: string | null
  utmMedium: string | null
  firstUtmSource: string | null
  lastUtmSource: string | null
  isPrimary: boolean
  updatedAt: string | null
}

export type GrupoOrigenForm = { clase: ClaseOrigenForm; fuente: string; contactos: number }

export type FormulariosPorOrigen = {
  /** Envíos (un contacto que reenvía cuenta cada vez). */
  envios: number
  /** Personas distintas. */
  contactos: number
  porClase: Record<ClaseOrigenForm, number>
  /** % de personas sin atribución: sin utm no se sabe de dónde vienen (dato que falta, no un cero). */
  sinAtribucionPct: number
  grupos: GrupoOrigenForm[]
}

const ID_CAMPANA_META = /^\d{10,30}$/
const FUENTES_PAGO = new Set(['meta', 'facebook', 'fb', 'facebook_ads', 'meta_ads'])
/** Enlaces personales de los setters en bio/DM (utm_source del enlace: tk, ig…): trabajo de DM, no anuncio. */
const FUENTES_DM = new Set(['tk', 'tiktok', 'ig', 'instagram', 'dm', 'whatsapp', 'wa'])
const MEDIO_PAGO = /paid|cpc|ppc|paid_social/i

const limpio = (s: string | null | undefined): string => (s ?? '').trim()

/** Clasifica un origen a partir de su utm_source y utm_medium. Ni «Tk» ni «tk» ni «TK» son cosas distintas. */
export function clasificarOrigenForm(
  fuente: string | null | undefined,
  medio: string | null | undefined
): { clase: ClaseOrigenForm; fuente: string } {
  const f = limpio(fuente)
  const m = limpio(medio)
  if (!f) return { clase: 'sin_atribucion', fuente: '(sin utm)' }
  const fl = f.toLowerCase()
  if (/^x{3,}$/i.test(f)) return { clase: 'prueba', fuente: f }
  if (utmRoto(f) || utmRoto(m)) return { clase: 'roto', fuente: f }
  if (ID_CAMPANA_META.test(f)) return { clase: 'pago', fuente: 'meta (campaña)' }
  if (FUENTES_PAGO.has(fl) || MEDIO_PAGO.test(m)) return { clase: 'pago', fuente: fl }
  if (FUENTES_DM.has(fl)) return { clase: 'dm', fuente: fl === 'tk' ? 'tiktok' : fl === 'ig' ? 'instagram' : fl }
  return { clase: 'organico', fuente: fl }
}

/** La atribución a usar de un contacto: la principal; si no, la tocada más recientemente. */
export function atribucionVigente(lista: AtribucionContacto[]): AtribucionContacto {
  return [...lista].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1
    return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
  })[0]
}

export function formulariosPorOrigen(envios: EnvioForm[], atribuciones: AtribucionContacto[]): FormulariosPorOrigen {
  const porContacto = new Map<string, AtribucionContacto[]>()
  for (const a of atribuciones) {
    const l = porContacto.get(a.contactId) ?? []
    l.push(a)
    porContacto.set(a.contactId, l)
  }
  const contactos = [...new Set(envios.map((e) => e.contactId))]
  const porClase: Record<ClaseOrigenForm, number> = {
    pago: 0,
    dm: 0,
    organico: 0,
    prueba: 0,
    roto: 0,
    sin_atribucion: 0,
  }
  const grupos = new Map<string, GrupoOrigenForm>()
  for (const id of contactos) {
    const lista = porContacto.get(id)
    const a = lista?.length ? atribucionVigente(lista) : null
    // El último toque antes de enviar manda; si no hay, el de la atribución, y por último el primero.
    const fuente = a ? limpio(a.lastUtmSource) || limpio(a.utmSource) || limpio(a.firstUtmSource) : ''
    const { clase, fuente: etiqueta } = clasificarOrigenForm(fuente, a?.utmMedium)
    porClase[clase] += 1
    const k = `${clase}|${etiqueta}`
    const g = grupos.get(k) ?? { clase, fuente: etiqueta, contactos: 0 }
    g.contactos += 1
    grupos.set(k, g)
  }
  return {
    envios: envios.length,
    contactos: contactos.length,
    porClase,
    sinAtribucionPct: contactos.length ? Math.round((porClase.sin_atribucion / contactos.length) * 1000) / 10 : 0,
    grupos: [...grupos.values()].sort((a, b) => b.contactos - a.contactos || a.fuente.localeCompare(b.fuente)),
  }
}
