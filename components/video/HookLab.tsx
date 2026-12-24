'use client'

// Laboratorio de hooks: escribe varios, ve la nota de cada uno y quédate con el mejor (regla de
// yt-script: «escribe cinco, quédate dos»). Todo en el navegador, sin IA ni coste.

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Sparkles, Trophy } from 'lucide-react'
import { FORMULAS, puntuarHook, type Propiedad } from '@/lib/content/hookscore'
import { CabeceraPagina, ComoFunciona, colorNota, UMBRALES_HOOK } from '@/components/video/SeccionVideo'
import { cn } from '@/lib/utils'

const EJEMPLO = [
  'Si tienes una agencia, estás perdiendo 3.000 € al mes por contestar tarde a tus leads.',
  'Hola a todos, hoy os traigo un vídeo increíble sobre IA.',
  '¿Por qué el 80% de las agencias de IA cierra el primer año?',
].join('\n')

const NOMBRE: Record<Propiedad, string> = {
  especificidad: 'Concreto',
  tú: 'Habla a «tú»',
  riesgo: 'Lo que se juega',
  curiosidad: 'Curiosidad',
  brevedad: 'Brevedad',
}

export function HookLab({ formato }: { formato: 'corto' | 'largo' }) {
  const [texto, setTexto] = useState(EJEMPLO)
  const [verFormulas, setVerFormulas] = useState(false)
  const resultados = useMemo(
    () =>
      texto
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 12)
        .map((h) => ({ h, p: puntuarHook(h) }))
        .filter((r): r is { h: string; p: NonNullable<ReturnType<typeof puntuarHook>> } => !!r.p)
        .sort((a, b) => b.p.veredicto - a.p.veredicto),
    [texto]
  )

  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={Sparkles}
        titulo="Probar hooks"
        subtitulo={
          formato === 'corto'
            ? 'La primera frase de tu reel o Short, puntuada antes de grabar.'
            : 'Los primeros 15 segundos de tu vídeo largo, puntuados antes de grabar.'
        }
      />
      <ComoFunciona
        pasos={[
          'Escribe varios hooks, uno por línea (mejor 5 que 1).',
          'Mira la nota y la propiedad más floja de cada uno.',
          'Arregla el flojo con la pista y quédate con los 2 mejores.',
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-2">
          <label htmlFor="hooks" className="text-xs font-medium text-muted-foreground">
            Tus hooks (uno por línea)
          </label>
          <textarea
            id="hooks"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={10}
            className="w-full rounded-lg border border-border bg-card p-3 text-sm text-foreground focus:border-brand-500 focus:outline-none"
          />
          <p className="text-3xs text-muted-foreground">
            Nota heurística (port de hookscore.py, léxico español aún sin calibrar): una nota baja es motivo para
            revisar, una alta no es una promesa.
          </p>
        </div>
        <div className="space-y-2">
          {resultados.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Escribe al menos un hook a la izquierda.
            </p>
          )}
          {resultados.map(({ h, p }, i) => (
            <div key={h} className="rounded-lg border border-border bg-card/60 p-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-foreground">
                  {i === 0 && resultados.length > 1 && <Trophy className="mr-1 inline h-3.5 w-3.5 text-amber-400" />}
                  {h}
                </p>
                <span
                  className={cn(
                    'shrink-0 rounded-md px-2 py-1 text-sm font-bold tabular-nums',
                    colorNota(p.veredicto, UMBRALES_HOOK)
                  )}
                >
                  {p.veredicto}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-5 gap-2">
                {(Object.keys(NOMBRE) as Propiedad[]).map((k) => (
                  <div key={k} title={`${NOMBRE[k]}: ${p.propiedades[k]}/100`}>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${p.propiedades[k]}%`,
                          background: `hsl(var(--brand-500) / ${k === p.masDebil ? 0.35 : 0.9})`,
                        }}
                      />
                    </div>
                    <p
                      className={cn(
                        'mt-1 truncate text-3xs',
                        k === p.masDebil ? 'text-amber-400' : 'text-muted-foreground'
                      )}
                    >
                      {NOMBRE[k]} {p.propiedades[k]}
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                <span className="text-foreground">{p.formula ?? 'Sin fórmula'}</span>
                {p.formula ? '' : ' (suena a resumen, no a hook)'} · Mejora: {p.arreglo}.
              </p>
            </div>
          ))}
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
