'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Filter, Info, Loader2, Settings2, TrendingDown } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { FUNNEL_DEFS, FUNNEL_FAMILIES, type FunnelFamily } from '@/lib/funnels/definitions'
import { STATUS_LABELS, type MetricStatus } from '@/lib/funnels/types'
import type { FunnelResult } from '@/lib/funnels/compute'
import type { Cohorte } from '@/lib/funnels/cohorte'
import type { Conciliacion } from '@/lib/tracking/conciliacion'
import { formatCurrency, formatNumber } from '@/lib/utils'
import { FunnelChart } from '@/components/os/FunnelChart'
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
const pctText = (n: number | null) => (n === null ? '—' : `${n.toFixed(1)} %`)

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}
function daysAgoIso(days: number) {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

export default function FunnelsPage() {
  const tenant = useTenant()
  const [family, setFamily] = useState<FunnelFamily>('vsl')
  const [from, setFrom] = useState(daysAgoIso(29))
  const [to, setTo] = useState(todayIso())
  const [data, setData] = useState<FunnelResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/funnels?family=${family}&from=${from}&to=${to}`)
      const j = await r.json()
      if (!r.ok) {
        setError(j.error || 'No se pudo cargar el funnel')
        setData(null)
        return
      }
      setData(j as FunnelResponse)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [tenant, family, from, to])

  useEffect(() => {
    void load()
  }, [load])

  const def = FUNNEL_DEFS[family]
  const resumen = (() => {
    if (!data || data.stages.length === 0) return null
    const ultimo = data.stages[data.stages.length - 1]
    const comparable = ultimo.conversionFromTop !== null
    const caida = [...data.stages]
      .filter((s) => s.conversionFromPrevious !== null)
      .sort((a, b) => (a.conversionFromPrevious ?? 100) - (b.conversionFromPrevious ?? 100))[0]
    return {
      conversionTotal: ultimo.conversionFromTop,
      comparable,
      caida,
      inversion: data.inversion,
      costeFinal: ultimo.costPerUnit,
    }
  })()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-foreground">Funnels</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Actividad desde la captación hasta el cierre. Los totales del CRM son hechos del periodo, no una cohorte
            enlazada. Cada etapa dice de qué fuente sale y si ese número es de fiar.
          </p>
        </div>
        <Link
          href={`/${tenant}/funnels/eventos`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60"
        >
          <Settings2 className="h-3.5 w-3.5" /> Mapear eventos
        </Link>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {FUNNEL_FAMILIES.map((f) => (
            <button
              key={f}
              onClick={() => setFamily(f)}
              aria-current={family === f ? 'page' : undefined}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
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

      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        {def.description}
      </p>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Calculando…
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-400">{error}</div>
      )}

      {data && !loading && (
        <>
          {data.failedSources.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Este funnel está incompleto: no se pudo leer {data.failedSources.join(', ')}. Los huecos NO son ceros —
                son datos desconocidos, así que no interpretes las conversiones de alrededor como caídas.
              </span>
            </div>
          )}
          {data.unconfiguredSources.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-400">
              <Settings2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Faltan fuentes por configurar ({data.unconfiguredSources.join(', ')}). No hay nada roto: son etapas que
                todavía no tienen de dónde leer. Cada fila de abajo dice qué le falta.
                {data.unconfiguredSources.includes('vsl') ? (
                  <>
                    {' '}
                    Las etapas de landing y VSL solo necesitan que digas qué nombre de evento usa tu tracking:{' '}
                    <Link href={`/${tenant}/funnels/eventos`} className="underline">
                      mapear eventos
                    </Link>
                    .
                  </>
                ) : null}
              </span>
            </div>
          )}
          {/* Distingue "pixel funciona, falta el mapeo" de "no llega nada": el mismo aviso ámbar es
              acción distinta según qué lado falte, y sin esto el usuario no puede saberlo. */}
          {typeof data.trackingEventsSeen === 'number' &&
            (data.trackingEventsSeen === 0 || data.unconfiguredSources.includes('vsl')) && (
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {data.trackingEventsSeen === 0
                  ? 'El pixel no ha enviado ningún evento de tracking en los últimos 90 días: si esperabas visitas de la landing, revisa que el snippet esté instalado y el dominio autorizado en Configuración › Data Health.'
                  : data.unconfiguredSources.includes('vsl')
                    ? `Tu pixel está funcionando: ha enviado ${num(data.trackingEventsSeen)} eventos en los últimos 90 días. Las etapas de tracking salen vacías SOLO porque no están mapeadas todavía.`
                    : ''}
              </p>
            )}

          {resumen && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="dashboard-card p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Conversión total</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {resumen.conversionTotal === null ? '—' : pctText(resumen.conversionTotal)}
                </p>
                <p className="mt-0.5 text-2xs text-muted-foreground">
                  {resumen.comparable ? 'Primera etapa → última etapa' : 'No comparable: cambia la unidad entre etapas'}
                </p>
              </div>
              <div className="dashboard-card p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Mayor caída</p>
                <p className="mt-1 text-lg font-semibold text-foreground truncate">
                  {resumen.caida
                    ? `${resumen.caida.stage.label} → ${pctText(resumen.caida.conversionFromPrevious)}`
                    : '—'}
                </p>
                <p className="mt-0.5 text-2xs text-muted-foreground">La etapa que menos convierte desde la anterior</p>
              </div>
              <div className="dashboard-card p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Inversión</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {resumen.inversion === null ? 'sin dato' : formatCurrency(resumen.inversion)}
                </p>
                <p className="mt-0.5 text-2xs text-muted-foreground">Meta Ads del periodo</p>
              </div>
              <div className="dashboard-card p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Coste de la última etapa</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {resumen.costeFinal === null ? '—' : formatCurrency(resumen.costeFinal)}
                </p>
                <p className="mt-0.5 text-2xs text-muted-foreground">
                  {data.stages[data.stages.length - 1]?.stage.label}
                </p>
              </div>
            </div>
          )}

          {/* El embudo VISUAL va primero: la caída entre etapas se ve, y la tabla de debajo queda
              como el detalle (coste unitario, fuente, motivo de cada hueco). La tabla interna del
              componente se apaga aquí para no repetir la que ya hay. */}
          <FunnelChart result={data} tabla={false} className="mb-4" />

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Etapa</th>
                  <th className="p-3 text-right">Cantidad</th>
                  <th className="p-3 text-right">% desde la anterior</th>
                  <th className="p-3 text-right">% desde el inicio</th>
                  <th className="p-3 text-right">Coste unitario</th>
                  <th className="p-3">Estado y fuente</th>
                </tr>
              </thead>
              <tbody>
                {data.stages.map((s) => {
                  const style = STATUS_STYLES[s.count.status]
                  const biggestDrop =
                    s.conversionFromPrevious !== null && s.conversionFromPrevious < 30 ? 'bg-amber-500/5' : ''
                  return (
                    <tr key={s.stage.id} className={`border-t border-border ${biggestDrop}`}>
                      <td className="p-3">
                        <span className="font-medium text-foreground">{s.stage.label}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {s.stage.counts === 'personas' ? 'personas' : 'eventos'}
                        </span>
                      </td>
                      <td className={`p-3 text-right font-mono ${style.text}`}>
                        {s.count.value === null ? '—' : num(s.count.value)}
                      </td>
                      <td className="p-3 text-right font-mono">
                        {s.blockedBy === 'unidades_incompatibles' || s.blockedBy === 'poblacion_no_enlazada' ? (
                          <span
                            className="cursor-help text-muted-foreground"
                            title="Esta etapa cuenta personas y la anterior eventos (o al revés). Dividir una por otra daría un porcentaje sin sentido, que puede pasar del 100 %."
                          >
                            no comparable
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            {s.conversionFromPrevious !== null && s.conversionFromPrevious < 30 && (
                              <TrendingDown className="h-3.5 w-3.5 text-amber-400" />
                            )}
                            {pctText(s.conversionFromPrevious)}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono text-muted-foreground">{pctText(s.conversionFromTop)}</td>
                      <td className="p-3 text-right font-mono text-muted-foreground">
                        {s.costPerUnit === null ? '—' : formatCurrency(s.costPerUnit)}
                        {s.costPerUnit !== null && s.stage.source === 'crm' && (
                          <span
                            className="ml-1 font-sans text-3xs"
                            title={
                              s.baseCoste === 'ads'
                                ? 'Inversión de Meta entre lo atribuido a anuncios: comparable con el gasto.'
                                : 'Inversión de Meta entre TODA la actividad del CRM (orgánico incluido): queda por debajo del coste real de captar con anuncios.'
                            }
                          >
                            {s.baseCoste === 'ads' ? 'ads' : 'todo CRM'}
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="flex items-center gap-2">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} aria-hidden />
                          <span className={`text-xs ${style.text}`}>{STATUS_LABELS[s.count.status]}</span>
                          <span className="text-xs text-muted-foreground">· {s.count.source}</span>
                        </span>
                        {s.count.error && (
                          <p className="mt-1 max-w-md text-xs text-muted-foreground">{s.count.error}</p>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {data.conciliacionVisitas && data.conciliacionVisitas.estado !== 'sin_datos' && (
            <section
              aria-label="Conciliación de visitas"
              className={`rounded-lg border p-4 ${
                data.conciliacionVisitas.estado === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : data.conciliacionVisitas.estado === 'critico'
                    ? 'border-red-500/30 bg-red-500/5'
                    : 'border-amber-500/30 bg-amber-500/5'
              }`}
            >
              <h3 className="text-sm font-semibold text-foreground">Visitas: píxel frente a Meta</h3>
              <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-1 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Píxel (page_view)</dt>
                  <dd className="font-mono text-foreground">
                    {data.conciliacionVisitas.pixel === null ? '—' : num(data.conciliacionVisitas.pixel)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Meta (landing_page_view)</dt>
                  <dd className="font-mono text-foreground">
                    {data.conciliacionVisitas.meta === null ? '—' : num(data.conciliacionVisitas.meta)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Coinciden</dt>
                  <dd className="font-mono text-foreground">
                    {data.conciliacionVisitas.ratio === null ? '—' : pctText(data.conciliacionVisitas.ratio * 100)}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{data.conciliacionVisitas.mensaje}</p>
            </section>
          )}

          {data.cohorte && data.cohorte.leads > 0 && (
            <section className="rounded-lg border border-border p-4" aria-label="Cohorte de leads del periodo">
              <h3 className="text-sm font-semibold text-foreground">
                Cohorte: qué ha pasado con los leads que entraron
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Sigue a las {num(data.cohorte.leads)} personas que entraron en el periodo, sea cuando sea que agendaron
                o compraron. La tabla de arriba cuenta hechos del periodo y no es comparable con esto.
                {data.cohorte.enMaduracion
                  ? ' Cohorte en maduración: los últimos leads aún no han tenido 30 días, así que estas tasas irán subiendo y no deben juzgarse todavía.'
                  : ''}
              </p>
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Con agenda', data.cohorte.conAgenda],
                  ['Con asistencia', data.cohorte.conAsistencia],
                  ['Con venta', data.cohorte.conVenta],
                  ['Sin atribuir (sin campaña)', data.cohorte.sinAtribuir],
                ].map(([etiqueta, n]) => (
                  <div key={etiqueta as string}>
                    <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
                    <dd className="font-mono text-lg text-foreground">
                      {num(n as number)}
                      <span className="ml-1 text-xs text-muted-foreground">
                        {pctText(((n as number) / (data.cohorte as Cohorte).leads) * 100)} de{' '}
                        {num((data.cohorte as Cohorte).leads)}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
              {data.cohorte.ads && data.cohorte.ads.leads > 0 && (
                <div className="mt-4 border-t border-border/60 pt-3">
                  <p className="text-xs font-medium text-foreground">
                    Solo de anuncios: {num(data.cohorte.ads.leads)} leads con campaña
                    {data.inversion !== null && data.inversion > 0
                      ? ` · ${formatCurrency(data.inversion / data.cohorte.ads.leads)} por lead de anuncios`
                      : ''}
                  </p>
                  <dl className="mt-2 grid grid-cols-3 gap-3">
                    {[
                      ['Con agenda', data.cohorte.ads.conAgenda],
                      ['Con asistencia', data.cohorte.ads.conAsistencia],
                      ['Con venta', data.cohorte.ads.conVenta],
                    ].map(([etiqueta, n]) => (
                      <div key={etiqueta as string}>
                        <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
                        <dd className="font-mono text-lg text-foreground">
                          {num(n as number)}
                          <span className="ml-1 text-xs text-muted-foreground">
                            {pctText(((n as number) / (data.cohorte as Cohorte).ads.leads) * 100)}
                          </span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </section>
          )}

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Filter className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {data.inversion === null
              ? 'Sin inversión publicitaria en el periodo, así que no se puede calcular coste por etapa.'
              : `Inversión del periodo: ${formatCurrency(data.inversion)}. El coste unitario es esa inversión dividida entre la cantidad de cada etapa.`}
          </p>
        </>
      )}
    </div>
  )
}
