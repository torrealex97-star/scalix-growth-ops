'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { bunnyConfigurado, subirVideoABunny } from '@/components/vsl/subirABunny'
import { audioEnTrozos } from '@/components/content/audioDeVideo'
import {
  duracionFinal,
  leerCortes,
  listaDeMontaje,
  minutoSegundo,
  proponerCortes,
  subtitulosSrt,
  TEXTO_MOTIVO,
  unirTrozos,
  type CortesGuardados,
} from '@/lib/content/cortes'
import type { Palabra } from '@/lib/social/reel-style'
import { createClient } from '@/lib/supabase/client'

type Guardado = { video_url: string | null; video_thumbnail_url: string | null; cortes: CortesGuardados | null }

function descargar(nombre: string, texto: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** El vídeo grabado de la pieza: subirlo, ver qué sobra y bajar los cortes para editar. */
export function VideoDePieza({
  tenant,
  piezaId,
  titulo,
  children,
  alSubir,
}: {
  tenant: string
  piezaId: string
  titulo: string
  /** Quién lo edita. */
  children: React.ReactNode
  /** El vídeo ya está guardado en la pieza. */
  alSubir: () => void
}) {
  const [g, setG] = useState<Guardado | null>(null)
  const [fallo, setFallo] = useState(false)
  const [intento, setIntento] = useState(0)
  const [subida, setSubida] = useState<number | null>(null)
  const [analisis, setAnalisis] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [local, setLocal] = useState<string | null>(null)
  const [viendo, setViendo] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)
  /** Qué se hace con el archivo elegido: subirlo, o solo medirlo si el vídeo ya estaba subido. */
  const soloCortes = useRef(false)
  const ocupado = subida !== null || analisis !== null

  useEffect(() => {
    let vigente = true
    setFallo(false)
    void createClient()
      .from('content_items')
      .select('video_url, video_thumbnail_url, video_cuts')
      .eq('id', piezaId)
      .single()
      .then(({ data, error: e }) => {
        if (!vigente) return
        if (e || !data) setFallo(true)
        else
          setG({
            video_url: data.video_url,
            video_thumbnail_url: data.video_thumbnail_url,
            cortes: leerCortes(data.video_cuts),
          })
      })
    return () => {
      vigente = false
    }
  }, [piezaId, intento])

  useEffect(
    () => () => {
      if (local) URL.revokeObjectURL(local)
    },
    [local]
  )

  // Cerrar la pestaña a media subida la pierde: el navegador avisa antes.
  useEffect(() => {
    if (!ocupado) return
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [ocupado])

  const guardar = async (cambios: Record<string, unknown>) => {
    const { data, error: e } = await createClient().from('content_items').update(cambios).eq('id', piezaId).select('id')
    // Sin permiso, la base de datos no da error: devuelve cero filas.
    if (e || !data?.length) throw new Error('No se pudo guardar en la pieza. Revisa tu conexión o tus permisos.')
  }

  const buscarCortes = async (file: File) => {
    setAnalisis('Escuchando el vídeo…')
    try {
      const { duracion, trozos } = await audioEnTrozos(file)
      const medidos: { desde: number; palabras: Palabra[] }[] = []
      for (const [i, t] of trozos.entries()) {
        if (trozos.length > 1) setAnalisis(`Escuchando el vídeo: parte ${i + 1} de ${trozos.length}…`)
        const r = await fetch(`/api/${tenant}/evergreen/contenido/palabras`, {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: t.wav,
        })
        const j = (await r.json().catch(() => ({}))) as { palabras?: Palabra[]; error?: string }
        if (!r.ok || !j.palabras) throw new Error(j.error || 'No se pudo transcribir el audio.')
        medidos.push({ desde: t.desde, palabras: j.palabras })
      }
      const palabras = unirTrozos(medidos)
      if (!palabras.length) throw new Error('No se oye a nadie hablando en este vídeo.')
      const cortes: CortesGuardados = { version: 1, duracion, palabras, cortes: proponerCortes(palabras, duracion) }
      await guardar({ video_cuts: cortes })
      setG((p) => p && { ...p, cortes })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron buscar los cortes.')
    } finally {
      setAnalisis(null)
    }
  }

  const alElegir = async (file: File) => {
    setError(null)
    setViendo(false)
    if (soloCortes.current) return buscarCortes(file)
    setSubida(0)
    try {
      if (!(await bunnyConfigurado(tenant)))
        throw new Error('Para subir vídeos falta conectar Bunny en Configuración › Integraciones.')
      const { playlist, miniatura } = await subirVideoABunny(tenant, file, setSubida)
      // Los cortes del vídeo anterior no valen para este: se borran con el cambio.
      await guardar({ video_url: playlist, video_thumbnail_url: miniatura, video_cuts: null })
      setG({ video_url: playlist, video_thumbnail_url: miniatura, cortes: null })
      setLocal(URL.createObjectURL(file))
      alSubir()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir el vídeo.')
      return
    } finally {
      setSubida(null)
    }
    await buscarCortes(file)
  }

  const elegir = (solo: boolean) => {
    soloCortes.current = solo
    archivo.current?.click()
  }

  const marcar = async (i: number) => {
    if (!g?.cortes) return
    const antes = g.cortes
    const cortes = { ...antes, cortes: antes.cortes.map((c, k) => (k === i ? { ...c, aplicar: !c.aplicar } : c)) }
    setG({ ...g, cortes })
    try {
      await guardar({ video_cuts: cortes })
    } catch (e) {
      setG((p) => p && { ...p, cortes: antes })
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  const bajar = () => {
    if (!g?.cortes) return
    const { cortes, duracion, palabras } = g.cortes
    const nombre =
      titulo
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .trim()
        .slice(0, 60) || 'pieza'
    descargar(`${nombre}.edl`, listaDeMontaje(cortes, duracion, titulo))
    descargar(`${nombre}.srt`, subtitulosSrt(palabras, cortes, duracion))
  }

  if (fallo)
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        No se pudo cargar el vídeo.{' '}
        <button onClick={() => setIntento((n) => n + 1)} className="font-semibold underline">
          Reintentar
        </button>
      </p>
    )
  if (!g) return <Skeleton className="h-24" />

  const c = g.cortes
  return (
    <div className="space-y-3">
      <input
        ref={archivo}
        type="file"
        accept="video/*"
        className="hidden"
        aria-label="Archivo de vídeo"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void alElegir(f)
        }}
      />
      {g.video_url && (
        <div className="flex flex-col gap-4 sm:flex-row">
          <Reproductor
            src={local ?? g.video_url}
            miniatura={g.video_thumbnail_url}
            viendo={viendo}
            onVer={() => setViendo(true)}
          />
          <div className="min-w-0 flex-1">
            {c ? (
              c.cortes.length ? (
                <>
                  <p className="text-sm font-semibold text-foreground">
                    Cortes propuestos: de {minutoSegundo(c.duracion)} a{' '}
                    {minutoSegundo(duracionFinal(c.cortes, c.duracion))}
                  </p>
                  <p className="text-sm text-muted-foreground">Elige cuáles aplicar. El original no se toca.</p>
                  <ul className="mt-2 max-h-64 divide-y divide-border overflow-y-auto border-t border-border">
                    {c.cortes.map((x, i) => (
                      <li key={`${x.desde}-${x.motivo}`}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm sm:min-h-9">
                          <input
                            type="checkbox"
                            checked={x.aplicar}
                            onChange={() => void marcar(i)}
                            className="h-4 w-4 shrink-0 accent-brand-500"
                          />
                          <span className="w-20 shrink-0 tabular-nums text-muted-foreground">
                            {minutoSegundo(x.desde)}–{minutoSegundo(x.hasta)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-foreground" title={x.texto ?? undefined}>
                            {TEXTO_MOTIVO[x.motivo]}
                            {x.texto && `: «${x.texto}»`}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            −{(x.hasta - x.desde).toLocaleString('es-ES', { maximumFractionDigits: 1 })} s
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No sobra nada: sin silencios largos, muletillas ni frases repetidas.
                </p>
              )
            ) : (
              !ocupado && (
                <p className="text-sm text-muted-foreground">
                  Todavía no se han buscado silencios, muletillas ni frases repetidas en este vídeo.{' '}
                  <button onClick={() => elegir(true)} className="font-semibold text-foreground underline">
                    Elegir el mismo archivo y buscarlos
                  </button>
                </p>
              )
            )}
          </div>
        </div>
      )}
      {subida !== null && (
        <div role="status" className="space-y-1 text-sm text-muted-foreground">
          <p>Subiendo el vídeo: {subida} %. No cierres esta ventana.</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-brand-500 transition-[width]" style={{ width: `${subida}%` }} />
          </div>
        </div>
      )}
      {analisis && (
        <p role="status" className="text-sm text-muted-foreground">
          {analisis}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {children}
      <div className="flex flex-wrap gap-2">
        {c && (
          <Button size="sm" onClick={bajar}>
            Descargar cortes y subtítulos
          </Button>
        )}
        <Button
          size="sm"
          variant={g.video_url ? 'outline' : 'default'}
          disabled={ocupado}
          onClick={() => elegir(false)}
        >
          {g.video_url ? 'Cambiar vídeo' : 'Subir el vídeo'}
        </Button>
      </div>
    </div>
  )
}

function Reproductor({
  src,
  miniatura,
  viendo,
  onVer,
}: {
  src: string
  miniatura: string | null
  viendo: boolean
  onVer: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [sinPortada, setSinPortada] = useState(false)
  const [procesando, setProcesando] = useState(false)
  useEffect(() => {
    const el = video.current
    if (!viendo || !el) return
    setProcesando(false)
    if (!src.includes('.m3u8') || el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = src
      return
    }
    let cerrar = () => {}
    let vigente = true
    void import('hls.js').then(({ default: Hls }) => {
      if (!vigente) return
      const h = new Hls()
      h.on(Hls.Events.ERROR, (_e, d) => d.fatal && setProcesando(true))
      h.loadSource(src)
      h.attachMedia(el)
      cerrar = () => h.destroy()
    })
    return () => {
      vigente = false
      cerrar()
    }
  }, [viendo, src])
  const marco = 'relative aspect-[9/16] w-32 shrink-0 overflow-hidden rounded-lg bg-muted'
  if (procesando)
    return (
      <p className={`${marco} flex items-center p-3 text-xs text-muted-foreground`}>
        El vídeo se está procesando. Tarda unos minutos en poder verse.
      </p>
    )
  if (viendo)
    return (
      <video
        ref={video}
        controls
        autoPlay
        playsInline
        onError={() => setProcesando(true)}
        className={`${marco} object-contain`}
      />
    )
  return (
    <button type="button" onClick={onVer} aria-label="Ver el vídeo" className={marco}>
      {miniatura && !sinPortada && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={miniatura} alt="" onError={() => setSinPortada(true)} className="h-full w-full object-cover" />
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <Play className="h-9 w-9 fill-white text-white drop-shadow" aria-hidden />
      </span>
    </button>
  )
}
