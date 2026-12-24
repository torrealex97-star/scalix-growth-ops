'use client'

// Título y miniatura como UNA pieza (yt-package): escribe varios títulos, ve cómo se cortan en
// móvil (40) y escritorio (60) y qué falla en cada uno. Todo en el navegador, sin coste.

import { useMemo, useState } from 'react'
import { Check, Monitor, Smartphone, Trophy, Type, X } from 'lucide-react'
import { lintTitulo } from '@/lib/youtube/packaging'
import { CabeceraPagina, ComoFunciona, colorNota } from '@/components/video/SeccionVideo'
import { cn } from '@/lib/utils'

const EJEMPLO = [
  'Cómo montamos un agente de IA que agenda 40 llamadas al mes',
  'El MEJOR SISTEMA INCREÍBLE para tu agencia',
  '¿Por qué tu agencia no escala?',
].join('\n')

const corte = (t: string, n: number) => {
  const c = [...t]
  return c.length <= n
    ? t
    : `${c
        .slice(0, n)
        .join('')
        .replace(/\s+\S*$/, '')}…`
}

export function TitleLab() {
  const [titulos, setTitulos] = useState(EJEMPLO)
  const [miniatura, setMiniatura] = useState('SIN ANUNCIOS')
  const resultados = useMemo(
    () =>
      titulos
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 12)
        .map((t) => lintTitulo(t, miniatura.trim() || undefined))
        .sort((a, b) => b.nota - a.nota),
    [titulos, miniatura]
  )
  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={Type}
        titulo="Título y miniatura"
        subtitulo="Escribe varios títulos y la frase de la miniatura: se revisan juntos, como los ve quien hace scroll."
      />
      <ComoFunciona
        pasos={[
          'Escribe 5-10 títulos, uno por línea, y la frase de la miniatura.',
          'Mira cómo se cortan en móvil y escritorio y qué falla.',
          'Quédate con el de mejor nota; la miniatura no debe repetir el título.',
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="titulos" className="text-xs font-medium text-muted-foreground">
              Títulos (uno por línea)
            </label>
            <textarea
              id="titulos"
              value={titulos}
              onChange={(e) => setTitulos(e.target.value)}
              rows={8}
              className="w-full rounded-lg border border-border bg-card p-3 text-sm text-foreground focus:border-brand-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="miniatura" className="text-xs font-medium text-muted-foreground">
              Texto de la miniatura (máx. 3 palabras)
            </label>
            <input
              id="miniatura"
              value={miniatura}
              onChange={(e) => setMiniatura(e.target.value)}
              className="w-full rounded-lg border border-border bg-card p-2.5 text-sm text-foreground focus:border-brand-500 focus:outline-none"
            />
          </div>
        </div>
        <div className="space-y-2">
          {resultados.map((r, i) => (
            <div key={r.titulo} className="rounded-lg border border-border bg-card/60 p-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-foreground">
                  {i === 0 && resultados.length > 1 && <Trophy className="mr-1 inline h-3.5 w-3.5 text-amber-400" />}
                  {r.titulo}
                </p>
                <span className={cn('shrink-0 rounded-md px-2 py-1 text-sm font-bold tabular-nums', colorNota(r.nota))}>
                  {r.nota}
                </span>
              </div>
              <div className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                <p
                  className="flex items-center gap-1.5 truncate text-muted-foreground"
                  title="Feed del móvil (~40 caracteres)"
                >
                  <Smartphone className="h-3.5 w-3.5 shrink-0" /> {corte(r.titulo, 40)}
                </p>
                <p
                  className="flex items-center gap-1.5 truncate text-muted-foreground"
                  title="Búsqueda en escritorio (~60 caracteres)"
                >
                  <Monitor className="h-3.5 w-3.5 shrink-0" /> {corte(r.titulo, 60)}
                </p>
              </div>
              <ul className="mt-2 space-y-0.5 text-xs">
                {r.fallos.map((f) => (
                  <li key={f.tipo + f.mensaje} className="flex gap-1.5 text-red-300/90">
                    <X className="mt-0.5 h-3 w-3 shrink-0" /> {f.mensaje}
                  </li>
                ))}
                {r.bien.map((b) => (
                  <li key={b} className="flex gap-1.5 text-emerald-300/90">
                    <Check className="mt-0.5 h-3 w-3 shrink-0" /> {b}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
