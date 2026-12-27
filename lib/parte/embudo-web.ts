import { dividir, type Medicion } from '@/lib/metrics/agregados'
import { rutaDe, utmRoto } from '@/lib/data-health/calidad-tracking'
import { atribucionVigente, clasificarOrigenForm, type AtribucionContacto } from '@/lib/parte/typeform-origen'

// PARTE · EMBUDO WEB (puro): visitas por página exacta, origen por UTM y las razones del embudo pagado.
// No consulta nada: recibe filas ya leídas. Las fórmulas de coste (CPM, CTR, CPC, CPL) son las canónicas
// del diccionario de KPIs y se reutiliza `dividir` para que un denominador 0 sea "sin dato", nunca 0 ni ∞.

export type EventoPagina = { url: string | null; sessionId: string | null; bot?: boolean }

export type VisitasPagina = {
  paginas: { ruta: string; visitas: number; sesiones: number }[]
  /** Lo que queda fuera del límite, agrupado: el total siempre cuadra. */
  otras: { visitas: number; sesiones: number; rutas: number }
  /** Páginas vistas (eventos) del sitio permitido. */
  total: number
  /** Sesiones únicas del sitio permitido: la cifra principal contra Meta. */
  totalSesiones: number
  bots: number
  sinUrl: number
  /** Páginas vistas de dominios que no son de los sitios de tracking configurados. */
  fuera: number
}

function origenYHost(url: string | null): { origen: string; host: string } | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return { origen: u.origin.toLowerCase(), host: u.hostname.toLowerCase() }
  } catch {
    return null
  }
}

/**
 * Visitas por ruta exacta (sin query, hash ni barra final). Los bots no cuentan, pero se declaran.
 * La cifra principal es la SESIÓN única (una recarga no es otra visita); las páginas vistas quedan
 * como detalle. Si se pasan los orígenes de los sitios configurados, lo que venga de otro dominio
 * (páginas internas de la app, herramientas, etc.) queda fuera y se declara en `fuera`.
 */
export function visitasPorPagina(
  eventos: EventoPagina[],
  limite = 12,
  opciones: { origenes?: readonly string[] } = {}
): VisitasPagina {
  // Los orígenes se guardan como esquema+host (originAllowed); si un valor antiguo es solo host,
  // se compara por host. Un origen con esquema no admite otro esquema ni otro puerto.
  const origenes = new Set<string>()
  const hostsSueltos = new Set<string>()
  for (const o of opciones.origenes ?? []) {
    const v = o.trim()
    if (!v) continue
    try {
      origenes.add(new URL(v).origin.toLowerCase())
    } catch {
      hostsSueltos.add(v.toLowerCase())
    }
  }
  const filtrar = origenes.size > 0 || hostsSueltos.size > 0
  const porRuta = new Map<string, { visitas: number; sesiones: Set<string> }>()
  const todasLasSesiones = new Set<string>()
  let bots = 0
  let sinUrl = 0
  let fuera = 0
  let total = 0
  for (const e of eventos) {
    if (e.bot) {
      bots += 1
      continue
    }
    const ruta = rutaDe(e.url)
    if (!ruta) {
      sinUrl += 1
      continue
    }
    if (filtrar) {
      const h = origenYHost(e.url)
      if (!h || !(origenes.has(h.origen) || hostsSueltos.has(h.host))) {
        fuera += 1
        continue
      }
    }
    total += 1
    if (e.sessionId) todasLasSesiones.add(e.sessionId)
    const f = porRuta.get(ruta) ?? { visitas: 0, sesiones: new Set<string>() }
    f.visitas += 1
    if (e.sessionId) f.sesiones.add(e.sessionId)
    porRuta.set(ruta, f)
  }
  const ordenadas = [...porRuta.entries()]
    .map(([ruta, f]) => ({ ruta, visitas: f.visitas, sesiones: f.sesiones.size }))
    .sort((a, b) => b.sesiones - a.sesiones || b.visitas - a.visitas || a.ruta.localeCompare(b.ruta))
  const paginas = ordenadas.slice(0, limite)
  const resto = ordenadas.slice(limite)
  return {
    paginas,
    otras: {
      visitas: resto.reduce((a, p) => a + p.visitas, 0),
      sesiones: resto.reduce((a, p) => a + p.sesiones, 0),
      rutas: resto.length,
    },
    total,
    totalSesiones: todasLasSesiones.size,
    bots,
    sinUrl,
    fuera,
  }
}

export type ContactoLeadCrm = {
  id: string
  campaignId?: string | null
}

/**
 * Leads del CRM del periodo: todos los contactos (vengan de Typeform, GHL, Calendly o alta manual),
 * clasificados por su atribución. "De pago" = anuncio de Meta/Google o campaña atribuida. Los de
 * prueba (utm xxxxx) quedan fuera del total y del pago. Los contactos ya vienen filtrados por
 * fecha de lead desde la ruta.
 */
export function leadsCrmPorOrigen(
  contactos: readonly ContactoLeadCrm[],
  atribuciones: readonly AtribucionContacto[]
): { total: number; pago: number } {
  const porContacto = new Map<string, AtribucionContacto[]>()
  for (const a of atribuciones) {
    const lista = porContacto.get(a.contactId) ?? []
    lista.push(a)
    porContacto.set(a.contactId, lista)
  }
  let total = 0
  let pago = 0
  for (const c of contactos) {
    // Mismo criterio que los formularios: atribución principal o la última tocada.
    const lista = porContacto.get(c.id)
    const a = lista?.length ? atribucionVigente(lista) : null
    const fuente = a ? a.lastUtmSource || a.utmSource || a.firstUtmSource : null
    const { clase } = clasificarOrigenForm(fuente, a?.utmMedium ?? null)
    if (clase === 'prueba') continue
    total += 1
    if (clase === 'pago' || !!c.campaignId) pago += 1
  }
  return { total, pago }
}

export type SesionOrigen = {
  utmSource: string | null
  utmMedium: string | null
  fbclid?: string | null
  ttclid?: string | null
  gclid?: string | null
}

export type OrigenUtm = {
  total: number
  pago: number
  organico: number
  sinUtm: number
  pagoPct: number
  organicoPct: number
  sinUtmPct: number
  fuentes: { fuente: string; medio: string; sesiones: number; pago: boolean; roto: boolean }[]
}

const MEDIO_PAGO = /paid|cpc|ppc|cpm|ads?$/i

const limpio = (v: string | null | undefined) => (v ?? '').trim()
const pct = (parte: number, total: number) => (total === 0 ? 0 : Math.round((parte / total) * 1000) / 10)

/**
 * Reparte las sesiones en pago / orgánico / sin UTM. "Pago" = clid de plataforma o medium de pago;
 * "sin UTM" = ni utm_source ni clid (no se sabe de dónde vino, y se dice, no se esconde en "orgánico").
 */
export function origenPorUtm(sesiones: SesionOrigen[]): OrigenUtm {
  const grupos = new Map<string, { fuente: string; medio: string; sesiones: number; pago: boolean; roto: boolean }>()
  let pago = 0
  let organico = 0
  let sinUtm = 0
  for (const s of sesiones) {
    const fuente = limpio(s.utmSource)
    const medio = limpio(s.utmMedium)
    const conClid = !!(limpio(s.fbclid) || limpio(s.ttclid) || limpio(s.gclid))
    const esPago = conClid || MEDIO_PAGO.test(medio)
    if (esPago) pago += 1
    else if (!fuente) sinUtm += 1
    else organico += 1
    if (!fuente) continue
    const clave = `${fuente}|${medio}`
    const g = grupos.get(clave) ?? { fuente, medio, sesiones: 0, pago: esPago, roto: utmRoto(fuente) || utmRoto(medio) }
    g.sesiones += 1
    g.pago = g.pago || esPago
    grupos.set(clave, g)
  }
  const total = sesiones.length
  return {
    total,
    pago,
    organico,
    sinUtm,
    pagoPct: pct(pago, total),
    organicoPct: pct(organico, total),
    sinUtmPct: pct(sinUtm, total),
    fuentes: [...grupos.values()].sort((a, b) => b.sesiones - a.sesiones || a.fuente.localeCompare(b.fuente)),
  }
}

export type EmbudoPagado = {
  gasto: number
  impresiones: number
  clics: number
  /** Leads de pago del CRM (fuente de verdad). null si no se pudieron leer. */
  leads: number | null
  /** Leads que declara Meta en sus campañas, solo para conciliar. */
  leadsMeta: number | null
  /** Sesiones únicas de pago del píxel propio; null si no se pudo leer. */
  visitasPagina: number | null
  /** Visitas a la landing que declara Meta (landing_page_view) en las mismas campañas. */
  visitasMeta: number | null
  cpm: Medicion
  ctr: Medicion
  cpc: Medicion
  cpl: Medicion
  /** Qué parte de los clics de Meta llega a la página medida: la fuga entre el anuncio y tu tracking. */
  clicsAVisita: Medicion
}

export function embudoPagado(e: {
  gasto: number
  impresiones: number
  clics: number
  leads: number | null
  leadsMeta?: number | null
  visitasPagina: number | null
  visitasMeta?: number | null
}): EmbudoPagado {
  const cpm = dividir(
    e.gasto * 1000,
    e.impresiones,
    'Sin impresiones en el periodo: no hay CPM que calcular.',
    e.impresiones
  )
  const ctr = dividir(
    e.clics * 100,
    e.impresiones,
    'Sin impresiones en el periodo: no hay CTR que calcular.',
    e.impresiones
  )
  const cpc = dividir(e.gasto, e.clics, 'Sin clics en el periodo: no hay CPC que calcular.', e.clics)
  const cpl =
    e.leads === null
      ? {
          valor: null,
          muestra: null,
          motivo: 'No se pudieron leer los leads del CRM: no se puede calcular el CPL.',
        }
      : dividir(e.gasto, e.leads, 'Sin leads en el periodo: no hay CPL que calcular.', e.leads)
  const clicsAVisita =
    e.visitasPagina === null
      ? {
          valor: null,
          muestra: null,
          motivo: 'No se pudo leer el píxel propio: no se puede medir cuántos clics llegan a la página.',
        }
      : dividir(
          e.visitasPagina * 100,
          e.clics,
          'Sin clics de anuncio en el periodo: no se puede medir cuántos llegan a la página.',
          e.clics
        )
  return { ...e, leadsMeta: e.leadsMeta ?? null, visitasMeta: e.visitasMeta ?? null, cpm, ctr, cpc, cpl, clicsAVisita }
}
