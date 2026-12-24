'use client'

// Long form › Rendimiento: los vídeos largos del canal de YouTube (más de 3 minutos), cada uno con
// cuántas veces superó la mediana del canal y una revisión de su título, descripción y capítulos. Arriba,
// UNA sola cosa que arreglar primero (como /yt-audit: un arreglo, no veinte).

import { KPICard } from '@/components/os/DashboardKPICard'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  CheckCircle2,
  CircleAlert,
  Clock,
  ExternalLink,
  Eye,
  MonitorPlay,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber, cn } from '@/lib/utils'
import {
  esLongForm,
  formatoDuracion,
  multiplosCanal,
  revisarVideo,
  type Comprobacion,
  type VideoCanal,
} from '@/lib/youtube/long-form'
import { SacarClips } from '@/components/content/SacarClips'
import { BotonVersion, EditorVersion, useReferenciasUsadas, type Referencia } from '@/components/social/HacerVersion'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { CabeceraPagina, ChipNota } from '@/components/video/SeccionVideo'
import { GraficaPackaging, GraficaViewsLargos, type PuntoLargo } from '@/components/video/GraficasVideo'

type Respuesta =
  | { conectado: false }
  | {
      conectado: true
      canal?: { titulo: string; suscriptores: number | null; vistas: number | null }
      videos?: VideoCanal[]
      error?: string
    }

type Orden = 'recientes' | 'views' | 'arreglar'

const compacto = (n: number | null | undefined) =>
  n == null ? '—' : formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 })
const fecha = (s: string | null) =>
  s ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(s)) : '—'
const multiplo = (x: number) => `${formatNumber(x, { maximumFractionDigits: 1 })}×`

const ICONO: Record<Comprobacion['estado'], React.ReactNode> = {
  bien: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
  mejorable: <CircleAlert className="h-4 w-4 text-amber-400" />,
  mal: <XCircle className="h-4 w-4 text-red-400" />,
}

export function LongFormWorkspace() {
  const tenant = useTenant()
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [cargando, setCargando] = useState(true)
  const [orden, setOrden] = useState<Orden>('recientes')
  const [abierto, setAbierto] = useState<string | null>(null)
  const [clipsDe, setClipsDe] = useState<VideoCanal | null>(null)
  const [version, setVersion] = useState<Referencia | null>(null)
  const { usadas, recargar } = useReferenciasUsadas()

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setCargando(true)
      try {
        const res = await fetch(`/api/${tenant}/evergreen/youtube/videos`, { signal })
        const json = (await res.json().catch(() => ({}))) as Partial<Respuesta> & { error?: string }
        // Un 401/403/500 sin «conectado» no es «canal sin conectar»: se enseña el error.
        if (typeof json.conectado !== 'boolean')
          setDatos({ conectado: true, error: json.error || `No se pudo leer el canal (HTTP ${res.status}).` })
        else setDatos(json as Respuesta)
      } catch (e) {
        if ((e as Error).name !== 'AbortError')
          setDatos({ conectado: true, error: 'No se pudo contactar con el servidor.' })
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [tenant]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar])

  const largos = useMemo(() => (datos?.conectado ? (datos.videos || []).filter(esLongForm) : []), [datos])
  const { mediana, multiplo: mult } = useMemo(() => multiplosCanal(largos), [largos])
  const revisiones = useMemo(() => new Map(largos.map((v) => [v.id, revisarVideo(v)])), [largos])
  const filas = useMemo(
    () =>
      [...largos].sort((a, b) =>
        orden === 'views'
          ? (b.views ?? -1) - (a.views ?? -1)
          : orden === 'arreglar'
            ? revisiones.get(a.id)!.nota - revisiones.get(b.id)!.nota
            : Date.parse(b.publicado || '0') - Date.parse(a.publicado || '0')
      ),
    [largos, orden, revisiones]
  )
  // Arreglar primero: el peor revisado entre los 10 más recientes (lo reciente aún puede cambiar de rumbo).
  const primero = useMemo(() => {
    const recientes = [...largos]
      .sort((a, b) => Date.parse(b.publicado || '0') - Date.parse(a.publicado || '0'))
      .slice(0, 10)
    const peor = recientes.sort((a, b) => revisiones.get(a.id)!.nota - revisiones.get(b.id)!.nota)[0]
    if (!peor) return null
    const rev = revisiones.get(peor.id)!
    const fallo =
      rev.comprobaciones.find((c) => c.estado === 'mal') || rev.comprobaciones.find((c) => c.estado === 'mejorable')
    return fallo ? { video: peor, fallo } : null
  }, [largos, revisiones])

  // Serie de la gráfica: los 15 últimos vídeos largos en orden de publicación (izquierda = más antiguo).
  const serie: PuntoLargo[] = useMemo(
    () =>
      [...largos]
        .filter((v) => v.views != null)
        .sort((a, b) => Date.parse(a.publicado || '0') - Date.parse(b.publicado || '0'))
        .slice(-15)
        .map((v) => ({
          etiqueta: fecha(v.publicado).replace(/ \d{4}$/, ''),
          titulo: v.titulo,
          views: v.views!,
          multiplo: mult.get(v.id) ?? null,
        })),
    [largos, mult]
  )
  const notaMedia = largos.length
    ? Math.round(largos.reduce((s, v) => s + revisiones.get(v.id)!.nota, 0) / largos.length)
    : null
  const mejor = [...mult.entries()].sort((a, b) => b[1] - a[1])[0]
  const abiertoVideo = abierto ? largos.find((v) => v.id === abierto) : null
  const abiertoRev = abiertoVideo ? revisiones.get(abiertoVideo.id) : null

  const cabecera = (
    <CabeceraPagina
      icon={MonitorPlay}
      color="text-red-500"
      titulo="Long form"
      subtitulo={
        datos?.conectado && datos.canal
          ? `Vídeos largos de ${datos.canal.titulo}: cuánto rinde cada uno frente a tu mediana y qué arreglar.`
          : 'Vídeos largos de tu canal de YouTube: cuánto rinde cada uno y qué arreglar.'
      }
      acciones={
        datos?.conectado ? (
          <button
            onClick={() => void cargar()}
            disabled={cargando}
            className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-foreground hover:bg-muted/70 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-4 w-4', cargando && 'animate-spin')} /> Actualizar
          </button>
        ) : undefined
      }
    />
  )

  if (cargando && !datos)
    return (
      <div className="space-y-6">
        {cabecera}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )

  if (!datos?.conectado)
    return (
      <div className="space-y-6">
        {cabecera}
        <EmptyState
          icon={MonitorPlay}
          title="Conecta tu canal de YouTube"
          description="En Configuración › Integraciones › YouTube pulsa «Conectar canal y analíticas» y elige la cuenta de Google del canal. Solo es lectura: no se publica nada."
          action={
            <Link
              href={`/${tenant}/settings/integraciones`}
              className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground hover:opacity-90"
            >
              Conectar YouTube
            </Link>
          }
        />
      </div>
    )

  return (
    <div className="space-y-6">
      {cabecera}
      {datos.error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {datos.error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KPICard title="Vídeos largos" value={formatNumber(largos.length)} description="de los 50 últimos" />
        <KPICard title="Views (vídeos largos)" value={compacto(largos.reduce((s, v) => s + (v.views || 0), 0))} />
        <KPICard
          title="Mediana de views"
          value={mediana == null ? '—' : compacto(mediana)}
          description={mediana == null ? 'hacen falta 4 vídeos' : 'tu vídeo «normal»'}
        />
        <KPICard title="Mejor vídeo" value={mejor ? multiplo(mejor[1]) : '—'} description="veces tu mediana" />
        <KPICard
          title="Nota de packaging"
          value={notaMedia == null ? '—' : String(notaMedia)}
          description="título, descripción y capítulos"
        />
      </div>

      {primero && (
        <button
          onClick={() => setAbierto(primero.video.id)}
          className="flex w-full items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-left hover:bg-amber-500/10"
        >
          <Wrench className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">Arregla esto primero</p>
            <p className="mt-0.5 truncate text-sm font-medium text-foreground">{primero.video.titulo}</p>
            <p className="text-xs text-muted-foreground">
              {primero.fallo.titulo}: {primero.fallo.detalle[0]}
            </p>
          </div>
        </button>
      )}

      {largos.length >= 2 && (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <GraficaViewsLargos puntos={serie} medianaCanal={mediana} />
          <GraficaPackaging revisiones={largos.map((v) => revisiones.get(v.id)!)} />
        </div>
      )}

      {largos.length === 0 ? (
        <EmptyState
          icon={MonitorPlay}
          title="No hay vídeos largos en tus 50 últimas subidas"
          description="Aquí salen los vídeos de más de 3 minutos. Los Shorts se ven en Vídeos cortos."
        />
      ) : (
        <>
          <div role="group" aria-label="Ordenar vídeos" className="flex w-fit rounded-lg bg-muted p-0.5 text-xs">
            {(
              [
                ['recientes', 'Recientes'],
                ['views', 'Más vistos'],
                ['arreglar', 'Por arreglar'],
              ] as [Orden, string][]
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => setOrden(k)}
                aria-pressed={orden === k}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium',
                  orden === k ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filas.map((v) => {
              const rev = revisiones.get(v.id)!
              const m = mult.get(v.id)
              return (
                <div
                  key={v.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-card/50 hover:border-brand-500/40"
                >
                  <button onClick={() => setAbierto(v.id)} className="flex flex-1 flex-col text-left">
                    <div className="relative aspect-video w-full bg-muted">
                      {v.miniatura && (
                        // eslint-disable-next-line @next/next/no-img-element -- miniatura externa de YouTube, sin optimizar a propósito
                        <img src={v.miniatura} alt="" className="h-full w-full object-cover" loading="lazy" />
                      )}
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-3xs font-medium text-white">
                        {formatoDuracion(v.duracionSeg)}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col p-3">
                      <p className="line-clamp-2 text-sm font-medium text-foreground">{v.titulo}</p>
                      <p className="mt-0.5 text-3xs text-muted-foreground">{fecha(v.publicado)}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-3xs">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">
                          {compacto(v.views)} views
                        </span>
                        {m != null && (
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5',
                              m >= 2
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : m < 0.5
                                  ? 'bg-red-500/10 text-red-300'
                                  : 'bg-muted text-muted-foreground'
                            )}
                            title="Views divididas entre la mediana del canal"
                          >
                            {multiplo(m)} lo normal
                          </span>
                        )}
                        <ChipNota etiqueta="Packaging" nota={rev.nota} />
                      </div>
                    </div>
                  </button>
                  <div className="flex flex-wrap gap-2 px-3 pb-3">
                    <Button variant="outline" size="sm" onClick={() => setClipsDe(v)}>
                      Sacar clips
                    </Button>
                    <BotonVersion
                      compacto
                      usadas={usadas}
                      onAbrir={setVersion}
                      referencia={{
                        origen: 'youtube',
                        id: v.id,
                        permalink: `https://www.youtube.com/watch?v=${v.id}`,
                        autor: null,
                        caption: v.titulo,
                        thumbnail: v.miniatura,
                        transcript: null,
                        vistas: v.views,
                        multiplo: m ?? null,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {clipsDe && <SacarClips video={clipsDe} onCerrar={() => setClipsDe(null)} />}
      {version && <EditorVersion referencia={version} recargarUsadas={recargar} onCerrar={() => setVersion(null)} />}

      {abiertoVideo && abiertoRev && (
        <Dialog open onOpenChange={(o) => !o && setAbierto(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="pr-6">{abiertoVideo.titulo}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Eye className="h-3.5 w-3.5" /> {compacto(abiertoVideo.views)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> {formatoDuracion(abiertoVideo.duracionSeg)}
              </span>
              <span>{fecha(abiertoVideo.publicado)}</span>
              <ChipNota etiqueta="Packaging" nota={abiertoRev.nota} />
            </div>
            <div className="space-y-2">
              {abiertoRev.comprobaciones.map((c) => (
                <div key={c.clave} className="rounded-lg border border-border p-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    {ICONO[c.estado]} {c.titulo}
                  </p>
                  <ul className="mt-1 space-y-0.5 pl-6 text-xs text-muted-foreground">
                    {c.detalle.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Así se ve en el buscador (2 primeras líneas)</p>
              <div className="mt-1 rounded-lg bg-muted p-3 text-sm">
                <p className="text-sky-400">{abiertoVideo.titulo}</p>
                <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">
                  {abiertoRev.descripcion.snippet || 'Sin descripción'}
                </p>
              </div>
            </div>
            {abiertoRev.capitulos.capitulos.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground">Capítulos encontrados</p>
                <ul className="mt-1 space-y-0.5 text-xs">
                  {abiertoRev.capitulos.capitulos.map((c) => (
                    <li key={c.etiqueta + c.titulo} className="flex gap-2">
                      <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{c.etiqueta}</span>
                      <span className="text-foreground">{c.titulo || '—'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={`https://studio.youtube.com/video/${abiertoVideo.id}/edit`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:opacity-90"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Editar en YouTube Studio
              </a>
              <Link
                href={`/${tenant}/long-form/titulos`}
                className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-xs text-foreground hover:bg-muted/70"
              >
                Probar otros títulos
              </Link>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
