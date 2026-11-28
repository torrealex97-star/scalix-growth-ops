'use client'

// Vídeos cortos › Shorts en YouTube: qué reels ya están en YouTube, cuáles esperan en cola (con el
// título y la descripción que llevarán) y cuáles fallaron y por qué.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Eye, Heart, MonitorPlay, XCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'
import { ShortsEnCola } from '@/components/social/ShortsEnCola'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { CabeceraPagina, Kpi } from '@/components/video/SeccionVideo'
import { GraficaViewsCortos } from '@/components/video/GraficasVideo'

type Upload = {
  ig_media_external_id: string
  youtube_video_id: string | null
  status: string
  views: number | null
  likes: number | null
  comments: number | null
  error: string | null
  updated_at: string | null
}
type Reel = {
  id: string
  external_id: string
  caption: string | null
  permalink: string | null
  ai_analysis: { hook?: string; tema?: string } | null
}

const compacto = (n: number | null | undefined) =>
  n == null ? '—' : formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 })

export function ShortsYoutubeWorkspace() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [uploads, setUploads] = useState<Upload[]>([])
  const [reels, setReels] = useState<Reel[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(
    async (signal: AbortSignal) => {
      const sb = createClient()
      const [u, r] = await Promise.all([
        sb
          .from('youtube_uploads')
          .select('ig_media_external_id, youtube_video_id, status, views, likes, comments, error, updated_at')
          .eq('tenant_id', tenantId)
          .order('updated_at', { ascending: false })
          .abortSignal(signal),
        // Solo hook/tema del análisis: el JSONB entero lleva la medición palabra a palabra (egress).
        sb
          .from('ig_media')
          .select('id, external_id, caption, permalink, ai_hook:ai_analysis->>hook, ai_tema:ai_analysis->>tema')
          .eq('tenant_id', tenantId)
          .eq('media_product_type', 'REELS')
          .abortSignal(signal),
      ])
      if (signal.aborted) return
      setError(u.error?.message || r.error?.message || null)
      setUploads((u.data as Upload[]) || [])
      type Fila = Omit<Reel, 'ai_analysis'> & { ai_hook: string | null; ai_tema: string | null }
      setReels(
        ((r.data as unknown as Fila[]) || []).map(({ ai_hook, ai_tema, ...x }) => ({
          ...x,
          ai_analysis: ai_hook || ai_tema ? { hook: ai_hook ?? undefined, tema: ai_tema ?? undefined } : null,
        }))
      )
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

  const reelDe = useMemo(() => new Map(reels.map((r) => [r.external_id, r])), [reels])
  const subidos = uploads.filter((u) => u.status === 'uploaded').sort((a, b) => (b.views || 0) - (a.views || 0))
  const enCola = uploads.filter((u) => u.status === 'pending')
  const fallidos = uploads.filter((u) => u.status === 'failed')
  const titulo = (u: Upload) => reelDe.get(u.ig_media_external_id)?.caption?.split('\n')[0] || 'Reel sin descripción'

  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={MonitorPlay}
        color="text-red-500"
        titulo="Shorts en YouTube"
        subtitulo="Tus reels se publican solos como Shorts. Aquí ves lo publicado, lo que va a salir y lo que falló."
      />
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4" /> No se pudieron cargar los Shorts: {error}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={CheckCircle2} etiqueta="Publicados" valor={formatNumber(subidos.length)} color="text-emerald-400" />
        <Kpi
          icon={Eye}
          etiqueta="Views totales"
          valor={compacto(subidos.reduce((s, u) => s + (u.views || 0), 0))}
          color="text-red-400"
        />
        <Kpi icon={Clock} etiqueta="En cola" valor={formatNumber(enCola.length)} color="text-amber-400" />
        <Kpi icon={XCircle} etiqueta="Fallidos" valor={formatNumber(fallidos.length)} color="text-red-400" />
      </div>

      {cargando ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : uploads.length === 0 && !error ? (
        <EmptyState
          icon={MonitorPlay}
          title="Aún no se ha publicado ningún Short"
          description="Activa la publicación en Configuración › Integraciones › YouTube («Autoriza la publicación»). Desde ese momento, cada reel nuevo sale también como Short."
          action={
            <Link href={`/${tenant}/settings/integraciones`} className="text-sm text-primary hover:underline">
              Ir a Integraciones →
            </Link>
          }
        />
      ) : (
        <>
          <GraficaViewsCortos
            soloYoutube
            puntos={[...subidos]
              .sort((a, b) => Date.parse(a.updated_at || '0') - Date.parse(b.updated_at || '0'))
              .slice(-12)
              .map((u) => ({
                etiqueta: u.updated_at
                  ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(new Date(u.updated_at))
                  : '—',
                titulo: titulo(u),
                ig: 0,
                yt: u.views || 0,
                nota: null,
              }))}
          />
          <ShortsEnCola items={enCola.map((u) => reelDe.get(u.ig_media_external_id)).filter((r): r is Reel => !!r)} />
          {fallidos.length > 0 && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <XCircle className="h-4 w-4 text-red-400" /> No se pudieron publicar
              </h3>
              <ul className="mt-2 space-y-1.5 text-xs">
                {fallidos.slice(0, 10).map((u) => (
                  <li key={u.ig_media_external_id}>
                    <span className="text-foreground">{titulo(u)}</span>
                    <span className="block text-muted-foreground">{u.error || 'Sin detalle del error'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {subidos.length > 0 && (
            <div className="rounded-xl border border-border bg-card/50 p-4">
              <h3 className="text-sm font-semibold text-foreground">Publicados (más vistos primero)</h3>
              <ul className="mt-2 divide-y divide-border">
                {subidos.slice(0, 30).map((u) => (
                  <li key={u.ig_media_external_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-foreground">{titulo(u)}</span>
                    <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground tabular-nums">
                      <span className="flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5" /> {compacto(u.views)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Heart className="h-3.5 w-3.5" /> {compacto(u.likes)}
                      </span>
                      {u.youtube_video_id && (
                        <a
                          href={`https://youtube.com/shorts/${u.youtube_video_id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-400 hover:underline"
                          aria-label="Ver en YouTube"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
