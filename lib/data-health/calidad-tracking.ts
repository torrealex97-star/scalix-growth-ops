// CALIDAD DEL TRACKING (pura): cuenta cuánto dato se pierde y avisa cuando algo se rompe.
// No consulta nada: recibe sesiones web y agendas ya leídas y devuelve contadores y alertas en español.

export type SesionWeb = {
  landingUrl: string | null
  utmSource: string | null
  utmMedium: string | null
  startedAt: string
  /** Identificador del anuncio que Meta debería pasar en la URL (`ad_id`). */
  adId?: string | null
  /** Sesión que viene de un anuncio de pago (clid de Meta o medium de pago). Lo decide quien lee. */
  esPago?: boolean
  /** Página de la que llegó (referrer). Sirve para distinguir tráfico directo/buscador de tráfico de redes. */
  referrer?: string | null
  /** Trae un identificador de clic de pago de cualquier plataforma (fbclid, ttclid, gclid). */
  conClid?: boolean
}
export type AgendaTracking = {
  createdAt: string
  utmSource: string | null
  setterId: string | null
  /** Contacto de prueba (utm xxxxx): no cuenta. */
  esPrueba?: boolean
}

export type Alerta = { codigo: string; nivel: 'critica' | 'aviso'; mensaje: string }

export type InformeCalidad = {
  sesiones: number
  /** % de TODAS las sesiones sin utm (informativo: incluye directo, buscador y navegación interna). */
  sesionesSinUtmPct: number
  /** Sesiones que vienen de redes sociales o de un clic de pago (donde un enlace sin utm SÍ es un fallo). */
  sesionesRedOPago: number
  /** % de esas sesiones que llega sin utm: es lo que dispara el aviso. */
  sinUtmRedOPagoPct: number
  utmsRotos: { valor: string; sesiones: number }[]
  paginasMuertas: { ruta: string; ultimaSesion: string }[]
  agendas: number
  agendasSinSetter: number
  agendasSinUtm: number
  /** Sesiones de pago y % de ellas sin `ad_id` válido: sin él no se atribuye gasto a un anuncio concreto. */
  sesionesPago: number
  pagoSinAdIdPct: number
  alertas: Alerta[]
}

/** Mínimo de sesiones de pago para fiarse del porcentaje de `ad_id` ausente. */
const MUESTRA_MINIMA_AD_ID = 20
/** Mínimo de sesiones de red o de pago para fiarse del porcentaje sin utm. */
const MUESTRA_MINIMA_RED_O_PAGO = 20

const HOST_RED_SOCIAL = /(^|\.)(facebook|instagram|tiktok|messenger)\.com$|(^|\.)fb\.com$|^fb\.me$/i

/** Host del referrer en minúsculas, o null si no hay o no se puede leer (nunca lanza). */
export function hostDeReferrer(referrer: string | null | undefined): string | null {
  const r = (referrer ?? '').trim()
  if (!r) return null
  try {
    return new URL(/^[a-z]+:\/\//i.test(r) ? r : `https://${r}`).hostname.toLowerCase()
  } catch {
    return null
  }
}

/**
 * ¿Un enlace sin utm es aquí un fallo? Solo si la sesión viene de una red social o de un clic de pago. El tráfico
 * directo, de buscador, de la propia web, de Calendly/Typeform o de un asistente de IA no lleva utm y es normal.
 */
export function esRedOPago(s: Pick<SesionWeb, 'esPago' | 'conClid' | 'referrer'>): boolean {
  if (s.esPago || s.conClid) return true
  const host = hostDeReferrer(s.referrer)
  return host !== null && HOST_RED_SOCIAL.test(host)
}

const DIA_MS = 86_400_000

/** Plantilla sin resolver (`{{campaign.id}}`), literal vacío o nulo escrito como texto. */
export function utmRoto(v: string | null | undefined): boolean {
  if (v == null) return false
  const t = v.trim().toLowerCase()
  if (!t) return false
  return /\{\{.*\}\}|%7b%7b|^(undefined|null|nan)$/.test(t)
}

export function rutaDe(url: string | null): string | null {
  if (!url) return null
  const sinProtocolo = url.replace(/^[a-z]+:\/\//i, '')
  const i = sinProtocolo.indexOf('/')
  const resto = i === -1 ? '/' : sinProtocolo.slice(i)
  const ruta = resto.split(/[?#]/)[0]
  return ruta.length > 1 ? ruta.replace(/\/+$/, '') : '/'
}

export function calidadTracking(e: {
  sesiones: readonly SesionWeb[]
  agendas: readonly AgendaTracking[]
  ahora: Date
  /** Rutas que deben recibir tráfico (p. ej. páginas de agenda). */
  rutasVigiladas: readonly string[]
  /** Días sin sesiones para dar una ruta por muerta (por defecto 3). */
  diasMuerta?: number
  /** Días previos en los que la ruta tuvo que estar viva para vigilarla (por defecto 14). */
  diasHistorial?: number
}): InformeCalidad {
  const ahora = e.ahora.getTime()
  const sinUtm = e.sesiones.filter((s) => !s.utmSource?.trim()).length
  const rotos = new Map<string, number>()
  const ultimaPorRuta = new Map<string, number>()
  const previaPorRuta = new Map<string, boolean>()
  const diasMuerta = e.diasMuerta ?? 3
  const diasHistorial = e.diasHistorial ?? 14

  for (const s of e.sesiones) {
    for (const v of [s.utmSource, s.utmMedium]) {
      if (v && utmRoto(v)) rotos.set(v.trim(), (rotos.get(v.trim()) ?? 0) + 1)
    }
    const ruta = rutaDe(s.landingUrl)
    const t = Date.parse(s.startedAt)
    if (!ruta || !Number.isFinite(t)) continue
    if (t > (ultimaPorRuta.get(ruta) ?? 0)) ultimaPorRuta.set(ruta, t)
    if (t >= ahora - diasHistorial * DIA_MS && t < ahora - diasMuerta * DIA_MS) previaPorRuta.set(ruta, true)
  }

  const paginasMuertas: InformeCalidad['paginasMuertas'] = []
  for (const ruta of e.rutasVigiladas) {
    const ultima = ultimaPorRuta.get(ruta)
    if (ultima === undefined) continue
    if (ultima < ahora - diasMuerta * DIA_MS && previaPorRuta.get(ruta)) {
      paginasMuertas.push({ ruta, ultimaSesion: new Date(ultima).toISOString().slice(0, 10) })
    }
  }

  const reales = e.agendas.filter((a) => !a.esPrueba)
  const agendasSinSetter = reales.filter((a) => !a.setterId).length
  const agendasSinUtm = reales.filter((a) => !a.utmSource?.trim()).length
  const sesionesDePago = e.sesiones.filter((s) => s.esPago)
  const pagoSinAdId = sesionesDePago.filter((s) => {
    const v = s.adId?.trim()
    return !v || utmRoto(v)
  }).length
  const pagoSinAdIdPct = sesionesDePago.length ? Math.round((pagoSinAdId / sesionesDePago.length) * 1000) / 10 : 0
  const sinUtmPct = e.sesiones.length ? Math.round((sinUtm / e.sesiones.length) * 1000) / 10 : 0
  const redOPago = e.sesiones.filter(esRedOPago)
  const redOPagoSinUtm = redOPago.filter((s) => !s.utmSource?.trim()).length
  const sinUtmRedOPagoPct = redOPago.length ? Math.round((redOPagoSinUtm / redOPago.length) * 1000) / 10 : 0

  const alertas: Alerta[] = []
  if (rotos.size > 0)
    alertas.push({
      codigo: 'utm_roto',
      nivel: 'critica',
      mensaje: `${[...rotos.values()].reduce((a, b) => a + b, 0)} sesiones con utm sin resolver (${[...rotos.keys()].join(', ')}): hay un enlace con la plantilla mal puesta`,
    })
  for (const p of paginasMuertas)
    alertas.push({
      codigo: 'pagina_muerta',
      nivel: 'aviso',
      mensaje: `${p.ruta} no recibe sesiones desde el ${p.ultimaSesion}`,
    })
  // Solo cuenta donde un enlace sin utm es un fallo: redes sociales y clics de pago. El tráfico directo o de
  // buscador sin utm es normal y no se avisa por él (el % global sigue visible como dato informativo).
  if (redOPago.length >= MUESTRA_MINIMA_RED_O_PAGO && sinUtmRedOPagoPct >= 20)
    alertas.push({
      codigo: 'sesiones_sin_utm',
      nivel: 'aviso',
      mensaje: `El ${sinUtmRedOPagoPct}% de las sesiones de redes o de pago llega sin utm: hay enlaces sin etiquetar`,
    })
  if (reales.length > 0 && agendasSinSetter / reales.length >= 0.5)
    alertas.push({
      codigo: 'agendas_sin_setter',
      nivel: 'aviso',
      mensaje: `${agendasSinSetter} de ${reales.length} agendas sin setter: no se puede medir el trabajo de DM`,
    })

  if (sesionesDePago.length >= MUESTRA_MINIMA_AD_ID && pagoSinAdIdPct >= 50)
    alertas.push({
      codigo: 'ad_id_ausente',
      nivel: 'aviso',
      mensaje: `El ${pagoSinAdIdPct}% de las sesiones de pago llega sin ad_id: añade ad_id={{ad.id}}, adset_id={{adset.id}} y campaign_id={{campaign.id}} a los parámetros URL del anuncio`,
    })

  return {
    sesiones: e.sesiones.length,
    sesionesSinUtmPct: sinUtmPct,
    sesionesRedOPago: redOPago.length,
    sinUtmRedOPagoPct,
    utmsRotos: [...rotos.entries()].map(([valor, sesiones]) => ({ valor, sesiones })),
    paginasMuertas,
    agendas: reales.length,
    agendasSinSetter,
    agendasSinUtm,
    sesionesPago: sesionesDePago.length,
    pagoSinAdIdPct,
    alertas,
  }
}
