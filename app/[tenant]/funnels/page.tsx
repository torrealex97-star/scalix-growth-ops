'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, Info, Loader2, Settings2 } from 'lucide-react'
import { Tabla, sinDecimales } from '@/components/cobros/tabla'
import {
  Aviso,
  EmbudoCinta,
  Plegado,
  Tarjeta,
  costeMedio,
  parteDe,
  type EtapaCinta,
} from '@/components/marketing/graficas'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { FUNNEL_DEFS, FUNNEL_FAMILIES, type FunnelFamily } from '@/lib/funnels/definitions'
import { STATUS_LABELS, type MetricStatus } from '@/lib/funnels/types'
import type { FunnelResult } from '@/lib/funnels/compute'
import type { Cohorte } from '@/lib/funnels/cohorte'
import type { Conciliacion } from '@/lib/tracking/conciliacion'
import { pasoFlojo, tramoTrafico } from '@/lib/funnels/paso-flojo'
import { compararEtapas, type ComparacionEtapa } from '@/lib/funnels/comparacion'
import { getPreviousPeriodRange } from '@/lib/filters/period'
import { formatNumber, formatPercent } from '@/lib/utils'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'

// La respuesta ES el FunnelResult que calcula `lib/funnels/compute.ts`, más el rango que se pidió.
// Antes esta pantalla mantenía su propia copia de los tipos, con `source: string` en vez del union
// de fuentes: una copia que se desincroniza en silencio del módulo que de verdad calcula el funnel.
type FunnelResponse = FunnelResult & {
  range: { from: string; to: string }
  cohorte: Cohorte | null
  /** Píxel propio frente a Meta; null si la familia no mide visitas con el píxel. */
  conciliacionVisitas?: Conciliacion | null
  /** Eventos de tracking recibidos en 90 días; null si la familia no usa tracking propio. */
  trackingEventsSeen?: number | null
  /** Configuración de esta subcuenta que cambia el funnel respecto a los pasos por defecto. */
  configuracion?: { pasosPersonalizados: boolean; campanas: number; vslVideo: boolean }
}

// Los cuatro estados se pintan DISTINTO a propósito. Si "sin datos" y "no se pudo leer" se vieran
// igual, toda la capa canónica que los distingue no serviría de nada en pantalla.
const STATUS_STYLES: Record<MetricStatus, { dot: string; text: string }> = {
  ok: { dot: 'bg-emerald-400', text: 'text-foreground' },
  sin_datos: { dot: 'bg-zinc-500', text: 'text-muted-foreground' },
  error_fuente: { dot: 'bg-red-400', text: 'text-red-400' },
  no_configurada: { dot: 'bg-amber-400', text: 'text-amber-400' },
}

const num = (n: number) => formatNumber(n)
const FUENTE: Record<string, string> = {
  meta: 'Meta',
  crm: 'CRM',
  vsl: 'Tu píxel',
  vsl_app: 'VSL de la app',
  ga4: 'Google Analytics',
}

const VERBO: Record<string, string> = { clics: 'hace clic', visitas: 'carga la página' }

type ResumenVideo = { plays: number; playRate: number; avgPercent: number; completionRate: number }

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}
function daysAgoIso(days: number) {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

/** Mismo tramo, justo antes: el periodo con el que se compara cada etapa. */
function rangoAnterior(from: string, to: string): { from: string; to: string } | null {
  const prev = getPreviousPeriodRange({ from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T23:59:59.999Z`) })
  if (!prev.from || !prev.to) return null
  return { from: prev.from.toISOString().slice(0, 10), to: prev.to.toISOString().slice(0, 10) }
}

/** Texto de la variación de una etapa frente al periodo anterior. Nunca inventa un porcentaje. */
function textoComparacion(c: ComparacionEtapa | undefined): { texto: string; clase: string } | null {
  if (!c) return null
  if (c.estado === 'sin_datos') return { texto: 'sin datos antes', clase: 'text-muted-foreground' }
  if (c.estado === 'muestra_corta')
    return { texto: `muestra corta (${num(c.previo)} antes)`, clase: 'text-muted-foreground' }
  const signo = c.deltaPct > 0 ? '+' : ''
  return {
    texto: `${signo}${formatPercent(c.deltaPct, 1)} vs ${num(c.previo)} antes`,
    clase: c.deltaPct > 0 ? 'text-emerald-400' : c.deltaPct < 0 ? 'text-red-400' : 'text-muted-foreground',
  }
}

export default function FunnelsPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  // El mapeo de eventos es configuración: a Marketing le daría un formulario que no puede guardar.
  const veMapeo = sesion?.isSuperAdmin || isLeadership((sesion?.rol ?? '') as AppRole)
  const [family, setFamily] = useState<FunnelFamily>('vsl')
  const [from, setFrom] = useState(daysAgoIso(29))
  const [to, setTo] = useState(todayIso())
  const [data, setData] = useState<FunnelResponse | null>(null)
  // Mismo funnel en el tramo anterior. null = no hay con qué comparar (o no se pudo leer).
  const [prevData, setPrevData] = useState<FunnelResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [video, setVideo] = useState<ResumenVideo | null>(null)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      const prev = rangoAnterior(from, to)
      const url = (f: string, t: string) => `/api/${tenant}/evergreen/funnels?family=${family}&from=${f}&to=${t}`
      try {
        const [r, rPrev] = await Promise.all([
          fetch(url(from, to), { signal }),
          // El periodo anterior es una comparación: si falla, la foto actual sigue viéndose.
          prev ? fetch(url(prev.from, prev.to), { signal }).catch(() => null) : Promise.resolve(null),
        ])
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'No se pudo cargar el funnel')
        setData(j as FunnelResponse)
        const jPrev = rPrev && rPrev.ok ? await rPrev.json().catch(() => null) : null
        setPrevData(jPrev && Array.isArray(jPrev.stages) ? (jPrev as FunnelResponse) : null)
      } catch (e) {
        if (signal?.aborted) return
        setError(e instanceof Error ? e.message : 'Error de conexión')
        setData(null)
        setPrevData(null)
      }
      setLoading(false)
    },
    [tenant, family, from, to]
  )

  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load])

  // El vídeo está entre la visita y el registro. Quien no puede ver VSL recibe un 403 y no ve esta línea.
  useEffect(() => {
    if (family !== 'vsl') return
    const ac = new AbortController()
    fetch(`/api/${tenant}/evergreen/vsl/resumen`, { signal: ac.signal })
      .then(async (r) => {
        if (r.ok) setVideo((await r.json()) as ResumenVideo)
      })
      .catch(() => {})
    return () => ac.abort()
  }, [tenant, family])

  const cohorte = data?.cohorte && data.cohorte.leads > 0 ? data.cohorte : null
  const comparacion = data && prevData ? compararEtapas(data.stages, prevData.stages) : null
  const { flojo, juzgados } = data ? pasoFlojo(data.stages, cohorte) : { flojo: null, juzgados: 0 }
  const trafico = data ? tramoTrafico(data.stages) : { legibles: [], huecos: [] }
  const etapasTrafico: EtapaCinta[] = trafico.legibles.map((s, i) => {
    const previa = trafico.legibles[i - 1]
    return {
      nombre: s.stage.label,
      valor: s.count.value ?? 0,
      detalle: !previa
        ? s.costPerUnit === null
          ? 'en el periodo'
          : `${costeMedio(s.costPerUnit)} cada una`
        : parteDe(s.count.value ?? 0, previa.count.value ?? 0, VERBO[s.stage.id] ?? 'del anterior'),
      aviso: flojo?.paso === s.stage.id,
    }
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground">Funnels</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿En qué paso se pierde la gente, y cuánto cuesta?</p>
        </div>
        {veMapeo && (
          <Link
            href={`/${tenant}/funnels/eventos`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm text-foreground transition-colors hover:border-brand-500/60"
          >
            <Settings2 className="h-4 w-4" /> Mapear eventos
          </Link>
        )}
        {veMapeo && (
          <Link
            href={`/${tenant}/funnels/config`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm text-foreground transition-colors hover:border-brand-500/60"
          >
            <Settings2 className="h-4 w-4" /> Configurar funnel
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
          {FUNNEL_FAMILIES.map((f) => (
            <button
              key={f}
              onClick={() => setFamily(f)}
              aria-current={family === f ? 'page' : undefined}
              title={FUNNEL_DEFS[f].description}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                family === f ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {FUNNEL_DEFS[f].label}
            </button>
          ))}
        </div>
        <div className="w-full sm:w-auto sm:min-w-72">
          <DateRangeCalendarPopover from={from} to={to} onFromChange={setFrom} onToChange={setTo} max={todayIso()} />
        </div>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Calculando…
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-400">
          {error}{' '}
          <button type="button" onClick={() => void load()} className="underline">
            Reintentar
          </button>
        </div>
      )}

      {data && !loading && (
        <>
          {data.configuracion &&
            (data.configuracion.pasosPersonalizados ||
              data.configuracion.campanas > 0 ||
              data.configuracion.vslVideo) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-brand-500/30 bg-brand-500/5 p-3 text-sm text-foreground">
                <Settings2 className="h-4 w-4 shrink-0 text-brand-400" />
                <span>
                  <strong className="font-semibold">Funnel configurado para esta subcuenta:</strong>{' '}
                  {[
                    data.configuracion.pasosPersonalizados ? 'pasos propios' : null,
                    data.configuracion.campanas > 0
                      ? `${data.configuracion.campanas} ${data.configuracion.campanas === 1 ? 'campaña' : 'campañas'}`
                      : null,
                    data.configuracion.vslVideo ? 'vídeo VSL concreto' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  .
                </span>
                <Link
                  href={`/${tenant}/funnels/config`}
                  className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-brand-400 hover:underline"
                >
                  Ver configuración <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          {data.failedSources.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                No se pudo leer {data.failedSources.map((f) => FUENTE[f] ?? f).join(', ')}. Los huecos NO son ceros: son
                datos que faltan.
              </span>
            </div>
          )}
          {data.unconfiguredSources.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-400">
              <Settings2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Falta conectar {data.unconfiguredSources.map((f) => FUENTE[f] ?? f).join(', ')}. No hay nada roto: esos
                pasos aún no tienen de dónde leer.
                {data.unconfiguredSources.includes('vsl') && (
                  <>
                    {' '}
                    Solo falta decir qué evento usa tu página:{' '}
                    <Link href={`/${tenant}/funnels/eventos`} className="underline">
                      mapear eventos
                    </Link>
                    .
                  </>
                )}
              </span>
            </div>
          )}
          {/* «El píxel funciona, falta el mapeo» y «no llega nada» piden acciones distintas. */}
          {typeof data.trackingEventsSeen === 'number' &&
            (data.trackingEventsSeen === 0 || data.unconfiguredSources.includes('vsl')) && (
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {data.trackingEventsSeen === 0
                  ? 'El píxel no ha enviado nada en los últimos 90 días. Revisa que el código esté en tu página y el dominio autorizado en Configuración › Data Health.'
                  : `Tu píxel funciona: ha enviado ${num(data.trackingEventsSeen)} eventos en 90 días. Solo falta mapearlos.`}
              </p>
            )}

          {flojo?.paso === 'visitas' && (
            <Aviso
              titulo={`Mira primero la página: de cada 100 clics, ${Math.round(100 - flojo.tasa)} no llegan a verla`}
              accion={
                <Link
                  href={`/${tenant}/marketing/adquisicion/trafico-web`}
                  className="inline-flex items-center gap-1 text-sm text-brand-400 hover:underline"
                >
                  Ver tráfico web <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            >
              {formatPercent(flojo.tasa, 0)} de los clics cargan la página; el mínimo sano es{' '}
              {formatPercent(flojo.minimo, 0)}. Son {num(flojo.perdidos)} clics que se pierden.
            </Aviso>
          )}
          {flojo?.paso === 'ventas' && (
            <Aviso
              titulo={`Mira primero la llamada: compran ${Math.round(flojo.tasa)} de cada 100 que asisten`}
              accion={
                <Link
                  href={`/${tenant}/llamadas`}
                  className="inline-flex items-center gap-1 text-sm text-brand-400 hover:underline"
                >
                  Ver llamadas <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            >
              El mínimo sano es {formatPercent(flojo.minimo, 0)}. Son {num(flojo.perdidos)} personas que asistieron y no
              compraron.
            </Aviso>
          )}

          <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr]">
            <Tarjeta titulo="El tráfico" nota="clics y visitas, no personas">
              {etapasTrafico.length > 0 ? (
                <EmbudoCinta etapas={etapasTrafico} />
              ) : (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Este funnel aún no tiene de dónde leer su tráfico.
                </p>
              )}
              {trafico.huecos.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Sin dato: {trafico.huecos.map((s) => s.stage.label.toLowerCase()).join(', ')}. No es un cero.
                </p>
              )}
            </Tarjeta>
            <Tarjeta
              titulo={cohorte ? `Las ${num(cohorte.leads)} personas que entraron` : 'Las personas que entraron'}
              nota={
                data.inversion === null ? 'sin inversión en anuncios' : `${sinDecimales(data.inversion)} invertidos`
              }
            >
              {cohorte ? (
                <>
                  <EmbudoCinta
                    etapas={[
                      { nombre: 'Entraron', valor: cohorte.leads, detalle: 'dejaron sus datos' },
                      {
                        nombre: 'Agendaron',
                        valor: cohorte.conAgenda,
                        detalle: parteDe(cohorte.conAgenda, cohorte.leads, 'de quien entró'),
                      },
                      {
                        nombre: 'Asistieron',
                        valor: cohorte.conAsistencia,
                        detalle: parteDe(cohorte.conAsistencia, cohorte.conAgenda, 'de quien agendó'),
                      },
                      {
                        nombre: 'Compraron',
                        valor: cohorte.conVenta,
                        detalle: parteDe(cohorte.conVenta, cohorte.conAsistencia, 'de quien asistió'),
                        aviso: flojo?.paso === 'ventas',
                      },
                    ]}
                  />
                  <p className="mt-3 text-xs text-muted-foreground">
                    {cohorte.enMaduracion
                      ? 'Los últimos aún no han tenido 30 días para comprar: estas cifras subirán.'
                      : 'Qué ha hecho cada una desde que entró, aunque haya sido después del periodo.'}
                  </p>
                </>
              ) : data.cohorte === null ? (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Sin cohorte de personas: este funnel no incluye pasos del CRM o no se pudieron leer.
                </p>
              ) : (
                <p className="py-14 text-center text-sm text-muted-foreground">Nadie ha entrado en este periodo.</p>
              )}
            </Tarjeta>
          </div>
          {!flojo && juzgados > 0 && (
            <p className="text-xs text-muted-foreground">
              Los pasos que se pueden juzgar están por encima de su mínimo.
            </p>
          )}

          {family === 'vsl' && video && video.plays > 0 && (
            <section className="dashboard-card flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">El vídeo, en medio</h2>
                <p className="text-xs text-muted-foreground">todos tus vídeos, desde siempre</p>
              </div>
              {[
                [formatPercent(video.playRate, 0), 'le da al play'],
                [formatPercent(video.avgPercent, 0), 'del vídeo, de media'],
                [formatPercent(video.completionRate, 0), 'lo termina'],
              ].map(([n, t]) => (
                <p key={t} className="text-sm text-muted-foreground">
                  <span className="text-lg font-bold tabular-nums text-foreground">{n}</span> {t}
                </p>
              ))}
              <Link
                href={`/${tenant}/marketing/adquisicion/vsl`}
                className="ml-auto inline-flex items-center gap-1 text-sm text-brand-400 hover:underline"
              >
                Ver los vídeos <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </section>
          )}

          {/* Clics y personas no se dividen entre sí: cada paso enseña su total y su coste, sin un % no comparable. */}
          <Tabla columnas={['Paso', 'En el periodo', 'Coste de cada uno', 'De dónde sale']} minimo="min-w-[640px]">
            {data.stages.map((s) => {
              const style = STATUS_STYLES[s.count.status]
              const conciliacion = s.stage.id === 'visitas' ? data.conciliacionVisitas : null
              return (
                <tr key={s.stage.id} className="border-b border-border/50 last:border-0">
                  <td className="p-3 font-medium text-foreground">{s.stage.label}</td>
                  <td className={`p-3 tabular-nums ${style.text}`}>
                    {s.count.value === null ? '—' : num(s.count.value)}
                    {comparacion &&
                      (() => {
                        const c = textoComparacion(comparacion[s.stage.id])
                        return c ? (
                          <p className={`mt-0.5 text-xs font-normal tabular-nums ${c.clase}`}>{c.texto}</p>
                        ) : null
                      })()}
                  </td>
                  <td className="p-3 tabular-nums text-muted-foreground">
                    {s.costPerUnit === null ? '—' : costeMedio(s.costPerUnit)}
                    {s.costPerUnit !== null && s.stage.source === 'crm' && (
                      <span
                        className="ml-1.5 text-3xs"
                        title={
                          s.baseCoste === 'ads'
                            ? 'Lo invertido en Meta entre lo que vino de anuncios.'
                            : 'Lo invertido en Meta entre toda la actividad, también la que no vino de anuncios: el coste real es mayor.'
                        }
                      >
                        {s.baseCoste === 'ads' ? 'solo anuncios' : 'todo el CRM'}
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    <span className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} aria-hidden />
                      <span className="text-foreground">{FUENTE[s.count.source] ?? s.count.source}</span>
                      {s.count.status !== 'ok' && (
                        <span className={`text-xs ${style.text}`}>· {STATUS_LABELS[s.count.status]}</span>
                      )}
                    </span>
                    {s.count.error && <p className="mt-1 max-w-md text-xs text-muted-foreground">{s.count.error}</p>}
                    {/* Visitas: píxel frente a Meta */}
                    {conciliacion && conciliacion.estado !== 'sin_datos' && (
                      <p
                        className={`mt-1 max-w-md text-xs ${
                          conciliacion.estado === 'critico'
                            ? 'text-red-400'
                            : conciliacion.estado === 'revisar'
                              ? 'text-amber-400'
                              : 'text-muted-foreground'
                        }`}
                        title={conciliacion.mensaje}
                      >
                        {conciliacion.estado === 'ok' && conciliacion.ratio !== null
                          ? `Coincide al ${formatPercent(conciliacion.ratio * 100, 0)} con Meta`
                          : conciliacion.mensaje}
                      </p>
                    )}
                  </td>
                </tr>
              )
            })}
          </Tabla>

          {cohorte && cohorte.ads.leads > 0 && (
            <Plegado
              titulo="Solo los que vinieron de anuncios"
              resumen={`${num(cohorte.ads.leads)} personas · ${num(cohorte.ads.conVenta)} compraron`}
            >
              <div className="px-5 pb-5">
                <EmbudoCinta
                  etapas={[
                    {
                      nombre: 'Entraron',
                      valor: cohorte.ads.leads,
                      detalle:
                        data.inversion !== null && data.inversion > 0
                          ? `${costeMedio(data.inversion / cohorte.ads.leads)} cada una`
                          : 'con campaña',
                    },
                    {
                      nombre: 'Agendaron',
                      valor: cohorte.ads.conAgenda,
                      detalle: parteDe(cohorte.ads.conAgenda, cohorte.ads.leads, 'de quien entró'),
                    },
                    {
                      nombre: 'Asistieron',
                      valor: cohorte.ads.conAsistencia,
                      detalle: parteDe(cohorte.ads.conAsistencia, cohorte.ads.conAgenda, 'de quien agendó'),
                    },
                    {
                      nombre: 'Compraron',
                      valor: cohorte.ads.conVenta,
                      detalle: parteDe(cohorte.ads.conVenta, cohorte.ads.conAsistencia, 'de quien asistió'),
                    },
                  ]}
                />
                <p className="mt-3 text-xs text-muted-foreground">
                  {num(cohorte.sinAtribuir)} personas entraron sin campaña y no están aquí.
                </p>
              </div>
            </Plegado>
          )}
        </>
      )}
    </div>
  )
}
