'use client'

// «Así saldrán en YouTube»: el título y la descripción que el espejo automático va a usar para los
// reels en cola, calculados con la MISMA función que el cron (lib/youtube/packaging.ts). Así se ve
// antes de publicar qué va a salir y por qué ganó ese título, en vez de descubrirlo en YouTube.

import { useState } from 'react'
import { ChevronDown, ChevronUp, Play } from 'lucide-react'
import { paqueteShort } from '@/lib/youtube/packaging'

type Item = {
  id: string
  caption: string | null
  permalink: string | null
  ai_analysis?: { hook?: string; tema?: string } | null
}

const ORIGEN: Record<string, string> = { hook: 'hook', caption: 'caption', frase: '1.ª frase', tema: 'tema' }

export function ShortsEnCola({ items }: { items: Item[] }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  if (!items.length) return null
  return (
    <div className="rounded-xl border border-border bg-card/50 p-4">
      <div className="flex items-center gap-2">
        <Play className="h-4 w-4 text-red-500" />
        <h3 className="text-sm font-semibold text-foreground">Así saldrán los próximos Shorts</h3>
        <span className="text-xs text-muted-foreground">
          {items.length} en cola · título elegido entre candidatos por el linter de YouTube
        </span>
      </div>
      <ul className="mt-3 divide-y divide-border">
        {items.slice(0, 8).map((m) => {
          const p = paqueteShort({ caption: m.caption, permalink: m.permalink, analysis: m.ai_analysis })
          const ganador = p.candidatos.find((c) => c.lint.titulo === p.titulo)
          const nota = ganador?.lint.nota
          const color =
            nota == null
              ? 'text-muted-foreground'
              : nota >= 85
                ? 'text-emerald-400'
                : nota >= 70
                  ? 'text-amber-400'
                  : 'text-red-400'
          return (
            <li key={m.id} className="py-2">
              <button
                onClick={() => setAbierto(abierto === m.id ? null : m.id)}
                className="flex w-full items-start justify-between gap-3 text-left"
                aria-expanded={abierto === m.id}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{p.titulo}</p>
                  <p className="text-3xs text-muted-foreground">
                    {[...p.titulo].length} caracteres
                    {ganador ? ` · gana el ${ORIGEN[ganador.origen]}` : ''}
                    {p.ctaIg ? ` · CTA «${p.ctaIg}» traducido a YouTube` : ''}
                    {ganador?.lint.fallos.length ? ` · ${ganador.lint.fallos.map((f) => f.tipo).join(', ')}` : ''}
                  </p>
                </div>
                <span className={`flex shrink-0 items-center gap-1 text-xs font-semibold tabular-nums ${color}`}>
                  {nota ?? '—'}/100
                  {abierto === m.id ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </span>
              </button>
              {abierto === m.id && (
                <div className="mt-2 space-y-2 text-xs">
                  <div className="space-y-0.5">
                    {p.candidatos.map((c) => (
                      <div key={c.origen} className="flex justify-between gap-3">
                        <span className={c.lint.titulo === p.titulo ? 'text-foreground' : 'text-muted-foreground'}>
                          {ORIGEN[c.origen]}: «{c.lint.titulo}»
                        </span>
                        <span className="tabular-nums text-muted-foreground">{c.lint.nota}</span>
                      </div>
                    ))}
                  </div>
                  {ganador && ganador.lint.fallos.length > 0 && (
                    <ul className="list-disc pl-4 text-muted-foreground">
                      {ganador.lint.fallos.map((f) => (
                        <li key={f.tipo}>{f.mensaje}</li>
                      ))}
                    </ul>
                  )}
                  <pre className="whitespace-pre-wrap rounded-md bg-muted p-2 font-sans text-muted-foreground">
                    {p.descripcion}
                  </pre>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
