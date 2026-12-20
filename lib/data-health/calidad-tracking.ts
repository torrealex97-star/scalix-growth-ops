// CALIDAD DEL TRACKING (pura): cuenta cuánto dato se pierde y avisa cuando algo se rompe.
// No consulta nada: recibe sesiones web y agendas ya leídas y devuelve contadores y alertas en español.

export type SesionWeb = {
  landingUrl: string | null
  utmSource: string | null
  utmMedium: string | null
  startedAt: string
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
  sesionesSinUtmPct: number
  utmsRotos: { valor: string; sesiones: number }[]
  paginasMuertas: { ruta: string; ultimaSesion: string }[]
  agendas: number
  agendasSinSetter: number
  agendasSinUtm: number
  alertas: Alerta[]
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
  const sinUtmPct = e.sesiones.length ? Math.round((sinUtm / e.sesiones.length) * 1000) / 10 : 0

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
  if (sinUtmPct >= 20)
    alertas.push({
      codigo: 'sesiones_sin_utm',
      nivel: 'aviso',
      mensaje: `El ${sinUtmPct}% de las sesiones llega sin utm: hay tráfico que no se puede atribuir`,
    })
  if (reales.length > 0 && agendasSinSetter / reales.length >= 0.5)
    alertas.push({
      codigo: 'agendas_sin_setter',
      nivel: 'aviso',
      mensaje: `${agendasSinSetter} de ${reales.length} agendas sin setter: no se puede medir el trabajo de DM`,
    })

  return {
    sesiones: e.sesiones.length,
    sesionesSinUtmPct: sinUtmPct,
    utmsRotos: [...rotos.entries()].map(([valor, sesiones]) => ({ valor, sesiones })),
    paginasMuertas,
    agendas: reales.length,
    agendasSinSetter,
    agendasSinUtm,
    alertas,
  }
}
