'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'
import { SOURCE_LABEL } from '@/lib/social/types'
import { ExternalThumbnail } from '@/components/social/ExternalThumbnail'
import { BotonVersion, EditorVersion, useReferenciasUsadas, type Referencia } from '@/components/social/HacerVersion'
import { ReelAnalysisView, type AnalisisReelUI } from '@/components/social/ReelAnalysisView'

type Job = { id: string; job_type: string; status: string; error_message: string | null; created_at: string }
type Analysis = AnalisisReelUI & {
  hook: string
  estructura: string
  tema: string
  por_que_funciona: string
  tags: string[]
}
type Post = {
  id: string
  job_id: string | null
  caption: string | null
  post_url: string | null
  thumbnail_url: string | null
  views_count: number | null
  likes_count: number | null
  comments_count: number | null
  shares_count: number | null
  transcript: string | null
  analysis_json: Analysis | null
  metrics_observed_at: string | null
  collected_at: string
}
const aReferencia = (post: Post): Referencia => ({
  origen: 'radar',
  id: post.id,
  permalink: post.post_url,
  autor: null,
  caption: post.caption,
  thumbnail: post.thumbnail_url,
  transcript: post.transcript,
  beats: post.analysis_json?.beats,
  vistas: post.views_count,
})
const compact = (value: number | null) =>
  value == null ? 'No disponible' : formatNumber(value, { notation: 'compact', maximumFractionDigits: 1 })

// Sondeo del estado de los trabajos. 5 s → 20 s (11-dic): la pantalla abierta gastaba 12 llamadas
// por minuto mientras hubiera un trabajo pendiente, y el CPU de Vercel Hobby (4 h/mes) ya se agotó.
// Un análisis tarda minutos, así que 20 s cambia poco para el usuario y quita el 75 % de las llamadas.
const SONDEO_MS = 20_000

/** Por qué falló, dicho para quien lo pidió. El texto del proveedor no se enseña. */
const motivoDeFallo = (error: string | null) =>
  /usage|limit|billing/i.test(error || '')
    ? 'El proveedor que lee reels públicos (Apify) ha gastado su cupo del mes. Se renueva solo al empezar el siguiente ciclo o al ampliar el plan.'
    : 'El proveedor no pudo leer ese reel. Comprueba que el enlace es público y vuelve a intentarlo.'

const codigoDe = (url: string | null) => url?.match(/\/(?:reel|reels|p|tv)\/([^/?#]+)/)?.[1] ?? null

export default function AnalyzeReelPage() {
  const tenant = useTenant()
  const [url, setUrl] = useState('')
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [posts, setPosts] = useState<Post[]>([])
  const [submitting, setSubmitting] = useState(false)
  const { usadas, recargar } = useReferenciasUsadas()
  const [referencia, setReferencia] = useState<Referencia | null>(null)
  const [analyzingId, setAnalyzingId] = useState<string | null>(null)
  const [elegido, setElegido] = useState<string | null>(null)
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando')
  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/${tenant}/evergreen/social/research`, { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const data = await response.json()
      setEnabled(data.enabled)
      setJobs(data.jobs || [])
      setPosts(data.posts || [])
      setEstado('listo')
    } catch {
      setEstado('error')
    }
  }, [tenant])
  useEffect(() => {
    void load()
  }, [load])
  // Los trabajos de perfiles son del radar: aquí solo cuenta lo pedido por enlace.
  const pedido = jobs.find((job) => job.job_type === 'reel')
  const active = !!pedido && ['pending', 'processing'].includes(pedido.status)
  const fallo = pedido && ['failed', 'aborted'].includes(pedido.status) ? pedido : null
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => void load(), SONDEO_MS)
    return () => window.clearInterval(timer)
  }, [active, load])

  const submit = async () => {
    if (!url.trim()) return
    // Si ya está leído con su transcripción, se abre sin volver a gastar.
    const codigo = codigoDe(url)
    const yaLeido = codigo && posts.find((p) => p.transcript && codigoDe(p.post_url) === codigo)
    if (yaLeido) {
      setElegido(yaLeido.id)
      setUrl('')
      return
    }
    setSubmitting(true)
    try {
      const response = await fetch(`/api/${tenant}/evergreen/social/research`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'instagram', jobType: 'reel', url }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'No se pudo analizar el enlace')
      toast.success('Reel recibido. Estará listo en unos minutos.')
      setUrl('')
      setElegido(null)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error inesperado')
    } finally {
      setSubmitting(false)
    }
  }
  const analyze = async (postId: string) => {
    setAnalyzingId(postId)
    try {
      const response = await fetch(`/api/${tenant}/evergreen/social/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'No se pudo generar el análisis')
      toast.success('Análisis listo')
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error inesperado')
    } finally {
      setAnalyzingId(null)
    }
  }
  const latest = useMemo(
    () =>
      posts.find((p) => p.id === elegido) ||
      posts.find((p) => pedido && p.job_id === pedido.id) ||
      posts.find((p) => p.analysis_json),
    [posts, elegido, pedido]
  )
  const elegir = (id: string) => {
    setElegido(id)
    document.getElementById('reel-abierto')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">¿Por qué funciona este reel?</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Pega un reel público y mira su gancho, su estructura y su transcripción. Después, haz tu versión con un clic.
          Los datos los trae un proveedor externo.
        </p>
      </header>
      <section className="dashboard-card overflow-hidden p-1">
        <div className="flex flex-col gap-3 rounded-[14px] bg-muted/35 p-4 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border bg-background px-4 py-3 focus-within:ring-2 focus-within:ring-primary/30">
            <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
            <input
              aria-label="URL del reel"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void submit()}
              placeholder="https://www.instagram.com/reel/..."
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <button
            onClick={() => void submit()}
            disabled={!url.trim() || submitting || enabled === false}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}{' '}
            Analizar reel
          </button>
        </div>
      </section>
      {enabled === false && (
        <div className="flex gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <p>Conecta Apify en Integraciones para leer reels de otras cuentas.</p>
        </div>
      )}
      {active && (
        <div className="flex items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-brand-400" />
          <span>Leyendo el reel. Tarda unos minutos; puedes seguir con otra cosa.</span>
        </div>
      )}
      {fallo && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <p>
            <strong className="font-medium">No se pudo analizar el último reel.</strong>{' '}
            {motivoDeFallo(fallo.error_message)}
          </p>
        </div>
      )}
      {estado === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <p className="flex-1">No se han podido cargar los reels analizados.</p>
          <button onClick={() => void load()} className="min-h-10 rounded-lg border px-3 font-medium hover:bg-muted">
            Reintentar
          </button>
        </div>
      )}
      {latest ? (
        <section
          id="reel-abierto"
          className="grid scroll-mt-20 gap-6 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.6fr)]"
        >
          <article className="dashboard-card overflow-hidden p-0">
            <div className="aspect-[4/5] max-h-[32rem] w-full overflow-hidden bg-muted xl:max-h-none">
              <ExternalThumbnail
                src={latest.thumbnail_url}
                permalink={latest.post_url}
                alt="Miniatura del reel analizado"
                className="h-full w-full object-cover"
                showLabel
              />
            </div>
            <div className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  {SOURCE_LABEL.external}
                </span>
                {latest.post_url && (
                  <a
                    href={latest.post_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                )}
              </div>
              <p className="line-clamp-3 text-sm">{latest.caption || 'Sin caption disponible'}</p>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock3 className="h-3.5 w-3.5" /> Observado{' '}
                {new Date(latest.metrics_observed_at || latest.collected_at).toLocaleString('es-ES')}
              </p>
              <BotonVersion referencia={aReferencia(latest)} usadas={usadas} onAbrir={setReferencia} />
            </div>
          </article>
          <div className="space-y-5">
            <dl className="dashboard-card grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-4">
              {[
                ['Reproducciones', latest.views_count],
                ['Me gusta', latest.likes_count],
                ['Comentarios', latest.comments_count],
                ['Compartidos', latest.shares_count],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums">{compact(value as number | null)}</dd>
                </div>
              ))}
            </dl>
            {latest.analysis_json ? (
              <div className="dashboard-card space-y-5 p-6">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-brand-400">Gancho</p>
                  <p className="mt-2 text-2xl font-semibold leading-tight">“{latest.analysis_json.hook}”</p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Formato y estructura</p>
                    <p className="mt-1 text-sm leading-relaxed">{latest.analysis_json.estructura}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Por qué funciona</p>
                    <p className="mt-1 text-sm leading-relaxed">{latest.analysis_json.por_que_funciona}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {latest.analysis_json.tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-brand-500/10 px-3 py-1 text-xs text-brand-400">
                      {tag}
                    </span>
                  ))}
                </div>
                <ReelAnalysisView
                  tenant={tenant}
                  analysis={latest.analysis_json}
                  fuente={`Investigación · ${latest.post_url || latest.id}`}
                  soloPiezas
                />
              </div>
            ) : (
              <div className="dashboard-card flex flex-col items-start gap-4 p-6">
                <div>
                  <h2 className="font-semibold">Falta sacar el gancho y la estructura</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {latest.transcript
                      ? 'Ya tenemos la transcripción: con ella se analiza por qué funciona.'
                      : 'Este reel no tiene transcripción, y sin ella no se puede analizar sin inventar.'}
                  </p>
                </div>
                <button
                  onClick={() => void analyze(latest.id)}
                  disabled={!latest.transcript || analyzingId === latest.id}
                  className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
                >
                  {analyzingId === latest.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-brand-400" />
                  )}{' '}
                  Analizar gancho y estructura
                </button>
              </div>
            )}
            <details className="dashboard-card p-5">
              <summary className="cursor-pointer text-sm font-medium">Ver transcripción</summary>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                {latest.transcript || 'Transcripción no disponible.'}
              </p>
            </details>
          </div>
        </section>
      ) : (
        !active &&
        estado === 'listo' && (
          <div className="dashboard-card flex min-h-60 flex-col items-center justify-center gap-3 p-8 text-center">
            <CheckCircle2 className="h-8 w-8 text-muted-foreground" />
            <h2 className="font-semibold">Elige un reel para analizar</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              {posts.length
                ? 'Pega un enlace arriba o elige uno de los que ya tienes aquí abajo.'
                : 'Pega su enlace arriba: en unos minutos verás por qué funciona.'}
            </p>
          </div>
        )
      )}
      {posts.length > (latest ? 1 : 0) && (
        <section className="dashboard-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Ya leídos</h2>
            <button
              onClick={() => void load()}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {posts
              .filter((p) => p.id !== latest?.id)
              .slice(0, 9)
              .map((post) => (
                <div key={post.id} className="flex flex-col gap-3 rounded-xl border p-4">
                  <button
                    type="button"
                    onClick={() => elegir(post.id)}
                    aria-pressed={post.id === latest?.id}
                    className="flex-1 text-left hover:underline"
                  >
                    <p className="line-clamp-2 text-sm font-medium">
                      {post.analysis_json?.hook || post.caption || 'Reel sin título'}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">{compact(post.views_count)} reproducciones</p>
                  </button>
                  <div>
                    <BotonVersion referencia={aReferencia(post)} usadas={usadas} onAbrir={setReferencia} compacto />
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}
      {referencia && (
        <EditorVersion referencia={referencia} recargarUsadas={recargar} onCerrar={() => setReferencia(null)} />
      )}
    </div>
  )
}
