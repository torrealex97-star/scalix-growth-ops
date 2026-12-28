import type { SupabaseClient } from '@supabase/supabase-js'
import { leerToque, type ToqueAtribucion } from '@/lib/contacts/atribucion'
import { fbcDesdeFbclid } from '@/lib/meta/capi'
import { leerTodas } from '@/lib/supabase/paginate'
import { esValorUtmSinResolver } from '@/lib/tracking/utm'
import { PLATAFORMAS, type Plataforma } from './catalogo'
import type { ClicsPublicidad } from './tipos'

// DE QUÉ ANUNCIO ES CADA PERSONA. Meta, TikTok y Google se atribuyen todo lo que reciben: si se avisa a las tres de la
// misma venta, las tres la cuentan como suya. Cada aviso va solo a la plataforma cuyo anuncio trajo a la persona.
//
// Se mira TODO su historial, no la última entrada: quien pulsó un anuncio y semanas después reserva por un setter, la
// bio o la web sigue siendo de ese anuncio. Lo orgánico nunca quita la propiedad; otro anuncio posterior, solo si llegó
// antes de que dejara sus datos. Sin anuncio reconocido no es de nadie: no se adivina.
//
// QUÉ PRUEBA UN ANUNCIO: gclid/gbraid/wbraid (solo los pone Google Ads), ttclid (solo TikTok Ads), el id de una campaña
// o anuncio nuestro, el nombre exacto de una campaña, o un medio de pago con una fuente conocida. `fbclid` NO basta:
// Facebook también lo pone en los enlaces normales.

export type Toque = ToqueAtribucion & { en: number; campaignId?: string | null }
export type CatalogoAnuncios = { ids: ReadonlyMap<string, Plataforma>; nombres: ReadonlyMap<string, Plataforma> }
export type MotivoSinDueno =
  'utm_sin_rellenar' | 'pago_sin_identificar' | 'facebook_sin_prueba' | 'organico' | 'sin_rastro'
export type Propietario =
  | { plataforma: Plataforma; campana: string | null; en: number; toque: Toque }
  | { plataforma: null; motivo: MotivoSinDueno }

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const DE_PAGO = /^(paid|cpc|ppc|cpm|cpv|ads?|display|retargeting)([ _-].*)?$|[ _-](paid|cpc|ads?)$/
// Con estos medios un nombre de campaña repetido no convierte un enlace propio en un anuncio.
const ORGANICO = /organic|bio|email|mail|whats|sms|referral|setting|setter|^dm$|none/
const FUENTES: [RegExp, Plataforma][] = [
  [/^(fb|ig|an|msg|th|meta|facebook|instagram|messenger|threads|audience[ _]network)([ _.-].*)?$/, 'meta'],
  [/^(tk|tiktok)([ _.-].*)?$/, 'tiktok'],
  [/^(google|adwords|gads|youtube|yt)([ _.-].*)?$/, 'google_ads'],
]
const fuenteDe = (t: Toque): Plataforma | null => {
  for (const v of [t.utmSource, t.utmSourcePlatform, t.source])
    for (const [re, p] of FUENTES) if (re.test(norm(v))) return p
  return null
}

/** Plataforma cuyo anuncio produjo esta visita, o null si no hay prueba. */
export function anuncioDeToque(
  t: Toque,
  cat: CatalogoAnuncios
): { plataforma: Plataforma; campana: string | null } | null {
  const medio = norm(t.utmMedium)
  const campana = t.utmCampaign && !esValorUtmSinResolver(t.utmCampaign) ? t.utmCampaign.trim() : null
  if (t.gclid || t.gbraid || t.wbraid) return { plataforma: 'google_ads', campana }
  if (t.ttclid) return { plataforma: 'tiktok', campana }
  // Los ids se buscan en cualquier campo: cada negocio monta sus UTM a su manera (aquí el id llega en utm_source).
  const valores = [t.campaignId, t.utmId, t.adId, t.adSetId, t.utmSource, t.utmCampaign, t.utmContent, t.utmTerm]
  for (const v of valores) {
    const p = v ? cat.ids.get(v.trim()) : undefined
    if (p) return { plataforma: p, campana: campana && !/^\d+$/.test(campana) ? campana : null }
  }
  if (campana && !ORGANICO.test(medio)) {
    const p = cat.nombres.get(norm(campana))
    if (p) return { plataforma: p, campana }
  }
  if (DE_PAGO.test(medio) && !ORGANICO.test(medio)) {
    const p = fuenteDe(t)
    if (p) return { plataforma: p, campana }
  }
  return null
}

/** Más fuerte arriba: si hay varias razones, se dice la que se puede arreglar. */
function motivoDe(toques: readonly Toque[]): MotivoSinDueno {
  if (toques.some((t) => [t.utmSource, t.utmMedium, t.utmCampaign].some(esValorUtmSinResolver)))
    return 'utm_sin_rellenar'
  if (toques.some((t) => DE_PAGO.test(norm(t.utmMedium)))) return 'pago_sin_identificar'
  if (toques.some((t) => t.fbclid && !t.utmMedium)) return 'facebook_sin_prueba'
  return toques.some((t) => t.utmSource || t.utmMedium || t.referrer || t.fbclid) ? 'organico' : 'sin_rastro'
}

/** Margen entre la visita del anuncio y el alta del contacto: el aviso del formulario puede llegar antes que su hora. */
const MARGEN_MS = 10 * 60_000

/**
 * Dueño de una persona. Gana el último anuncio que pulsó antes de dejar sus datos; si no lo hay (la conocimos por un
 * setter y luego pulsó un anuncio), el primero posterior. Nunca cuenta un anuncio posterior al hecho que se avisa.
 */
export function decidirPropietario(
  toques: readonly Toque[],
  cat: CatalogoAnuncios,
  o: { dejoDatosEn: number; hasta?: number }
): Propietario {
  const hasta = (o.hasta ?? Number.POSITIVE_INFINITY) + MARGEN_MS
  const vistos = toques.filter((t) => Number.isFinite(t.en) && t.en <= hasta).sort((a, b) => a.en - b.en)
  const anuncios = vistos.flatMap((toque) => {
    const a = anuncioDeToque(toque, cat)
    return a ? [{ ...a, en: toque.en, toque }] : []
  })
  const antes = anuncios.filter((a) => a.en <= o.dejoDatosEn + MARGEN_MS)
  return antes.at(-1) ?? anuncios[0] ?? { plataforma: null, motivo: motivoDe(vistos) }
}

// ───────────────────────── lectura (servidor) ─────────────────────────

const PROVEEDOR: Record<string, Plataforma> = {
  meta: 'meta',
  facebook: 'meta',
  tiktok: 'tiktok',
  google: 'google_ads',
  google_ads: 'google_ads',
}

export async function leerCatalogoAnuncios(sb: SupabaseClient, tenantId: string): Promise<CatalogoAnuncios | null> {
  const ids = new Map<string, Plataforma>()
  const nombres = new Map<string, Plataforma>()
  const [campanas, entidades] = await Promise.all([
    leerTodas(() =>
      sb.from('campaigns').select('id, name, provider, external_id').eq('tenant_id', tenantId).order('id')
    ),
    leerTodas(() => sb.from('meta_entidades').select('id, external_id').eq('tenant_id', tenantId).order('id')),
  ])
  if (campanas.error || entidades.error) return null
  for (const c of campanas.data ?? []) {
    const p = PROVEEDOR[norm(c.provider)]
    if (!p) continue
    if (c.external_id) ids.set(String(c.external_id), p)
    // Nombres cortos («organic», «test») se repiten en enlaces propios: no identifican una campaña.
    if (norm(c.name).length >= 6) nombres.set(norm(c.name), p)
  }
  for (const e of entidades.data ?? []) if (e.external_id) ids.set(String(e.external_id), 'meta')
  return { ids, nombres }
}

const ms = (v: unknown) => Date.parse(String(v ?? ''))

/** Un toque de una fila con columnas `utm_*` y, si los hay, parámetros sueltos o la dirección de entrada. */
function toqueDe(en: unknown, ...fuentes: unknown[]): Toque {
  const junto: Record<string, unknown> = {}
  for (const f of fuentes) {
    if (!f || typeof f !== 'object') continue
    for (const [k, v] of Object.entries(f)) if (v && !junto[k]) junto[k] = v
  }
  // La dirección de entrada guarda lo que el proveedor no separa (p. ej. GHL manda la URL completa del anuncio).
  try {
    for (const [k, v] of new URL(String(junto.landing_url ?? junto.url ?? '')).searchParams)
      if (v && !junto[k]) junto[k] = v
  } catch {
    // Sin dirección o mal formada: quedan los campos sueltos.
  }
  return {
    ...leerToque(junto),
    campaignId: typeof junto.campaign_id === 'string' ? junto.campaign_id : null,
    en: ms(en),
  }
}

/** `conVisita`: se sabe qué hizo en la web (su navegador está unido a su ficha). */
export type HistorialPersona = { toques: Toque[]; dejoDatosEn: number; conVisita: boolean }

/** Todo lo que se sabe de por dónde pasó cada contacto. `null` = no se ha podido leer (no se envía nada). */
export async function leerHistoriales(
  sb: SupabaseClient,
  tenantId: string,
  contactos: readonly string[]
): Promise<Map<string, HistorialPersona> | null> {
  const salida = new Map<string, HistorialPersona>()
  const anotar = (id: unknown, t: Toque) => salida.get(String(id))?.toques.push(t)
  for (let i = 0; i < contactos.length; i += 100) {
    const lote = contactos.slice(i, i + 100)
    const [personas, fichas, citas, visitantes, enlaces] = await Promise.all([
      sb.from('contacts').select('id, created_at').eq('tenant_id', tenantId).in('id', lote),
      leerTodas(() =>
        sb
          .from('contact_attributions')
          .select(
            'id, contact_id, landing_url, first_touch_at, last_touch_at, first_utm_source, first_utm_medium, first_utm_campaign, first_utm_content, first_utm_term, last_utm_source, last_utm_medium, last_utm_campaign, last_utm_content, last_utm_term'
          )
          .eq('tenant_id', tenantId)
          .in('contact_id', lote)
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('appointments')
          .select(
            'id, contact_id, created_at, utm_source, utm_medium, utm_campaign, utm_content, utm_term, attribution_first, attribution_second, attribution_last, attribution_booking'
          )
          .eq('tenant_id', tenantId)
          .in('contact_id', lote)
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('analytics_visitors')
          .select('id, contact_id')
          .eq('tenant_id', tenantId)
          .in('contact_id', lote)
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('canonical_events')
          .select('id, contact_id, visitor_id')
          .eq('tenant_id', tenantId)
          .in('contact_id', lote)
          .not('visitor_id', 'is', null)
          .order('id')
      ),
    ])
    if (personas.error || fichas.error || citas.error || visitantes.error || enlaces.error) return null
    for (const p of personas.data ?? [])
      salida.set(String(p.id), { toques: [], dejoDatosEn: ms(p.created_at), conVisita: false })

    for (const f of fichas.data ?? [])
      for (const cual of ['first', 'last'] as const) {
        const fila = f as Record<string, unknown>
        const utm = Object.fromEntries(
          ['source', 'medium', 'campaign', 'content', 'term'].map((k) => [`utm_${k}`, fila[`${cual}_utm_${k}`]])
        )
        anotar(
          f.contact_id,
          toqueDe(f[`${cual}_touch_at`], utm, cual === 'last' ? { landing_url: f.landing_url } : null)
        )
      }
    for (const c of citas.data ?? []) {
      const { utm_source, utm_medium, utm_campaign, utm_content, utm_term } = c
      anotar(c.contact_id, toqueDe(c.created_at, { utm_source, utm_medium, utm_campaign, utm_content, utm_term }))
      for (const a of [c.attribution_first, c.attribution_second, c.attribution_last, c.attribution_booking])
        if (a) anotar(c.contact_id, toqueDe(c.created_at, a))
    }

    // Un visitante pertenece a una persona; una persona puede tener varios (móvil, ordenador).
    const duenos = new Map<string, string>()
    for (const e of enlaces.data ?? []) duenos.set(String(e.visitor_id), String(e.contact_id))
    for (const v of visitantes.data ?? []) duenos.set(String(v.id), String(v.contact_id))
    for (const persona of duenos.values()) {
      const h = salida.get(persona)
      if (h) h.conVisita = true
    }
    const vs = [...duenos.keys()]
    for (let j = 0; j < vs.length; j += 100) {
      const sesiones = await leerTodas(() =>
        sb
          .from('analytics_sessions')
          .select(
            'id, visitor_id, started_at, landing_url, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, fbclid, ttclid, raw_parameters'
          )
          .eq('tenant_id', tenantId)
          .in('visitor_id', vs.slice(j, j + 100))
          .order('id')
      )
      if (sesiones.error) return null
      for (const s of sesiones.data ?? []) {
        const { raw_parameters, ...fila } = s
        anotar(duenos.get(String(s.visitor_id)), toqueDe(s.started_at, fila, raw_parameters))
      }
    }
  }
  return salida
}

export type RepartoDuenos = Record<Plataforma, number> & { nadie: Record<MotivoSinDueno, number> }

export function contarDuenos(duenos: Iterable<Propietario>): RepartoDuenos {
  const n: RepartoDuenos = {
    ...(Object.fromEntries(PLATAFORMAS.map((p) => [p, 0])) as Record<Plataforma, number>),
    nadie: { utm_sin_rellenar: 0, pago_sin_identificar: 0, facebook_sin_prueba: 0, organico: 0, sin_rastro: 0 },
  }
  for (const d of duenos) {
    if (d.plataforma) n[d.plataforma] += 1
    else n.nadie[d.motivo] += 1
  }
  return n
}

/** Dueño de cada hecho (clave → dueño), con lo que se sabía cuando ocurrió. `null` = no se ha podido leer. */
export async function resolverDuenos(
  sb: SupabaseClient,
  tenantId: string,
  hechos: readonly { id: string; contactId: string; ocurrioEn: Date }[]
): Promise<Map<string, Propietario> | null> {
  if (!hechos.length) return new Map()
  const [cat, historiales] = await Promise.all([
    leerCatalogoAnuncios(sb, tenantId),
    leerHistoriales(sb, tenantId, [...new Set(hechos.map((h) => h.contactId))]),
  ])
  if (!cat || !historiales) return null
  return new Map(
    hechos.flatMap((h) => {
      const p = historiales.get(h.contactId)
      if (!p) return []
      return [[h.id, decidirPropietario(p.toques, cat, { dejoDatosEn: p.dejoDatosEn, hasta: h.ocurrioEn.getTime() })]]
    })
  )
}

/** El clic del anuncio dueño manda sobre el de cualquier visita posterior. */
export function clicsDelDueno(d: Propietario): ClicsPublicidad {
  if (!d.plataforma) return {}
  const { gclid, gbraid, wbraid, ttclid, fbclid } = d.toque
  if (d.plataforma === 'google_ads') return { gclid, gbraid, wbraid }
  if (d.plataforma === 'tiktok') return { ttclid }
  return { fbc: fbcDesdeFbclid(fbclid ?? null, d.en) }
}
