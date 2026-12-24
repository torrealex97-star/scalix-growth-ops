'use client'

// Vista del análisis de un reel por PIEZAS de estilo (inspirada en Visual Style Builder): cada pieza
// trae titular, medidas y reglas para replicarla, y dice si está MEDIDA (audio/píxeles) o ESTIMADA
// (IA). El montaje y el color se miden aquí, en el navegador, sobre los píxeles del vídeo: coste cero
// en servidor. Las piezas que gustan se guardan en «Mi estilo» y se combinan en una guía.

import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Bookmark, BookmarkCheck, Film, Loader2, Mic, ScanLine } from 'lucide-react'
import { medirVideo } from '@/lib/social/medir-video'
import { piezasDelReel, type AnalisisConMedicion, type PiezaEstilo } from '@/lib/social/reel-style'
import { guardarPieza, quitarPieza, useMiEstilo } from '@/lib/social/mi-estilo-store'
import { MiEstiloBar } from '@/components/social/MiEstiloBar'
import { formatNumber } from '@/lib/utils'

export type AnalisisReelUI = AnalisisConMedicion & {
  tema?: string
  por_que_funciona?: string
  tags?: string[]
}

type Props = {
  tenant: string
  analysis: AnalisisReelUI
  /** Tabla y fila para guardar la medición; sin ellas la vista es de solo lectura. */
  tabla?: 'ig_media' | 'ig_competitor_media'
  id?: string
  videoUrl?: string | null
  /** Cómo se llama esta referencia en la guía (p. ej. «@cuenta · 12 nov»). */
  fuente: string
  onAnalysisChange?: (a: AnalisisReelUI) => void
  /** true = la pantalla ya pinta hook/tema/por qué: aquí solo las piezas. */
  soloPiezas?: boolean
}

const TONO_BEAT = [0.85, 0.6, 0.4, 0.7, 0.5, 0.3, 0.75, 0.45]

function LineaTemporal({ a }: { a: AnalisisReelUI }) {
  const dur = a.estilo_visual?.duracion || a.medicion?.duracion || Math.max(0, ...(a.beats || []).map((b) => b.hasta))
  if (!dur) return null
  const x = (t: number) => `${Math.max(0, Math.min(100, (t / dur) * 100))}%`
  const cortes = a.estilo_visual?.cortes || []
  const beats = a.beats || []
  return (
    <div className="space-y-1" aria-label="Línea temporal del reel">
      <div className="relative h-7 w-full overflow-hidden rounded-md bg-muted">
        {beats.map((b, i) => (
          <div
            key={`${b.desde}-${i}`}
            className="absolute inset-y-0 flex items-center overflow-hidden border-r border-background px-1"
            style={{
              left: x(b.desde),
              width: `calc(${x(b.hasta)} - ${x(b.desde)})`,
              background: `hsl(var(--brand-500) / ${TONO_BEAT[i % TONO_BEAT.length]})`,
            }}
            title={`${formatNumber(b.desde, { maximumFractionDigits: 1 })}–${formatNumber(b.hasta, { maximumFractionDigits: 1 })} s · ${b.tipo}: ${b.resumen}`}
          >
            <span className="truncate text-3xs font-medium text-white">{b.tipo}</span>
          </div>
        ))}
        {cortes.map((c) => (
          <div
            key={c}
            className="absolute inset-y-0 w-px"
            style={{ left: x(c), background: 'hsl(var(--foreground) / 0.7)' }}
          />
        ))}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 border-r-2 border-dashed border-foreground/50"
          style={{ width: x(3) }}
        />
      </div>
      <div className="flex justify-between text-3xs text-muted-foreground">
        <span>0 s · zona hook hasta 3 s (discontinua)</span>
        <span>
          {cortes.length ? `${cortes.length} cortes (líneas) · ` : ''}
          {formatNumber(dur, { maximumFractionDigits: 1 })} s
        </span>
      </div>
    </div>
  )
}

function Tarjeta({ p, guardada, onToggle }: { p: PiezaEstilo; guardada: boolean; onToggle: () => void }) {
  const medido = p.origen === 'medido'
  return (
    <div className="flex flex-col rounded-lg border border-border bg-card/60 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-3xs uppercase tracking-wide text-muted-foreground">{p.titulo}</p>
          <span
            className={`mt-1 inline-block rounded-full border px-1.5 py-0.5 text-3xs ${medido ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-300'}`}
          >
            {medido ? 'Medido' : 'Estimado'} · {p.fuente}
          </span>
        </div>
        <button
          onClick={onToggle}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title={guardada ? 'Quitar de Mi estilo' : 'Guardar en Mi estilo'}
          aria-label={guardada ? 'Quitar de Mi estilo' : 'Guardar en Mi estilo'}
        >
          {guardada ? <BookmarkCheck className="h-4 w-4 text-brand-400" /> : <Bookmark className="h-4 w-4" />}
        </button>
      </div>
      <p className="mt-2 text-sm font-semibold leading-snug text-foreground">{p.titular}</p>
      <dl className="mt-2 space-y-0.5 text-xs">
        {p.specs.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words text-right text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      {p.reglas.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 border-t border-border pl-4 pt-2 text-xs text-muted-foreground">
          {p.reglas.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ReelAnalysisView({
  tenant,
  analysis,
  tabla,
  id,
  videoUrl,
  fuente,
  onAnalysisChange,
  soloPiezas,
}: Props) {
  const [a, setA] = useState<AnalisisReelUI>(analysis)
  const [midiendo, setMidiendo] = useState<number | null>(null)
  const [remidiendo, setRemidiendo] = useState(false)
  const control = useRef<AbortController | null>(null)
  const estilo = useMiEstilo(tenant)
  const piezas = useMemo(() => piezasDelReel(a), [a])

  useEffect(() => setA(analysis), [analysis])
  // Medir es trabajo del navegador: si se cierra la vista, se cancela.
  useEffect(() => () => control.current?.abort(), [])

  // Siempre sobre el análisis MÁS RECIENTE (no el del cierre): medir audio y píxeles pueden solaparse y
  // ninguno debe borrar lo que acaba de guardar el otro.
  const ultimo = useRef(a)
  useEffect(() => {
    ultimo.current = a
  }, [a])
  const actualizar = (cambio: (previo: AnalisisReelUI) => AnalisisReelUI) => {
    const nuevo = cambio(ultimo.current)
    ultimo.current = nuevo
    setA(nuevo)
    onAnalysisChange?.(nuevo)
  }

  const medir = async () => {
    if (!videoUrl || !tabla || !id) return
    control.current?.abort()
    const ac = new AbortController()
    control.current = ac
    setMidiendo(0)
    try {
      const medicion = await medirVideo(videoUrl, setMidiendo, ac.signal)
      const res = await fetch(`/api/${tenant}/evergreen/instagram/estilo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabla, id, medicion }),
        signal: ac.signal,
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      actualizar((previo) => ({ ...previo, estilo_visual: medicion }))
      toast.success(`Montaje medido: ${medicion.cortes.length} cortes`)
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        toast.error('No se pudo medir el vídeo', { description: e instanceof Error ? e.message : '' })
    } finally {
      setMidiendo(null)
    }
  }

  const remedirAudio = async () => {
    if (!tabla || !id) return
    setRemidiendo(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/instagram/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [tabla === 'ig_media' ? 'mediaId' : 'competitorMediaId']: id, remedir: true }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      // Si la medición visual llegó mientras se transcribía, se conserva.
      actualizar((previo) => ({
        ...json.analysis,
        estilo_visual: json.analysis?.estilo_visual ?? previo.estilo_visual ?? null,
      }))
      toast.success(
        json.analysis?.medicion ? 'Audio medido palabra a palabra' : 'Re-analizado (Whisper no devolvió tiempos)'
      )
    } catch (e) {
      toast.error('No se pudo medir el audio', { description: e instanceof Error ? e.message : '' })
    } finally {
      setRemidiendo(false)
    }
  }

  const togglePieza = (p: PiezaEstilo) => {
    const actual = estilo[p.clave]
    if (actual && actual.fuente === fuente && actual.pieza.titular === p.titular) quitarPieza(tenant, p.clave)
    else {
      guardarPieza(tenant, p, fuente)
      toast.success(`${p.titulo} guardado en Mi estilo`, {
        description: actual ? `Sustituye a la de ${actual.fuente}.` : undefined,
      })
    }
  }

  return (
    <div className="space-y-3">
      {!soloPiezas && (a.hook || a.tema || a.por_que_funciona) && (
        <div className="space-y-1.5 text-sm">
          {a.hook && (
            <p>
              <span className="text-muted-foreground">Hook: </span>
              <span className="text-foreground">“{a.hook}”</span>
            </p>
          )}
          {a.tema && (
            <p>
              <span className="text-muted-foreground">Tema: </span>
              <span className="text-foreground">{a.tema}</span>
            </p>
          )}
          {a.por_que_funciona && (
            <p>
              <span className="text-muted-foreground">Por qué funciona: </span>
              <span className="text-foreground">{a.por_que_funciona}</span>
            </p>
          )}
          {!!a.tags?.length && (
            <div className="flex flex-wrap gap-1">
              {a.tags.map((t) => (
                <span key={t} className="rounded-full bg-muted px-2 py-0.5 text-3xs text-muted-foreground">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <LineaTemporal a={a} />

      {tabla && id && (
        <div className="flex flex-wrap gap-2">
          {!a.medicion && (
            <button
              onClick={remedirAudio}
              disabled={remidiendo}
              className="flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/70 disabled:opacity-60"
              title="Vuelve a transcribir con tiempos por palabra para medir el hook y el ritmo de habla"
            >
              {remidiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              Medir hook y ritmo de habla
            </button>
          )}
          {videoUrl ? (
            <button
              onClick={medir}
              disabled={midiendo != null}
              className="flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/70 disabled:opacity-60"
              title="Mide cortes, transiciones y color sobre los píxeles del vídeo, en tu navegador"
            >
              {midiendo != null ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ScanLine className="h-3.5 w-3.5" />
              )}
              {midiendo != null
                ? `Midiendo píxeles… ${formatNumber(Math.round(midiendo * 100))}%`
                : a.estilo_visual
                  ? 'Volver a medir montaje y color'
                  : 'Medir montaje y color'}
            </button>
          ) : (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Film className="h-3.5 w-3.5" /> Sin vídeo descargable: no se puede medir el montaje.
            </span>
          )}
        </div>
      )}

      {piezas.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {piezas.map((p) => (
            <Tarjeta
              key={p.clave}
              p={p}
              guardada={estilo[p.clave]?.fuente === fuente && estilo[p.clave]?.pieza.titular === p.titular}
              onToggle={() => togglePieza(p)}
            />
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Este análisis es anterior a la medición por piezas. Mide el audio y el montaje para ver hook, ritmo, cortes y
          color con números reales.
        </p>
      )}

      <MiEstiloBar tenant={tenant} />
    </div>
  )
}
