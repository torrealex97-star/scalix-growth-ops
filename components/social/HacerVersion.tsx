'use client'

// «Hacer mi versión»: un único editor para toda referencia (Radar, Analizar reel, Competidores y Rendimiento).
// La referencia se queda con la pieza que se crea en Contenido; si ya está allí, el botón lleva a esa pieza.
// La puntuación del gancho es la regla de «Probar hooks» (sin IA); la IA solo escribe si se pide.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, ExternalLink, FileText, Loader2, PenLine, Sparkles, TrendingUp, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ExternalThumbnail } from '@/components/social/ExternalThumbnail'
import { NegocioParaIA } from '@/components/video/NegocioParaIA'
import { claveReferencia, componerGuion, partesDeReferencia } from '@/lib/content/piezas'
import { puntuarHook } from '@/lib/content/hookscore'
import { ESTADOS_PIEZA, TIPOS_PIEZA } from '@/lib/content/catalogo'
import { createClient } from '@/lib/supabase/client'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import type { Testimonio } from '@/lib/testimonios-shared'
import { activeUserNamesQuery } from '@/lib/users'
import { cn, formatNumber } from '@/lib/utils'

export type Referencia = {
  origen: 'propio' | 'competidor' | 'radar' | 'youtube'
  id: string
  permalink: string | null
  autor: string | null
  caption: string | null
  thumbnail: string | null
  transcript: string | null
  beats?: { desde: number; hasta: number; tipo: string; resumen: string }[] | null
  vistas?: number | null
  multiplo?: number | null
  formula?: string | null
}

type Pieza = { id: string; status: string }
const PAGINA = 1000
// Un vídeo del canal no está en nuestras tablas: al servidor solo se le manda su texto.
const ID_API = { propio: 'mediaId', competidor: 'competitorMediaId', radar: 'socialPostId', youtube: null } as const
const SIN_TRANSCRIBIR = new Set<Referencia['origen']>(['youtube'])

/** Referencias que ya tienen pieza en Contenido (las que esta persona puede ver). */
export function useReferenciasUsadas() {
  const tenantId = useTenantId()
  const [usadas, setUsadas] = useState<Map<string, Pieza>>(new Map())
  const recargar = useCallback(async () => {
    const supabase = createClient()
    const mapa = new Map<string, Pieza>()
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await supabase
        .from('content_items')
        .select('id, status, reference_reel_url')
        .eq('tenant_id', tenantId)
        .not('reference_reel_url', 'is', null)
        .order('id')
        .range(desde, desde + PAGINA - 1)
      if (error) throw new Error(error.message)
      for (const p of data || []) {
        const clave = claveReferencia(p.reference_reel_url)
        if (clave) mapa.set(clave, { id: p.id, status: p.status })
      }
      if (!data || data.length < PAGINA) break
    }
    setUsadas(mapa)
    return mapa
  }, [tenantId])
  useEffect(() => {
    recargar().catch(() => toast.error('No se pudo comprobar qué referencias ya están en Contenido'))
  }, [recargar])
  return { usadas, recargar }
}

export function BotonVersion({
  referencia,
  usadas,
  onAbrir,
  compacto = false,
}: {
  referencia: Referencia
  usadas: Map<string, Pieza>
  onAbrir: (r: Referencia) => void
  compacto?: boolean
}) {
  const tenant = useTenant()
  const clave = claveReferencia(referencia.permalink)
  const pieza = clave ? usadas.get(clave) : undefined
  const base = cn(
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    compacto ? 'rounded px-2 py-1 text-xs' : 'min-h-11 rounded-lg px-4 text-sm'
  )
  if (pieza)
    return (
      <Link
        href={`/${tenant}/marketing/contenido?pieza=${pieza.id}`}
        className={cn(base, 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300')}
      >
        <Check className={compacto ? 'h-3 w-3' : 'h-4 w-4'} /> Ya en Contenido ·{' '}
        {ESTADOS_PIEZA.find((e) => e.value === pieza.status)?.label || pieza.status}
      </Link>
    )
  return (
    <button
      type="button"
      onClick={() => onAbrir(referencia)}
      className={cn(base, 'bg-primary text-primary-foreground hover:bg-primary/90')}
    >
      <PenLine className={compacto ? 'h-3 w-3' : 'h-4 w-4'} /> Hacer mi versión
    </button>
  )
}

const rotulo = 'mb-1.5 block text-xs font-medium text-muted-foreground'
const campo =
  'w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/40'
const BARRA = ['bg-brand-500', 'bg-violet-500', 'bg-amber-500', 'bg-sky-500', 'bg-emerald-500']
const tono = (v: number) => (v >= 72 ? 'bg-emerald-500' : v >= 55 ? 'bg-amber-500' : 'bg-red-500')
const tonoTexto = (v: number) =>
  v >= 72
    ? 'text-emerald-600 dark:text-emerald-400'
    : v >= 55
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-red-600 dark:text-red-400'

export function EditorVersion({
  referencia: r,
  recargarUsadas,
  onCerrar,
}: {
  referencia: Referencia
  recargarUsadas: () => Promise<Map<string, Pieza>>
  onCerrar: () => void
}) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const esEditor = sesion?.rol === 'editor'
  const [transcript, setTranscript] = useState(r.transcript || '')
  const [editarTexto, setEditarTexto] = useState(!r.transcript)
  const [gancho, setGancho] = useState('')
  const [guion, setGuion] = useState('')
  const [caption, setCaption] = useState('')
  const [tipo, setTipo] = useState(r.origen === 'youtube' ? 'video_largo' : 'reel')
  const [testimonio, setTestimonio] = useState('')
  const [editor, setEditor] = useState('')
  const [cta, setCta] = useState('')
  const [aviso, setAviso] = useState('')
  const [instruccion, setInstruccion] = useState('')
  const [ocupado, setOcupado] = useState<'' | 'transcribir' | 'ia' | 'guardar'>('')
  const [testimonios, setTestimonios] = useState<Testimonio[]>([])
  const [personas, setPersonas] = useState<{ id: string; full_name: string }[]>([])

  useEffect(() => {
    const corte = new AbortController()
    fetch(`/api/${tenant}/evergreen/testimonios`, { signal: corte.signal })
      .then((x) => (x.ok ? x.json() : null))
      .then((j) => j && setTestimonios((j.testimonios || []).filter((t: Testimonio) => t.active)))
      .catch(() => {})
    fetch(`/api/${tenant}/evergreen/settings/ig-style?key=ig_cta`, { signal: corte.signal })
      .then((x) => (x.ok ? x.json() : null))
      .then((j) => j?.prompt && setCta((v) => v || j.prompt))
      .catch(() => {})
    if (!esEditor)
      void activeUserNamesQuery(createClient(), tenantId).then(({ data }) => {
        if (!corte.signal.aborted) setPersonas((data as { id: string; full_name: string }[]) || [])
      })
    return () => corte.abort()
  }, [tenant, tenantId, esEditor])

  // El análisis por tramos describe el vídeo original: si se cambia el texto a mano, manda el texto.
  const partes = useMemo(
    () => partesDeReferencia(transcript, transcript === (r.transcript || '') ? r.beats : null),
    [transcript, r.beats, r.transcript]
  )
  const nota = useMemo(() => puntuarHook(gancho), [gancho])
  const hayTexto = !!(gancho.trim() || guion.trim() || caption.trim())

  const cerrar = () => {
    if (ocupado === 'guardar') return
    if (hayTexto && !window.confirm('Tienes texto sin guardar. ¿Cerrar y perderlo?')) return
    onCerrar()
  }

  const llamar = async (ruta: 'transcribe' | 'script', cuerpo: Record<string, unknown>) => {
    const idApi = ID_API[r.origen]
    const res = await fetch(`/api/${tenant}/evergreen/instagram/${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(idApi ? { [idApi]: r.id } : { caption: r.caption || undefined }), ...cuerpo }),
    })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Error inesperado')
    return json
  }

  const transcribir = async () => {
    setOcupado('transcribir')
    try {
      const json = await llamar('transcribe', {})
      if (!json.transcript) throw new Error('El reel no tiene voz que transcribir')
      setTranscript(json.transcript)
      setEditarTexto(false)
    } catch (e) {
      toast.error('No se pudo transcribir', { description: e instanceof Error ? e.message : '' })
    } finally {
      setOcupado('')
    }
  }

  // Instagram no entrega muchos vídeos de terceros: quien lo tenga descargado saca el texto desde aquí.
  const transcribirArchivo = async (archivo: File) => {
    setOcupado('transcribir')
    try {
      const { pedirPalabras } = await import('@/components/content/pedirPalabras')
      const { palabras } = await pedirPalabras(tenant, archivo, setAviso)
      setTranscript(palabras.map((p) => p.w.trim()).join(' '))
      setEditarTexto(false)
    } catch (e) {
      toast.error('No se pudo sacar el texto', { description: e instanceof Error ? e.message : '' })
    } finally {
      setAviso('')
      setOcupado('')
    }
  }

  const escribir = async () => {
    if (hayTexto && !window.confirm('El borrador sustituirá lo que has escrito. ¿Continuar?')) return
    setOcupado('ia')
    try {
      const { draft, testimonioId } = await llamar('script', {
        transcript: transcript.trim() || undefined,
        testimonio: testimonio || undefined,
        cta: cta || undefined,
        instruction: instruccion.trim() || undefined,
      })
      setGancho(draft.hook || '')
      setGuion(draft.script || '')
      setCaption(draft.caption || '')
      if (testimonio === 'auto') setTestimonio(testimonioId || '')
    } catch (e) {
      toast.error('No se pudo escribir el borrador', { description: e instanceof Error ? e.message : '' })
    } finally {
      setOcupado('')
    }
  }

  const guardar = async (status: 'idea' | 'guionizado') => {
    setOcupado('guardar')
    try {
      // Otra persona pudo usar esta referencia mientras se escribía.
      const clave = claveReferencia(r.permalink)
      if (clave && (await recargarUsadas()).has(clave))
        throw new Error('Esta referencia ya está en Contenido. Copia tu texto y ábrela allí.')
      const { error } = await createClient()
        .from('content_items')
        .insert({
          tenant_id: tenantId,
          title: gancho.trim() || r.caption?.split('\n')[0].slice(0, 120) || 'Pieza sin título',
          content_type: tipo,
          status,
          script: componerGuion(gancho, guion, caption),
          reference_reel_url: r.permalink,
          reference_transcript: transcript.trim() || null,
          testimonio_id: testimonio && testimonio !== 'auto' ? testimonio : null,
          created_by: sesion?.userId ?? null,
          // El editor solo puede crear piezas a su nombre, igual que en «Nueva pieza».
          assigned_to: esEditor ? sesion?.userId : editor || null,
        })
        .select('id')
        .single()
      if (error) throw new Error(error.message)
      toast.success(status === 'idea' ? 'Guardada en Contenido como Idea' : 'Guion listo: ya está en Contenido')
      await recargarUsadas().catch(() => null)
      onCerrar()
    } catch (e) {
      toast.error('No se pudo guardar', { description: e instanceof Error ? e.message : '' })
      setOcupado('')
    }
  }

  return (
    <Dialog open onOpenChange={(abierto) => !abierto && cerrar()}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-5 py-4 pr-12">
          <PenLine className="h-5 w-5 text-brand-500" />
          <DialogTitle>Hacer mi versión</DialogTitle>
          <DialogDescription className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
            Se guarda en Contenido con su referencia
          </DialogDescription>
        </div>

        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,5fr)_minmax(0,9fr)]">
          <section
            aria-label="Referencia"
            className="space-y-5 border-b border-border bg-muted/30 p-5 lg:border-b-0 lg:border-r"
          >
            <div className="flex gap-4">
              <div className="h-36 w-28 shrink-0 overflow-hidden rounded-xl bg-muted">
                <ExternalThumbnail src={r.thumbnail} permalink={r.permalink} className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">
                  {r.origen === 'propio'
                    ? 'Reel propio'
                    : r.origen === 'youtube'
                      ? 'Vídeo de tu canal'
                      : r.autor
                        ? `@${r.autor}`
                        : 'Creador sin identificar'}
                </p>
                <p className="mt-1 line-clamp-3 text-sm font-semibold leading-snug">
                  {r.caption || 'Sin texto de publicación'}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
                  {r.multiplo != null && r.multiplo >= 2 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                      <TrendingUp className="h-3 w-3" />
                      {formatNumber(r.multiplo, { maximumFractionDigits: 1 })}× lo normal
                    </span>
                  )}
                  {r.formula && (
                    <span className="rounded-full bg-brand-500/10 px-2 py-0.5 text-brand-700 dark:text-brand-300">
                      {r.formula}
                    </span>
                  )}
                  {r.vistas != null && r.vistas > 0 && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                      {formatNumber(r.vistas, { notation: 'compact', maximumFractionDigits: 1 })} visualizaciones
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Qué dice, por partes</h3>
                {transcript && (
                  <button
                    type="button"
                    onClick={() => setEditarTexto((v) => !v)}
                    className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
                  >
                    {editarTexto ? 'Ver por partes' : 'Editar el texto'}
                  </button>
                )}
              </div>
              {editarTexto ? (
                <div className="space-y-2">
                  {!transcript && (
                    <p className="text-xs text-muted-foreground">
                      Esta referencia no tiene transcripción.{' '}
                      {SIN_TRANSCRIBIR.has(r.origen)
                        ? 'Sube el vídeo o pégala aquí.'
                        : 'Sácala del vídeo, súbelo tú o pégala aquí.'}
                    </p>
                  )}
                  <textarea
                    aria-label="Transcripción de la referencia"
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    rows={6}
                    placeholder="Transcripción de la referencia"
                    className={campo}
                  />
                  {!transcript && (
                    <div className="flex flex-wrap items-center gap-2">
                      {!SIN_TRANSCRIBIR.has(r.origen) && (
                        <button
                          type="button"
                          onClick={transcribir}
                          disabled={!!ocupado}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
                        >
                          {ocupado === 'transcribir' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="h-3.5 w-3.5" />
                          )}
                          Transcribir el vídeo
                        </button>
                      )}
                      <label
                        className={cn(
                          'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-within:ring-2 focus-within:ring-primary',
                          ocupado && 'pointer-events-none opacity-50'
                        )}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {aviso || 'Subir el vídeo'}
                        <input
                          type="file"
                          accept="video/*,audio/*"
                          className="sr-only"
                          disabled={!!ocupado}
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            e.target.value = ''
                            if (f) void transcribirArchivo(f)
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              ) : (
                <ol className="space-y-3">
                  {partes.map((p, i) => (
                    <li key={i} className="flex gap-3">
                      <span className={cn('w-0.5 shrink-0 rounded-full', BARRA[i % BARRA.length])} />
                      <div className="min-w-0 text-sm">
                        <p className="text-xs font-semibold first-letter:uppercase">
                          {p.titulo}
                          {p.tiempo && <span className="ml-1.5 font-normal text-muted-foreground">{p.tiempo}</span>}
                        </p>
                        <p className="mt-0.5 leading-relaxed">{p.texto}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            {r.permalink && (
              <a
                href={r.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
              >
                {r.origen === 'youtube' ? 'Ver el vídeo original' : 'Ver el reel original'}{' '}
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </section>

          <section aria-label="Tu versión" className="space-y-4 p-5">
            <NegocioParaIA />
            <div>
              <label htmlFor="version-gancho" className={rotulo}>
                Tu gancho
              </label>
              <textarea
                id="version-gancho"
                autoFocus
                rows={2}
                value={gancho}
                onChange={(e) => setGancho(e.target.value.replace(/\n/g, ' '))}
                placeholder="La primera frase que se oye"
                className={cn(campo, 'resize-none p-3 text-base font-semibold')}
              />
              {nota && (
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                  <div className="flex items-baseline gap-2 sm:w-20 sm:flex-col sm:items-center sm:gap-0">
                    <span className={cn('text-3xl font-bold tabular-nums', tonoTexto(nota.veredicto))}>
                      {nota.veredicto}
                    </span>
                    <span className="text-xs text-muted-foreground">{nota.banda}</span>
                  </div>
                  <dl className="grid flex-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {Object.entries(nota.propiedades).map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[88px_1fr_28px] items-center gap-2 text-xs">
                        <dt className="capitalize text-muted-foreground">{k}</dt>
                        <dd className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <span className={cn('block h-full rounded-full', tono(v))} style={{ width: `${v}%` }} />
                        </dd>
                        <dd className="text-right font-semibold tabular-nums">{Math.round(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              {nota && nota.banda !== 'fuerte' && (
                <p className="mt-3 rounded-lg bg-brand-500/5 px-3 py-2 text-xs">
                  <strong>Para subirla:</strong> {nota.arreglo}.
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="version-guion" className="text-xs font-medium text-muted-foreground">
                  Tu guion
                </label>
                <button
                  type="button"
                  onClick={escribir}
                  disabled={!!ocupado || !(transcript.trim() || r.caption?.trim())}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:underline disabled:opacity-50 dark:text-brand-300"
                >
                  {ocupado === 'ia' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {ocupado === 'ia' ? 'Escribiendo…' : 'Adaptar a mi negocio'}
                </button>
              </div>
              <textarea
                id="version-guion"
                value={guion}
                onChange={(e) => setGuion(e.target.value)}
                rows={8}
                placeholder="Escribe tu guion"
                className={cn(campo, 'leading-relaxed')}
              />
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                  Texto de la publicación y ajustes del borrador
                </summary>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="sm:col-span-2">
                    <span className={rotulo}>Texto de la publicación</span>
                    <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={2} className={campo} />
                  </label>
                  <label>
                    <span className={rotulo}>Llamada a la acción</span>
                    <input
                      value={cta}
                      onChange={(e) => setCta(e.target.value)}
                      maxLength={200}
                      placeholder="Ej.: Comenta GUÍA y te la envío"
                      className={campo}
                    />
                  </label>
                  <label>
                    <span className={rotulo}>Indicación para el borrador</span>
                    <input
                      value={instruccion}
                      onChange={(e) => setInstruccion(e.target.value)}
                      placeholder="Ej.: más corto y con un ejemplo"
                      className={campo}
                    />
                  </label>
                </div>
              </details>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                <span className={rotulo}>Formato</span>
                <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>
                  {TIPOS_PIEZA.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={rotulo}>Testimonio</span>
                <select value={testimonio} onChange={(e) => setTestimonio(e.target.value)} className={campo}>
                  <option value="">Sin testimonio</option>
                  <option value="auto">Que lo elija el borrador</option>
                  {testimonios.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={rotulo}>Editor</span>
                <select
                  value={editor}
                  onChange={(e) => setEditor(e.target.value)}
                  disabled={esEditor}
                  className={campo}
                >
                  <option value="">{esEditor ? 'A tu nombre' : 'Sin asignar'}</option>
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border px-5 py-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => guardar('idea')}
            disabled={!!ocupado}
            className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            Guardar como idea
          </button>
          <button
            type="button"
            onClick={() => guardar('guionizado')}
            disabled={!!ocupado || !gancho.trim() || !guion.trim()}
            title={!gancho.trim() || !guion.trim() ? 'Escribe el gancho y el guion' : undefined}
            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {tipo === 'reel' || tipo === 'short' || tipo === 'video_largo'
              ? 'Guion listo, pasar a grabar'
              : 'Guion listo, pasar a producir'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
