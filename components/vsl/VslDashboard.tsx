'use client'
import { useTenant } from '@/lib/tenant-context'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { upload } from '@vercel/blob/client'
import { bunnyConfigurado, subirVideoABunny } from './subirABunny'
import { Area, AreaChart, ReferenceLine, ResponsiveContainer } from 'recharts'
import {
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  TONO,
  Tabla,
  type AccionFila,
} from '@/components/cobros/tabla'
import { BarraPct, EmbudoCinta, Plegado, Tarjeta } from '@/components/marketing/graficas'
import { Degradado, EjeX, EjeY, Globo, Rejilla, puntoActivo } from '@/components/os/grafica'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MUESTRA_CAIDAS, mayoresCaidas } from '@/lib/vsl/caidas'
import { DEFAULT_CONFIG, derivadosDeSource, type VslConfig } from '@/lib/vsl/types'
import { VslPlayer } from '@/components/vsl/VslPlayer'
import { formatDateTime, formatNumber, formatPercent } from '@/lib/utils'
import {
  Plus,
  Copy,
  Check,
  Trash2,
  Upload,
  Loader2,
  Play,
  Eye,
  Flag,
  Percent,
  Video,
  AlertTriangle,
  BarChart3,
  Code2,
  RefreshCw,
  Settings2,
} from 'lucide-react'

interface Video {
  id: string
  slug: string
  name: string
  source_url: string | null
  poster_url: string | null
  duration_seconds: number
  config: VslConfig
}

interface Metrics {
  video: Video
  totals: {
    impressions: number
    plays: number
    completed: number
    identified: number
    playRate: number
    avgPercent: number
    completionRate: number
  }
  retention: { sec: number; viewers: number; pct: number }[]
  devices: { device: string; n: number }[]
  leads: {
    email: string
    name: string | null
    maxPosition: number
    pct: number
    reachedEnd: boolean
    updatedAt: string
  }[]
  /** Cuántas personas identificadas NO se muestran por permisos. 0 = las ves todas. */
  leadsOcultos?: number
  heatmaps?: {
    playbackId: string
    viewer: string
    startedAt: string
    duration: number
    watchedPercent: number
    intervals: { start: number; end: number }[]
  }[]
  trackingHealth?: {
    mode: 'precise' | 'legacy'
    precisionPlaybacks: number
    totalTimePlayed: number
    note: string
  }
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

const BLUE = 'hsl(var(--brand-500))' // acento del tenant

export function VslDashboard() {
  const tenant = useTenant()
  const [videos, setVideos] = useState<Video[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [editing, setEditing] = useState<Partial<Video> | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [metricsLoading, setMetricsLoading] = useState(false)
  const [metricsError, setMetricsError] = useState(false)
  const [viendo, setViendo] = useState(false)
  const cajaForm = useRef<HTMLDivElement>(null)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const loadVideos = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/vsl/videos`)
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error('No se pudo cargar la biblioteca')
      const nextVideos = d.videos || []
      setVideos(nextVideos)
      if (!selected && nextVideos[0]) setSelected(nextVideos[0].slug)
    } catch {
      // Un fallo de red nunca se interpreta como «sin vídeos» ni deja el skeleton infinito.
      setLoadError(true)
      setVideos([])
    } finally {
      setLoading(false)
    }
  }, [selected, tenant])

  useEffect(() => {
    loadVideos()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const loadMetrics = useCallback(
    async (slug: string, signal?: AbortSignal) => {
      setMetrics(null)
      setMetricsError(false)
      setMetricsLoading(true)
      try {
        const r = await fetch(`/api/${tenant}/evergreen/vsl/metrics/${slug}`, { signal })
        if (!r.ok) throw new Error('No se pudieron cargar las métricas')
        setMetrics(await r.json())
      } catch {
        // Al cambiar de vídeo se cancela la lectura anterior: no es un fallo.
        if (!signal?.aborted) setMetricsError(true)
      } finally {
        if (!signal?.aborted) setMetricsLoading(false)
      }
    },
    [tenant]
  )

  useEffect(() => {
    if (!selected) return
    const ac = new AbortController()
    void loadMetrics(selected, ac.signal)
    return () => ac.abort()
  }, [selected, loadMetrics])

  // «Configurar» se pulsa también desde la tabla de abajo: el formulario se trae a la vista.
  const formulario = editing ? (editing.id ?? 'nuevo') : null
  useEffect(() => {
    if (formulario) cajaForm.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [formulario])

  const snippet = (slug: string) => `<!-- VSL -->
<iframe src="${origin}/embed/vsl/${slug}?tenant=${encodeURIComponent(tenant)}"
  style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px"
  allow="autoplay; fullscreen" allowfullscreen></iframe>
<script src="${origin}/embed/loader.js"></script>
<!-- Tras enviar el formulario, llama a: window.tccVSL.identify('EMAIL_DEL_LEAD') -->`

  const copiarCodigo = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(snippet(slug))
      toast.success('Código copiado. Pégalo en tu página.')
    } catch {
      toast.error('No se pudo copiar. Cópialo a mano desde «Código para tu página».')
    }
  }

  // Recibe el vídeo completo (no solo su id): si el borrado es de otro vídeo de la lista, la
  // selección actual no se toca. Solo si se borra el que está abierto se limpia la selección.
  const del = async (video: Video) => {
    if (
      !confirm(
        `¿Borrar vídeo ${video.name}, sus configuraciones y todas sus métricas? Esta acción no recupera el vídeo.`
      )
    )
      return
    const ok = await fetch(`/api/${tenant}/evergreen/vsl/videos?id=${video.id}`, { method: 'DELETE' })
      .then((r) => r.ok)
      .catch(() => false)
    if (!ok) {
      toast.error('No se pudo borrar el vídeo')
      return
    }
    toast.success('Vídeo borrado')
    if (selected === video.slug) setSelected(null)
    loadVideos()
  }

  const selectedVideo = videos.find((video) => video.slug === selected) ?? null

  const totales = metrics?.totals
  const caidas = metrics && metrics.totals.plays >= MUESTRA_CAIDAS ? mayoresCaidas(metrics.retention) : []
  const finVideo = metrics?.retention.at(-1)?.sec ?? 0
  const dispositivos = metrics?.devices ?? []
  const totalDispositivos = dispositivos.reduce((n, d) => n + d.n, 0)
  const porcion = (n: number) => (totalDispositivos > 0 ? (n / totalDispositivos) * 100 : 0)
  const conNombre = metrics ? (metrics.leadsOcultos ?? 0) || metrics.leads.length : 0

  return (
    <div className="space-y-4 pb-12">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">VSL</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Dónde deja de mirar la gente cada vídeo?</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedVideo && (
            <Button variant="outline" onClick={() => setEditing(selectedVideo)}>
              Configurar
            </Button>
          )}
          <Button onClick={() => setEditing({ config: { ...DEFAULT_CONFIG } })}>
            <Plus className="mr-1.5 h-4 w-4" /> Nuevo vídeo
          </Button>
        </div>
      </header>

      {loading && videos.length === 0 && (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.55fr]" aria-label="Cargando vídeos">
          <Skeleton className="h-28 rounded-xl lg:h-[430px]" />
          <Skeleton className="h-72 rounded-xl lg:h-full" />
        </div>
      )}

      {!loading && loadError && (
        <div className="flex min-h-72 flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 text-center">
          <AlertTriangle className="mb-3 h-7 w-7 text-destructive" />
          <h2 className="font-semibold text-foreground">No se han podido cargar los vídeos</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Falló la conexión. No significa que no haya.</p>
          <Button className="mt-4" variant="outline" onClick={loadVideos}>
            <RefreshCw className="mr-2 h-4 w-4" /> Reintentar
          </Button>
        </div>
      )}

      {!loading && !loadError && videos.length === 0 && (
        <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 text-center">
          <Video className="mb-3 h-7 w-7 text-muted-foreground" />
          <h2 className="text-lg font-semibold text-foreground">Crea tu primera VSL</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Sube el vídeo, mira cómo queda y copia el código en tu página.
          </p>
          <Button className="mt-5" onClick={() => setEditing({ config: { ...DEFAULT_CONFIG } })}>
            <Plus className="mr-2 h-4 w-4" /> Añadir vídeo
          </Button>
        </div>
      )}

      {editing && (
        <div ref={cajaForm} className="scroll-mt-24">
          <VideoForm
            key={editing.id ?? 'nuevo'}
            initial={editing}
            onClose={() => setEditing(null)}
            onSaved={(v) => {
              setEditing(null)
              setSelected(v.slug)
              loadVideos()
            }}
          />
        </div>
      )}

      {!loadError && selectedVideo && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <select
              aria-label="Vídeo"
              value={selectedVideo.slug}
              onChange={(e) => setSelected(e.target.value)}
              className="h-9 max-w-full rounded-lg border border-border bg-card px-3 text-sm"
            >
              {videos.map((v) => (
                <option key={v.id} value={v.slug}>
                  {v.name}
                </option>
              ))}
            </select>
            <p className="text-sm text-muted-foreground">
              {!selectedVideo.source_url
                ? 'Falta subir el archivo del vídeo'
                : [
                    selectedVideo.duration_seconds > 0 && fmt(selectedVideo.duration_seconds),
                    totales && `${formatNumber(totales.impressions)} visitas a la página del vídeo`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </p>
          </div>

          {metricsLoading && (
            <div className="grid gap-4 lg:grid-cols-[1fr_1.55fr]" aria-label="Cargando análisis">
              <Skeleton className="h-96 rounded-xl" />
              <Skeleton className="h-96 rounded-xl" />
            </div>
          )}

          {metricsError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
            >
              <p className="text-sm text-foreground">No se han podido leer las métricas de este vídeo.</p>
              <Button variant="outline" size="sm" onClick={() => loadMetrics(selectedVideo.slug)}>
                <RefreshCw className="mr-2 h-4 w-4" /> Reintentar
              </Button>
            </div>
          )}

          {metrics && totales && !metricsLoading && (
            <div className="grid gap-4 lg:grid-cols-[1fr_1.55fr]">
              <Tarjeta titulo="Quién lo ve" nota="desde que se publicó">
                {totales.impressions > 0 ? (
                  <EmbudoCinta
                    etapas={[
                      { nombre: 'Llegan', valor: totales.impressions, detalle: 'a la página' },
                      {
                        nombre: 'Le dan al play',
                        valor: totales.plays,
                        detalle: `${formatPercent(totales.playRate, 0)} de quien llega`,
                      },
                      {
                        nombre: 'Lo terminan',
                        valor: totales.completed,
                        detalle: totales.plays > 0 ? `${formatPercent(totales.completionRate, 0)} de los plays` : '—',
                      },
                    ]}
                  />
                ) : (
                  <p className="py-14 text-center text-sm text-muted-foreground">
                    Aún no ha llegado nadie. Copia el código en tu página para empezar a medir.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setViendo(true)}
                  disabled={!selectedVideo.source_url}
                  className="mt-4 flex w-full items-center gap-4 rounded-xl border border-border p-3 text-left transition-colors hover:border-brand-500/60 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Miniatura video={selectedVideo} />
                  <span>
                    <span className="block text-sm text-foreground">Ver el vídeo</span>
                    <span className="block text-xs text-muted-foreground">
                      {selectedVideo.source_url ? 'No altera las métricas' : 'Sin fuente: súbelo en Configurar'}
                    </span>
                  </span>
                </button>
              </Tarjeta>

              <Tarjeta
                titulo="Dónde se van"
                nota={totales.plays > 0 ? `ven de media el ${formatPercent(totales.avgPercent, 0)}` : undefined}
              >
                {totales.plays > 0 && metrics.retention.length > 1 ? (
                  <>
                    <div className="mt-4 h-72 lg:h-[21rem]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={metrics.retention} margin={{ top: 12, right: 18, left: -8, bottom: 0 }}>
                          <defs>
                            <Degradado id="retention-fill" color={BLUE} />
                          </defs>
                          <Rejilla />
                          <EjeX
                            dataKey="sec"
                            type="number"
                            domain={[0, finVideo]}
                            ticks={[0, 0.25, 0.5, 0.75, 1].map((x) => Math.round(x * finVideo))}
                            interval={0}
                            tickFormatter={fmt}
                          />
                          <EjeY domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(value) => `${value}%`} />
                          <Globo
                            formato={(v, _n, p) =>
                              `${v}% · ${formatNumber((p as { viewers: number }).viewers)} reproducciones`
                            }
                            etiqueta={(l) => `Min ${fmt(Number(l))}`}
                          />
                          {caidas.map((c) => (
                            <ReferenceLine key={c.sec} x={c.sec} stroke={TONO.ambar} strokeDasharray="4 4" />
                          ))}
                          <Area
                            type="monotone"
                            dataKey="pct"
                            name="Siguen mirando"
                            activeDot={puntoActivo(BLUE)}
                            stroke={BLUE}
                            strokeWidth={2.5}
                            fill="url(#retention-fill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    {caidas.length > 0 && (
                      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm" style={{ color: TONO.ambar }}>
                        {caidas.map((c) => (
                          <span key={c.sec}>
                            De {fmt(c.desde)} a {fmt(c.sec)} se van {Math.round(c.perdidos)} de cada 100
                          </span>
                        ))}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {metrics.trackingHealth?.note ?? 'Histórico aproximado anterior al tracking por intervalos.'}
                    </p>
                  </>
                ) : (
                  <p className="py-24 text-center text-sm text-muted-foreground">
                    La curva aparece con las primeras reproducciones.
                  </p>
                )}
              </Tarjeta>
            </div>
          )}

          <ComparativaHitos
            tenant={tenant}
            videos={videos}
            selected={selectedVideo.slug}
            onSelect={setSelected}
            acciones={(video) => [
              { texto: 'Configurar', onClick: () => setEditing(video) },
              { texto: 'Copiar código', disabled: !video.source_url, onClick: () => void copiarCodigo(video.slug) },
              { texto: 'Borrar', peligro: true, onClick: () => void del(video) },
            ]}
          />

          {metrics && !metricsLoading && (
            <>
              <Plegado
                titulo="Personas que lo vieron"
                resumen={conNombre > 0 ? `${formatNumber(conNombre)} con nombre` : 'nadie con nombre todavía'}
              >
                <div className="space-y-5 px-5 pb-5">
                  {(metrics.leadsOcultos ?? 0) > 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Hay {formatNumber(metrics.leadsOcultos ?? 0)} personas con nombre. Para ver quiénes son hace falta
                      acceso a Contactos.
                    </p>
                  ) : metrics.leads.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Para saber quién lo vio, tu página tiene que avisar cuando alguien deja su email: mira la última
                      línea del código.
                    </p>
                  ) : (
                    <Tabla columnas={['Persona', 'Visto', 'Hasta dónde llegó']} minimo="min-w-[480px]">
                      {metrics.leads.map((lead) => (
                        <tr key={`${lead.email}-${lead.updatedAt}`} className="border-b border-border/50 last:border-0">
                          <td className="p-3">
                            <Persona
                              href={null}
                              nombre={lead.name || lead.email}
                              detalle={lead.name ? lead.email : undefined}
                            />
                          </td>
                          <td className="p-3">
                            <BarraPct valor={lead.pct} tono={lead.reachedEnd ? 'verde' : 'marca'} />
                          </td>
                          <td className="p-3 tabular-nums">
                            {lead.reachedEnd ? <Estado tono="verde">Al final</Estado> : fmt(lead.maxPosition)}
                          </td>
                        </tr>
                      ))}
                    </Tabla>
                  )}
                  {(metrics.heatmaps?.length ?? 0) > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">Qué trozos vio cada uno</h3>
                      <p className="text-xs text-muted-foreground">
                        Las últimas reproducciones; los huecos son segundos no vistos.
                      </p>
                      <ul className="mt-3 space-y-3">
                        {(metrics.heatmaps ?? []).map((heatmap) => (
                          <li key={heatmap.playbackId}>
                            <p className="flex items-baseline justify-between gap-3 text-sm">
                              <span className="min-w-0 truncate text-foreground">
                                {heatmap.viewer}{' '}
                                <span className="text-xs text-muted-foreground">
                                  · {formatDateTime(heatmap.startedAt)}
                                </span>
                              </span>
                              <span className="shrink-0 tabular-nums">{heatmap.watchedPercent}% visto</span>
                            </p>
                            <div
                              className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-foreground/10"
                              aria-hidden
                            >
                              {heatmap.intervals.map((interval, index) => {
                                const duration = Math.max(1, heatmap.duration)
                                const left = Math.min(100, (interval.start / duration) * 100)
                                const width = Math.max(
                                  0.35,
                                  Math.min(100 - left, ((interval.end - interval.start) / duration) * 100)
                                )
                                return (
                                  <span
                                    key={`${interval.start}-${interval.end}-${index}`}
                                    className="absolute inset-y-0 bg-brand-500"
                                    style={{ left: `${left}%`, width: `${width}%` }}
                                  />
                                )
                              })}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Plegado>

              <Plegado
                titulo="Móvil y ordenador"
                resumen={
                  dispositivos[0]
                    ? `${formatPercent(porcion(dispositivos[0].n), 0)} ${DISPOSITIVO[dispositivos[0].device]?.toLowerCase() ?? dispositivos[0].device}`
                    : 'sin datos'
                }
              >
                <ul className="space-y-3 px-5 pb-5 text-sm">
                  {dispositivos.map((d) => (
                    <li key={d.device} className="flex items-center justify-between gap-3">
                      <span className="text-foreground">{DISPOSITIVO[d.device] ?? d.device}</span>
                      <BarraPct valor={porcion(d.n)} />
                    </li>
                  ))}
                </ul>
              </Plegado>
            </>
          )}

          <Plegado
            titulo="Código para tu página"
            resumen={selectedVideo.source_url ? selectedVideo.name : 'primero sube el vídeo'}
          >
            <div className="space-y-3 px-5 pb-5">
              {!selectedVideo.source_url && (
                <p className="text-sm text-amber-400">
                  Sube antes el vídeo: si pegas ya el código, tu página enseñará un aviso en vez del vídeo.
                </p>
              )}
              <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-background/70 p-4 text-xs leading-relaxed text-foreground">
                <code>{snippet(selectedVideo.slug)}</code>
              </pre>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copiarCodigo(selectedVideo.slug)}
                disabled={!selectedVideo.source_url}
              >
                <Copy className="mr-2 h-4 w-4" /> Copiar código
              </Button>
            </div>
          </Plegado>

          <Dialog open={viendo} onOpenChange={setViendo}>
            <DialogContent className="sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>{selectedVideo.name}</DialogTitle>
                <DialogDescription>Así lo ve la gente. Verlo aquí no altera las métricas.</DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-xl bg-black">
                <VslPlayer
                  key={selectedVideo.id}
                  preview
                  video={{
                    tenant,
                    slug: selectedVideo.slug,
                    source_url: selectedVideo.source_url,
                    poster_url: selectedVideo.poster_url,
                    duration_seconds: selectedVideo.duration_seconds,
                    config: selectedVideo.config,
                  }}
                />
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}

const DISPOSITIVO: Record<string, string> = {
  mobile: 'En móvil',
  desktop: 'En ordenador',
  tablet: 'En tableta',
  desconocido: 'Sin identificar',
}

/** Miniatura del vídeo; al pasar por encima se mueve, si el proveedor da una versión animada. */
function Miniatura({ video }: { video: Video }) {
  const [encima, setEncima] = useState(false)
  const derived = derivadosDeSource(video.source_url)
  const imagen = (encima && derived.preview) || derived.thumbnail || video.poster_url
  return (
    <span
      className="relative flex aspect-video w-20 shrink-0 items-center justify-center overflow-hidden rounded-md bg-gradient-to-br from-brand-500/35 to-card"
      onMouseEnter={() => setEncima(true)}
      onMouseLeave={() => setEncima(false)}
    >
      {imagen ? (
        // Miniatura de 80px: next/image no añade nada a este tamaño y el src cambia al pasar por encima.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imagen} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <Play className="h-4 w-4 fill-current text-foreground/60" />
      )}
    </span>
  )
}

// Todos los vídeos, con sus hitos (25/50/95 %) al lado. Fue el SQL a mano de docs/VSL_AB_OCT26.md; vive en la ruta
// `vsl/ab-comparativa`. «—» no es cero: sin reproducciones el hito no tiene muestra.
interface ComparativaFila {
  slug: string
  name: string
  impresiones: number
  plays: number
  playRatePct: number | null
  visto25Pct: number | null
  visto50Pct: number | null
  visto95Pct: number | null
  pctMedio: number | null
}

function ComparativaHitos({
  tenant,
  videos,
  selected,
  onSelect,
  acciones,
}: {
  tenant: string
  videos: Video[]
  selected: string
  onSelect: (slug: string) => void
  acciones: (video: Video) => AccionFila[]
}) {
  const [filas, setFilas] = useState<ComparativaFila[] | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(false)
      try {
        const r = await fetch(`/api/${tenant}/evergreen/vsl/ab-comparativa`)
        if (!r.ok) throw new Error('No se pudo calcular la comparativa')
        const d = await r.json()
        if (!signal?.aborted) setFilas(d.videos || [])
      } catch {
        if (!signal?.aborted) setError(true)
      }
    },
    [tenant]
  )

  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load])

  const hito = (n: number | null | undefined) => (n === undefined || n === null ? '—' : formatPercent(n, 0))

  return (
    <div className="space-y-2">
      <Tabla
        columnas={['Vídeo', 'Llegan', 'Le dan al play', 'Ven un cuarto', 'La mitad', 'Casi todo', '']}
        minimo="min-w-[820px]"
      >
        {videos.length === 0 && <FilaVacia columnas={7}>Aún no hay vídeos.</FilaVacia>}
        {videos.map((video) => {
          const f = filas?.find((x) => x.slug === video.slug)
          return (
            <FilaFicha
              key={video.id}
              href={null}
              onAbrir={() => onSelect(video.slug)}
              className={video.slug === selected ? 'bg-card/60' : undefined}
            >
              <td className="p-3">
                <div className="flex items-center gap-3">
                  <Miniatura video={video} />
                  <Persona
                    href={null}
                    onAbrir={() => onSelect(video.slug)}
                    nombre={video.name}
                    detalle={
                      !video.source_url
                        ? 'Sin fuente'
                        : [
                            video.duration_seconds > 0 && fmt(video.duration_seconds),
                            video.slug.includes('vsl-ab-') && 'experimento',
                          ]
                            .filter(Boolean)
                            .join(' · ') || undefined
                    }
                  />
                </div>
              </td>
              <td className="p-3 tabular-nums">{f ? formatNumber(f.impresiones) : '—'}</td>
              <td className="p-3">{f && f.playRatePct !== null ? <BarraPct valor={f.playRatePct} /> : '—'}</td>
              <td className="p-3 tabular-nums">{hito(f?.visto25Pct)}</td>
              <td className="p-3 tabular-nums">{hito(f?.visto50Pct)}</td>
              <td className="p-3 tabular-nums">{hito(f?.visto95Pct)}</td>
              <td className="p-3 text-right">
                <MenuFila etiqueta={`Acciones de ${video.name}`} acciones={acciones(video)} />
              </td>
            </FilaFicha>
          )
        })}
      </Tabla>
      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          No se pudo calcular la comparativa ahora mismo.
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="mr-2 h-4 w-4" /> Reintentar
          </Button>
        </p>
      )}
    </div>
  )
}

// ---- Formulario de alta / edición -----------------------------------------
function VideoForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: Partial<Video>
  onClose: () => void
  onSaved: (v: Video) => void
}) {
  const tenant = useTenant()
  const [name, setName] = useState(initial.name || '')
  const [sourceUrl, setSourceUrl] = useState(initial.source_url || '')
  const [posterUrl, setPosterUrl] = useState(initial.poster_url || '')
  const [duration, setDuration] = useState(initial.duration_seconds || 0)
  const [config, setConfig] = useState<VslConfig>({ ...DEFAULT_CONFIG, ...(initial.config || {}) })
  const [uploading, setUploading] = useState<'video' | 'poster' | null>(null)
  const [progreso, setProgreso] = useState<number | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const setCfg = <K extends keyof VslConfig>(key: K, value: VslConfig[K]) =>
    setConfig((current) => ({ ...current, [key]: value }))

  const readDuration = (file: File) =>
    new Promise<number>((resolve) => {
      const el = document.createElement('video')
      el.preload = 'metadata'
      el.onloadedmetadata = () => resolve(el.duration || 0)
      el.onerror = () => resolve(0)
      el.src = URL.createObjectURL(file)
    })

  const onFile = async (file: File, kind: 'video' | 'poster') => {
    setErr(null)
    setAviso(null)
    setUploading(kind)
    try {
      if (kind === 'video') {
        const d = await readDuration(file)
        if (d) setDuration(Math.round(d))
        // Con Bunny configurado el vídeo va a Bunny Stream (HLS por CDN); si no, a la vía anterior,
        // que explica qué falta. Ver lib/vsl/bunny.ts.
        if (await bunnyConfigurado(tenant)) {
          setProgreso(0)
          const { playlist, miniatura } = await subirVideoABunny(tenant, file, setProgreso)
          setSourceUrl(playlist)
          if (!posterUrl) setPosterUrl(miniatura)
          setAviso(
            'Subido a Bunny. Ahora lo está procesando: tardará unos minutos en poder reproducirse. Puedes guardar ya.'
          )
          return
        }
      }
      const blob = await upload(file.name, file, {
        access: 'public',
        handleUploadUrl: `/api/${tenant}/evergreen/vsl/upload`,
        contentType: file.type,
      })
      if (kind === 'video') setSourceUrl(blob.url)
      else setPosterUrl(blob.url)
    } catch (e) {
      setErr((e as Error).message || 'No se pudo subir el archivo. Puedes pegar el enlace del vídeo en su lugar.')
    } finally {
      setUploading(null)
      setProgreso(null)
    }
  }

  const save = async () => {
    setErr(null)
    // No es un bloqueo duro (una subida a Bunny puede seguir procesando y aun así conviene guardar
    // el resto de la configuración), pero sí una confirmación explícita: guardar así deja el vídeo
    // en un estado en el que su embed público muestra "sin fuente configurada" hasta que se complete.
    if (
      !sourceUrl.trim() &&
      !confirm(
        'Este vídeo no tiene ningún archivo ni URL de fuente todavía. Si lo guardas así, su código de embed no reproducirá nada hasta que subas el vídeo. ¿Guardar de todas formas?'
      )
    ) {
      return
    }
    setSaving(true)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/vsl/videos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initial.id,
          name,
          source_url: sourceUrl,
          poster_url: posterUrl,
          duration_seconds: duration,
          config,
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Error al guardar')
      onSaved(d.video)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="dashboard-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base text-foreground">{initial.id ? 'Editar vídeo' : 'Nuevo vídeo'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label className="text-foreground">Nombre</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VSL principal"
            className="mt-1 bg-black/30"
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label className="text-foreground">Vídeo</Label>
            <div className="mt-1 flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-foreground hover:border-white/30">
                {uploading === 'video' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Subir archivo
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], 'video')}
                />
              </label>
            </div>
            <Input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="…o pega una URL (.mp4 o .m3u8 de Bunny)"
              className="mt-2 bg-black/30 text-xs"
            />
            {progreso !== null && (
              <p className="mt-1 text-xs text-muted-foreground" role="status">
                Subiendo a Bunny… {progreso}%
              </p>
            )}
            {aviso && (
              <p className="mt-1 text-xs text-muted-foreground" role="status">
                {aviso}
              </p>
            )}
            {duration > 0 && <p className="mt-1 text-xs text-muted-foreground">Duración: {fmt(duration)}</p>}
          </div>

          <div>
            <Label className="text-foreground">Portada y play</Label>
            <div className="mt-1 flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-foreground hover:border-white/30">
                {uploading === 'poster' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Subir imagen
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], 'poster')}
                />
              </label>
            </div>
            <Input
              value={posterUrl}
              onChange={(e) => setPosterUrl(e.target.value)}
              placeholder="…o URL de imagen"
              className="mt-2 bg-black/30 text-xs"
            />
            <div className="mt-3 space-y-2 rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-foreground">Miniatura dinámica</p>
                  <p className="text-xs text-muted-foreground">Bunny muestra un fragmento corto sin cargar el vídeo.</p>
                </div>
                <select
                  value={config.thumbnailMode}
                  onChange={(e) => setCfg('thumbnailMode', e.target.value as VslConfig['thumbnailMode'])}
                  className="rounded-md border border-white/15 bg-black/30 px-2.5 py-1.5 text-sm text-foreground"
                >
                  <option value="animated">Dinámica</option>
                  <option value="static">Imagen fija</option>
                </select>
              </div>
              {config.thumbnailMode === 'animated' && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Qué se muestra en movimiento
                  </Label>
                  <select
                    value={config.animationSource}
                    onChange={(e) => setCfg('animationSource', e.target.value as VslConfig['animationSource'])}
                    className="w-full rounded-md border border-white/15 bg-black/30 px-2.5 py-1.5 text-sm text-foreground"
                  >
                    <option value="bunny">Recorte automático de Bunny (miniatura WebP ligera)</option>
                    <option value="custom">Segmento elegido — vídeo real, máxima calidad</option>
                  </select>
                  {config.animationSource === 'custom' &&
                    (duration > 0 ? (
                      <div className="space-y-3 rounded-md border border-white/10 bg-black/25 p-3">
                        <div>
                          <div className="flex items-center justify-between text-sm text-foreground">
                            <span>El bucle empieza en el segundo</span>
                            <span className="tabular-nums font-medium">{config.previewStartSeconds}s</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, duration - 1)}
                            step={1}
                            value={Math.min(config.previewStartSeconds, Math.max(0, duration - 1))}
                            onChange={(e) => setCfg('previewStartSeconds', Number(e.target.value))}
                            className="mt-1 w-full cursor-pointer"
                            aria-label="Segundo en el que empieza el bucle dinámico"
                          />
                          <p className="text-xs text-muted-foreground">
                            De 0 a {fmt(duration)} de vídeo — la vista previa de abajo enseña el bucle en vivo.
                          </p>
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-sm text-foreground">
                            <span>Duración del bucle</span>
                            <span className="tabular-nums font-medium">{config.previewSeconds}s</span>
                          </div>
                          <input
                            type="range"
                            min={2}
                            max={12}
                            step={1}
                            value={config.previewSeconds}
                            onChange={(e) => setCfg('previewSeconds', Number(e.target.value))}
                            className="mt-1 w-full cursor-pointer"
                            aria-label="Duración en segundos del bucle dinámico"
                          />
                          <p className="text-xs text-muted-foreground">
                            Se repite en el póster sin descargar el vídeo completo (2-12 s).
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Sube el vídeo para poder ir al segundo exacto del bucle.
                      </p>
                    ))}
                </div>
              )}
              <Input
                value={config.thumbnailText}
                onChange={(e) => setCfg('thumbnailText', e.target.value.slice(0, 90))}
                placeholder="Texto opcional sobre la portada"
                maxLength={90}
                className="bg-black/30 text-sm"
              />
              <label className="flex items-center gap-2 text-sm text-foreground">
                <Checkbox
                  checked={config.showDurationOnPlay}
                  onCheckedChange={(v) => setCfg('showDurationOnPlay', !!v)}
                />
                Mostrar duración junto al botón de play
              </label>
              {config.thumbnailMode === 'animated' &&
                config.animationSource === 'bunny' &&
                !derivadosDeSource(sourceUrl).preview &&
                sourceUrl && (
                  <p className="text-xs text-amber-300">
                    El recorte automático de Bunny necesita una fuente Bunny. Para otras fuentes elige «Segmento
                    elegido» (funciona con mp4 y .m3u8) o usa la imagen fija.
                  </p>
                )}
              {config.autoplay && (
                <p className="text-xs text-amber-300">
                  Autoplay reproduce el vídeo directamente y oculta la portada. Desactívalo para mostrar la miniatura y
                  el botón de play.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Vista previa en vivo: el mismo VslPlayer que verá quien visite la landing, con la config
            actual del formulario (colores, CTA, autoplay…) aplicada en tiempo real. `preview` corta
            toda escritura de tracking/localStorage — mirar el propio vídeo no puede sumar una
            impresión falsa a sus métricas. Sin esto, la única forma de ver cómo queda era guardar,
            copiar el embed y pegarlo en otra página. */}
        <div>
          <Label className="text-foreground">Vista previa</Label>
          {sourceUrl.trim() ? (
            <div className="mt-1 overflow-hidden rounded-lg">
              <VslPlayer
                key={`${initial.id || 'new'}:${sourceUrl}`}
                preview
                video={{
                  tenant,
                  slug: initial.slug || 'preview',
                  source_url: sourceUrl,
                  poster_url: posterUrl || null,
                  duration_seconds: duration,
                  config,
                }}
              />
            </div>
          ) : (
            <div className="mt-1 flex aspect-video items-center justify-center rounded-lg border border-dashed border-white/15 bg-black/20 text-sm text-muted-foreground">
              Sube o pega la fuente del vídeo para ver aquí la vista previa.
            </div>
          )}
        </div>

        {/* Config del reproductor */}
        <div className="grid gap-4 rounded-lg bg-black/20 p-3 md:grid-cols-2">
          <div className="flex items-center gap-3">
            <Label className="text-foreground">Color de la barra</Label>
            <input
              type="color"
              value={config.barColor}
              onChange={(e) => setCfg('barColor', e.target.value)}
              className="h-8 w-12 cursor-pointer rounded bg-transparent"
            />
          </div>
          <div className="flex items-center gap-3">
            <Label className="text-foreground">Color del botón</Label>
            <input
              type="color"
              value={config.primaryColor}
              onChange={(e) => setCfg('primaryColor', e.target.value)}
              className="h-8 w-12 cursor-pointer rounded bg-transparent"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.showBar} onCheckedChange={(v) => setCfg('showBar', !!v)} /> Mostrar barra de
            progreso
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.autoplay} onCheckedChange={(v) => setCfg('autoplay', !!v)} /> Autoplay
            (silenciado)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.tryAudioAutoplay} onCheckedChange={(v) => setCfg('tryAudioAutoplay', !!v)} />{' '}
            Intentar autoplay con sonido (fallback a mute en Chrome)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.restartOnUnmute} onCheckedChange={(v) => setCfg('restartOnUnmute', !!v)} />{' '}
            Reiniciar desde el inicio al activar el sonido (no perder el hook)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.lockSeek} onCheckedChange={(v) => setCfg('lockSeek', !!v)} /> Impedir adelantar el
            vídeo
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.fakeProgress} onCheckedChange={(v) => setCfg('fakeProgress', !!v)} /> Barra
            acelerada (sensación de que queda poco)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.loop} onCheckedChange={(v) => setCfg('loop', !!v)} /> Repetir en bucle al terminar
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.showCentralPlay} onCheckedChange={(v) => setCfg('showCentralPlay', !!v)} /> Botón
            play central al pausar
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <Checkbox checked={config.showFullscreenBtn} onCheckedChange={(v) => setCfg('showFullscreenBtn', !!v)} />{' '}
            Botón de pantalla completa
          </label>

          {/* Prueba social */}
          <div className="md:col-span-2 border-t border-white/10 pt-3">
            <Label className="text-foreground">Contador de prueba social</Label>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <select
                value={config.socialProof}
                onChange={(e) => setCfg('socialProof', e.target.value as VslConfig['socialProof'])}
                className="rounded-md border border-white/15 bg-black/30 px-2 py-1.5 text-sm text-foreground"
              >
                <option value="off">Desactivado</option>
                <option value="fake">Inventado (para el VSL)</option>
                <option value="real">Real (para la app / herramienta)</option>
              </select>
              {config.socialProof === 'fake' && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>Viendo ahora:</span>
                  <Input
                    type="number"
                    value={config.spViewersMin}
                    onChange={(e) => setCfg('spViewersMin', Number(e.target.value))}
                    className="h-8 w-16 bg-black/30"
                  />
                  <span>a</span>
                  <Input
                    type="number"
                    value={config.spViewersMax}
                    onChange={(e) => setCfg('spViewersMax', Number(e.target.value))}
                    className="h-8 w-16 bg-black/30"
                  />
                  <span className="ml-2">Ya lo vieron (base):</span>
                  <Input
                    type="number"
                    value={config.spWatchedBase}
                    onChange={(e) => setCfg('spWatchedBase', Number(e.target.value))}
                    className="h-8 w-24 bg-black/30"
                  />
                </div>
              )}
              {config.socialProof === 'real' && (
                <span className="text-xs text-muted-foreground">
                  Usa sesiones reales del propio VSL (viendo ahora = actividad de los últimos 15s).
                </span>
              )}
            </div>
          </div>

          {/* Gancho de recuperación (idea 6) */}
          <div className="md:col-span-2 border-t border-white/10 pt-3">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox checked={config.exitHook} onCheckedChange={(v) => setCfg('exitHook', !!v)} /> Gancho al pausar /
              intentar salir (recuperación)
            </label>
            {config.exitHook && (
              <Input
                value={config.exitHookText}
                onChange={(e) => setCfg('exitHookText', e.target.value)}
                placeholder="Mensaje del gancho…"
                className="mt-2 bg-black/30 text-sm"
              />
            )}
          </div>

          {/* CTA programado (paridad Vidalytics): botón en un % del vídeo con auto-pausa opcional */}
          <div className="md:col-span-2 border-t border-white/10 pt-3">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox checked={config.ctaEnabled} onCheckedChange={(v) => setCfg('ctaEnabled', !!v)} /> Mostrar un
              botón de acción en un momento del vídeo
            </label>
            {config.ctaEnabled && (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <Input
                  value={config.ctaText}
                  onChange={(e) => setCfg('ctaText', e.target.value)}
                  placeholder="Texto del botón (p. ej. Reservar llamada)"
                  className="bg-black/30 text-sm"
                />
                <Input
                  value={config.ctaUrl}
                  onChange={(e) => setCfg('ctaUrl', e.target.value)}
                  placeholder="URL de destino (p. ej. https://… o /calendly/…)"
                  className="bg-black/30 text-sm"
                />
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <span className="whitespace-nowrap">Aparece en:</span>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={config.ctaAtPercent}
                    onChange={(e) => setCfg('ctaAtPercent', Math.min(100, Math.max(0, Number(e.target.value))))}
                    className="h-8 w-20 bg-black/30"
                  />
                  <span className="text-muted-foreground">% del vídeo</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox checked={config.ctaPause} onCheckedChange={(v) => setCfg('ctaPause', !!v)} /> Pausar el
                  vídeo cuando aparece
                </label>
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox checked={config.ctaOnce} onCheckedChange={(v) => setCfg('ctaOnce', !!v)} /> Cerrable (si el
                  usuario lo cierra no vuelve hasta recargar)
                </label>
              </div>
            )}
          </div>
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving || !name} style={{ backgroundColor: BLUE }}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Guardar
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
