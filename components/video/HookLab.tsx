'use client'

// Probar hooks: de un tema a cinco aperturas, y de la elegida a la pieza que se graba. La nota es una regla sin IA; la IA
// solo escribe cuando se pide. Lo escrito se conserva en este navegador.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Plus, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { FORMULAS, puntuarHook, type Propiedad } from '@/lib/content/hookscore'
import {
  aperturasConDatos,
  guionDeGancho,
  lineasDeHooks,
  TEMA_MAXIMO,
  TIPO_DE_FORMATO,
  type Formato,
  type Inspiracion,
} from '@/lib/content/hooks'
import { useBorradorLocal } from '@/lib/hooks/useBorradorLocal'
import { createClient } from '@/lib/supabase/client'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { CrearPiezaBoton } from '@/components/video/CrearPiezaBoton'
import { NegocioParaIA } from '@/components/video/NegocioParaIA'
import { CabeceraPagina, colorNota, UMBRALES_HOOK } from '@/components/video/SeccionVideo'
import { cn, formatNumber } from '@/lib/utils'

const NOMBRE: Record<Propiedad, string> = {
  especificidad: 'Concreto',
  tú: 'Habla a «tú»',
  riesgo: 'Lo que se juega',
  curiosidad: 'Curiosidad',
  brevedad: 'Brevedad',
}
const campo =
  'w-full rounded-lg border border-border bg-card p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none'

/** Aperturas propias con más visualizaciones. Si no se pueden leer, la sección no sale: no es imprescindible. */
function useInspiracion(tenantId: string, activo: boolean) {
  const [lista, setLista] = useState<Inspiracion[]>([])
  useEffect(() => {
    if (!activo) return
    const corte = new AbortController()
    void createClient()
      .from('ig_media')
      .select('id, views, transcript, ai_analysis, caption')
      .eq('tenant_id', tenantId)
      .gt('views', 0)
      .order('views', { ascending: false })
      .limit(15)
      .abortSignal(corte.signal)
      .then(({ data }) => data && setLista(aperturasConDatos(data)))
    return () => corte.abort()
  }, [tenantId, activo])
  return lista
}

export function HookLab({ formato }: { formato: Formato }) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [texto, setTexto] = useBorradorLocal(`gop:hooks:${tenant}:${formato}`)
  const [tema, setTema] = useState('')
  const [pidiendo, setPidiendo] = useState(false)
  const lista = useRef<HTMLDivElement>(null)
  const [verFormulas, setVerFormulas] = useState(false)
  const inspiracion = useInspiracion(tenantId, formato === 'corto')
  const resultados = useMemo(
    () =>
      lineasDeHooks(texto)
        .map((h) => ({ h, p: puntuarHook(h) }))
        .filter((r): r is { h: string; p: NonNullable<ReturnType<typeof puntuarHook>> } => !!r.p)
        .sort((a, b) => b.p.veredicto - a.p.veredicto),
    [texto]
  )
  // Los nuevos van arriba: con el tope de 12 se verían cortados si se añadieran al final.
  const anadir = (nuevos: string[]) => setTexto(lineasDeHooks([...nuevos, texto].join('\n'), 40).join('\n'))

  const proponer = async () => {
    setPidiendo(true)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/instagram/hooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tema, formato }),
      })
      const json = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(json.error || 'Vuelve a intentarlo en un momento')
      toast.dismiss('hooks-ia')
      anadir(json.hooks)
      // En móvil los puntuados quedan bajo el cuadro de texto, fuera de la pantalla.
      requestAnimationFrame(() => {
        const caja = lista.current?.getBoundingClientRect()
        if (caja && caja.top > window.innerHeight * 0.6) lista.current?.scrollIntoView({ block: 'start' })
      })
    } catch (e) {
      toast.error('No se pudieron escribir los hooks', {
        id: 'hooks-ia',
        description: e instanceof Error ? e.message : '',
      })
    } finally {
      setPidiendo(false)
    }
  }

  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={Sparkles}
        titulo="Probar hooks"
        subtitulo={
          formato === 'corto'
            ? 'Di de qué quieres hablar, elige la mejor primera frase y conviértela en una pieza.'
            : 'Di de qué va el vídeo, elige cómo abrirlo y conviértelo en una pieza.'
        }
      />
      <NegocioParaIA />
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault()
          void proponer()
        }}
      >
        <input
          aria-label="De qué quieres hablar"
          value={tema}
          maxLength={TEMA_MAXIMO}
          onChange={(e) => setTema(e.target.value)}
          placeholder="¿De qué quieres hablar? Ej.: por qué bajar el precio no cierra más ventas"
          className={campo}
        />
        <button
          type="submit"
          disabled={pidiendo || tema.trim().length < 5}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {pidiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {pidiendo ? 'Escribiendo…' : 'Proponer 5 hooks'}
        </button>
      </form>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="hooks" className="text-xs font-medium text-muted-foreground">
              Tus hooks (uno por línea)
            </label>
            <textarea
              id="hooks"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={8}
              placeholder="Escribe los tuyos o pide 5 arriba. Se puntúan solos."
              className={campo}
            />
          </div>
          {inspiracion.length > 0 && (
            <section aria-labelledby="ya-funciono">
              <h2 id="ya-funciono" className="text-xs font-medium text-muted-foreground">
                Tus reels con más visualizaciones
              </h2>
              <ul className="mt-1 divide-y divide-border">
                {inspiracion.map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      onClick={() => anadir([x.frase])}
                      className="flex w-full items-start gap-2 py-2 text-left text-sm text-foreground hover:text-brand-400"
                    >
                      <Plus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">{x.frase}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {formatNumber(x.views)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {inspiracion.some((x) => !x.dicho) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Es la primera línea del texto publicado: esos reels aún no están analizados.
                </p>
              )}
            </section>
          )}
        </div>
        <div ref={lista} className="scroll-mt-20 space-y-2">
          {resultados.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Aquí saldrán tus hooks ordenados, con lo que falla en cada uno.
            </p>
          )}
          {resultados.map(({ h, p }) => (
            <div key={h} className="rounded-lg border border-border bg-card/60 p-3">
              <div className="flex items-start gap-3">
                <span
                  title="Orientativa: una nota baja pide otra vuelta; una alta no promete visualizaciones."
                  className={cn(
                    'shrink-0 rounded-md px-2 py-1 text-sm font-bold tabular-nums',
                    colorNota(p.veredicto, UMBRALES_HOOK)
                  )}
                >
                  {p.veredicto}
                </span>
                <p className="min-w-0 flex-1 pt-0.5 text-sm text-foreground">{h}</p>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 flex-1 basis-52 text-xs text-muted-foreground">
                  <span className="text-foreground">{NOMBRE[p.masDebil]}:</span> {p.arreglo}.
                </p>
                <CrearPiezaBoton titulo={h} tipo={TIPO_DE_FORMATO[formato]} guion={guionDeGancho(h)} />
              </div>
            </div>
          ))}
          {resultados.length > 0 && (
            <p className="text-xs text-muted-foreground">
              La nota es orientativa: una baja pide otra vuelta, una alta no promete visualizaciones.
            </p>
          )}
        </div>
      </div>
      <div className="rounded-xl border border-border bg-card/40">
        <button
          onClick={() => setVerFormulas((v) => !v)}
          className="flex w-full items-center justify-between p-4 text-sm font-medium text-foreground"
          aria-expanded={verFormulas}
        >
          Las 21 fórmulas de hook (con cuándo fallan)
          {verFormulas ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {verFormulas && (
          <div className="grid gap-2 border-t border-border p-4 sm:grid-cols-2 lg:grid-cols-3">
            {FORMULAS.map((f) => (
              <div key={f.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                <p className="font-semibold text-foreground">{f.nombre}</p>
                <p className="mt-1 text-muted-foreground">{f.forma}</p>
                <p className="mt-1 text-amber-400/90">Falla si: {f.fallaCuando}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
