'use client'

// Vídeos cortos › Rendimiento: tus reels de Instagram y su copia en YouTube Shorts, en una sola
// cuadrícula. Cada tarjeta enseña lo que importa sin abrir nada: views en cada red, nota del hook y
// ritmo de montaje. «Ver estilo» abre el análisis por piezas; «Analizar» lo crea.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  AlertTriangle,
  Camera,
  Clock,
  Film,
  Loader2,
  MonitorPlay,
  ScanLine,
  Smartphone,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { formatNumber, cn } from '@/lib/utils'
import { resumenEstilo } from '@/lib/social/reel-style'
import { ExternalThumbnail } from '@/components/social/ExternalThumbnail'
import { ReelAnalysisView, type AnalisisReelUI } from '@/components/social/ReelAnalysisView'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { CabeceraPagina, ChipNota, Kpi, TarjetaPlataforma, UMBRALES_HOOK } from '@/components/video/SeccionVideo'
import { GraficaHookViews, GraficaViewsCortos, type PuntoCorto } from '@/components/video/GraficasVideo'

type Reel = {
  id: string
  external_id: string
  caption: string | null
  permalink: string | null
  thumbnail_url: string | null
  media_url: string | null
  published_at: string | null
  views: number | null
  likes: number | null
  saved: number | null
  ai_analysis: AnalisisReelUI | null
}
type Short = { ig_media_external_id: string; youtube_video_id: string | null; status: string; views: number | null }

type Orden = 'views' | 'recientes' | 'hook'
type Filtro = 'todos' | 'analizados' | 'sin'
type Plataforma = 'todas' | 'instagram' | 'youtube'

const compacto = (n: number | null | undefined) =>
  n == null ? '—' : formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 })
const fecha = (s: string | null) =>
  s ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(new Date(s)) : '—'

function Segmentado<T extends string>({
  valor,
  opciones,
  onChange,
  etiqueta,
}: {
  valor: T
  opciones: [T, string][]
  onChange: (v: T) => void
  etiqueta: string
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex rounded-lg bg-muted p-0.5 text-xs">
      {opciones.map(([k, l]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          aria-pressed={valor === k}
          className={cn(
            'rounded-md px-2.5 py-1 font-medium',
            valor === k ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

export function ShortFormWorkspace() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [reels, setReels] = useState<Reel[]>([])
  const [shorts, setShorts] = useState<Short[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [orden, setOrden] = useState<Orden>('views')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [plataforma, setPlataforma] = useState<Plataforma>('todas')
  const [abierto, setAbierto] = useState<string | null>(null)
  const [analizando, setAnalizando] = useState<string | null>(null)

  const cargar = useCallback(
    async (signal: AbortSignal) => {
      const sb = createClient()
      const [r, y] = await Promise.all([
        sb
          .from('ig_media')
          .select(
            'id, external_id, caption, permalink, thumbnail_url, media_url, published_at, views, likes, saved, ai_analysis'
          )
          .eq('tenant_id', tenantId)
          .eq('media_product_type', 'REELS')
          .order('published_at', { ascending: false })
          .limit(200)
          .abortSignal(signal),
        sb
          .from('youtube_uploads')
          .select('ig_media_external_id, youtube_video_id, status, views')
          .eq('tenant_id', tenantId)
          .abortSignal(signal),
      ])
      if (signal.aborted) return
      // Un fallo de lectura NO se pinta como «0 vídeos»: se dice.
      setError(r.error?.message || y.error?.message || null)
      setReels((r.data as Reel[]) || [])
      setShorts((y.data as Short[]) || [])
      setCargando(false)
    },
    [tenantId]
  )

  useEffect(() => {
    // Al desmontar se cancela la lectura (regla de docs/FREE_TIER_OPERATIONS.md).
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar])

  const shortDe = useMemo(() => new Map(shorts.map((s) => [s.ig_media_external_id, s])), [shorts])
  const filas = useMemo(() => {
    const conResumen = reels.map((r) => ({ r, e: resumenEstilo(r.ai_analysis), yt: shortDe.get(r.external_id) }))
    const filtradas = conResumen.filter(
      ({ e, yt }) =>
        (filtro === 'todos' ? true : filtro === 'analizados' ? e.analizado : !e.analizado) &&
        (plataforma === 'youtube' ? yt?.status === 'uploaded' : true)
    )
    return filtradas.sort((a, b) =>
      orden === 'views'
        ? (b.r.views ?? -1) - (a.r.views ?? -1)
        : orden === 'hook'
          ? (b.e.notaHook ?? -1) - (a.e.notaHook ?? -1)
          : Date.parse(b.r.published_at || '0') - Date.parse(a.r.published_at || '0')
    )
  }, [reels, shortDe, filtro, orden, plataforma])

  const analizados = reels.filter((r) => r.ai_analysis).length
  const notas = reels.map((r) => resumenEstilo(r.ai_analysis).notaHook).filter((n): n is number => n != null)
  const notaMedia = notas.length ? Math.round(notas.reduce((s, n) => s + n, 0) / notas.length) : null
  const viewsIg = reels.reduce((s, r) => s + (r.views || 0), 0)
  const subidos = shorts.filter((s) => s.status === 'uploaded')
  const viewsYt = subidos.reduce((s, y) => s + (y.views || 0), 0)
  const enCola = shorts.filter((s) => s.status === 'pending').length
  // Serie de las gráficas: los 12 últimos publicados, en orden de publicación (izquierda = más antiguo).
  const serie: PuntoCorto[] = useMemo(
    () =>
      [...reels]
        .filter(
          (r) => r.published_at && (plataforma !== 'youtube' || shortDe.get(r.external_id)?.status === 'uploaded')
        )
        .sort((a, b) => Date.parse(a.published_at!) - Date.parse(b.published_at!))
        .slice(-12)
        .map((r) => {
          const yt = shortDe.get(r.external_id)
          return {
            etiqueta: fecha(r.published_at),
            titulo: r.caption?.split('\n')[0] || 'Sin descripción',
            ig: plataforma === 'youtube' ? 0 : r.views || 0,
            yt: plataforma === 'instagram' || yt?.status !== 'uploaded' ? 0 : yt.views || 0,
            nota: resumenEstilo(r.ai_analysis).notaHook,
          }
        }),
    [reels, shortDe, plataforma]
  )

  const analizar = async (r: Reel) => {
    setAnalizando(r.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/instagram/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId: r.id }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      setReels((rs) => rs.map((x) => (x.id === r.id ? { ...x, ai_analysis: json.analysis } : x)))
      setAbierto(r.id)
    } catch (e) {
      toast.error('No se pudo analizar el vídeo', { description: e instanceof Error ? e.message : '' })
    } finally {
      setAnalizando(null)
    }
  }

  const reelAbierto = abierto ? reels.find((r) => r.id === abierto) : null

  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={Smartphone}
        color="text-pink-400"
        titulo="Vídeos cortos"
        subtitulo="Tus reels y su versión en YouTube Shorts, con la nota del hook y el ritmo de cada uno."
      />

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4" /> No se pudieron cargar los vídeos: {error}
        </div>
      )}

      {/* Mismo patrón que Instagram › Rendimiento: tarjetas grandes de plataforma que filtran todo lo de abajo. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TarjetaPlataforma
          activa={plataforma === 'todas'}
          onClick={() => setPlataforma('todas')}
          icon={Film}
          color="brand"
          etiqueta="Todas"
          valor={compacto(viewsIg + viewsYt)}
          pista={`views en ${formatNumber(reels.length)} vídeos`}
        />
        <TarjetaPlataforma
          activa={plataforma === 'instagram'}
          onClick={() => setPlataforma('instagram')}
          icon={Camera}
          color="pink"
          etiqueta="Instagram"
          valor={compacto(viewsIg)}
          pista={`views · ${formatNumber(reels.length)} reels`}
        />
        <TarjetaPlataforma
          activa={plataforma === 'youtube'}
          onClick={() => setPlataforma('youtube')}
          icon={MonitorPlay}
          color="red"
          etiqueta="YouTube Shorts"
          valor={compacto(viewsYt)}
          pista={`views · ${formatNumber(subidos.length)} publicados`}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi
          icon={ScanLine}
          etiqueta="Analizados"
          valor={`${formatNumber(analizados)}/${formatNumber(reels.length)}`}
          pista="con hook, ritmo y montaje"
          color="text-primary"
        />
        <Kpi
          icon={Sparkles}
          etiqueta="Nota media del hook"
          valor={notaMedia == null ? '—' : String(notaMedia)}
          pista="heurística, sobre los analizados"
          color="text-amber-400"
        />
        <Kpi
          icon={Clock}
          etiqueta="Shorts en cola"
          valor={formatNumber(enCola)}
          pista="saldrán solos en YouTube"
          color="text-red-400"
        />
      </div>

      {!cargando && serie.length >= 2 && (
        <div className="grid gap-3 lg:grid-cols-2">
          <GraficaViewsCortos puntos={serie} />
          <GraficaHookViews puntos={serie} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmentado
          etiqueta="Filtrar vídeos"
          valor={filtro}
          onChange={setFiltro}
          opciones={[
            ['todos', 'Todos'],
            ['analizados', 'Analizados'],
            ['sin', 'Sin analizar'],
          ]}
        />
        <Segmentado
          etiqueta="Ordenar vídeos"
          valor={orden}
          onChange={setOrden}
          opciones={[
            ['views', 'Más vistos'],
            ['recientes', 'Recientes'],
            ['hook', 'Mejor hook'],
          ]}
        />
      </div>

      {cargando ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : reels.length === 0 && !error ? (
        <EmptyState
          icon={Smartphone}
          title="Todavía no hay vídeos cortos"
          description="Se llenan solos al sincronizar Instagram. Conecta la cuenta o lanza una sincronización desde Instagram › Rendimiento."
          action={
            <Link href={`/${tenant}/instagram`} className="text-sm text-primary hover:underline">
              Ir a Instagram →
            </Link>
          }
        />
      ) : filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Ningún vídeo con este filtro.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filas.map(({ r, e, yt }) => (
            <div key={r.id} className="flex gap-3 rounded-xl border border-border bg-card/50 p-3">
              <ExternalThumbnail
                src={r.thumbnail_url}
                permalink={r.permalink}
                className="h-32 w-[4.5rem] shrink-0 rounded-lg bg-muted object-cover"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="line-clamp-2 text-sm text-foreground">
                  {r.caption || <span className="text-muted-foreground">Sin descripción</span>}
                </p>
                <p className="mt-0.5 text-3xs text-muted-foreground">{fecha(r.published_at)}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-3xs">
                  <span className="rounded-full bg-pink-500/10 px-2 py-0.5 text-pink-300">IG {compacto(r.views)}</span>
                  {yt?.status === 'uploaded' && (
                    <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-red-300">YT {compacto(yt.views)}</span>
                  )}
                  {yt?.status === 'pending' && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">YT en cola</span>
                  )}
                  {e.analizado && (
                    <ChipNota
                      etiqueta="Hook"
                      umbrales={UMBRALES_HOOK}
                      nota={e.notaHook}
                      titulo={`${e.formulaHook ?? 'Sin fórmula'} · ${e.hookMedido ? 'hook hablado medido' : 'hook escrito por la IA'}`}
                    />
                  )}
                  {e.montaje && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">Montaje {e.montaje}</span>
                  )}
                </div>
                <div className="mt-auto pt-2">
                  {r.ai_analysis ? (
                    <button
                      onClick={() => setAbierto(r.id)}
                      className="flex items-center gap-1 rounded-md bg-muted px-2.5 py-1 text-xs text-foreground hover:bg-muted/70"
                    >
                      <ScanLine className="h-3.5 w-3.5" /> Ver estilo
                    </button>
                  ) : r.media_url ? (
                    <button
                      onClick={() => analizar(r)}
                      disabled={analizando === r.id}
                      className="flex items-center gap-1 rounded-md bg-primary/15 px-2.5 py-1 text-xs text-primary hover:bg-primary/25 disabled:opacity-60"
                    >
                      {analizando === r.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {analizando === r.id ? 'Analizando…' : 'Analizar'}
                    </button>
                  ) : (
                    <span className="text-3xs text-muted-foreground">Sin vídeo descargable</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {reelAbierto?.ai_analysis && (
        <Dialog open onOpenChange={(o) => !o && setAbierto(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle className="line-clamp-1">
                {reelAbierto.caption?.split('\n')[0] || 'Estilo del vídeo'}
              </DialogTitle>
            </DialogHeader>
            <ReelAnalysisView
              tenant={tenant}
              analysis={reelAbierto.ai_analysis}
              tabla="ig_media"
              id={reelAbierto.id}
              videoUrl={reelAbierto.media_url}
              fuente={`Reel propio · ${fecha(reelAbierto.published_at)}`}
              onAnalysisChange={(a) =>
                setReels((rs) => rs.map((x) => (x.id === reelAbierto.id ? { ...x, ai_analysis: a } : x)))
              }
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
