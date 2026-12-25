'use client'

// Título y miniatura como UNA pieza (yt-package): escribe varios títulos, ve cómo se cortan en
// móvil (40) y escritorio (60) y qué falla en cada uno. Todo en el navegador, sin coste.

import { useMemo } from 'react'
import { Check, Monitor, Smartphone, Trophy, Type, X } from 'lucide-react'
import { lintTitulo } from '@/lib/youtube/packaging'
import { useBorradorLocal } from '@/lib/hooks/useBorradorLocal'
import { useTenant } from '@/lib/tenant-context'
import { CrearPiezaBoton } from '@/components/video/CrearPiezaBoton'
import { CabeceraPagina, colorNota } from '@/components/video/SeccionVideo'
import { cn } from '@/lib/utils'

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
  const tenant = useTenant()
  const [titulos, setTitulos] = useBorradorLocal(`gop:titulos:${tenant}`)
  const [miniatura, setMiniatura] = useBorradorLocal(`gop:miniatura:${tenant}`)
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
              placeholder="Escribe de 5 a 10. Mejor muchos y quedarte con uno."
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
          {resultados.length === 0 && (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Aquí verás cómo se corta cada título en el móvil y qué le falla.
            </p>
          )}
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
                  <li key={f.tipo + f.mensaje} className="flex gap-1.5 text-red-700 dark:text-red-300">
                    <X className="mt-0.5 h-3 w-3 shrink-0" /> {f.mensaje}
                  </li>
                ))}
                {r.bien.map((b) => (
                  <li key={b} className="flex gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <Check className="mt-0.5 h-3 w-3 shrink-0" /> {b}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex justify-end">
                <CrearPiezaBoton
                  titulo={r.titulo}
                  tipo="video_largo"
                  notas={miniatura.trim() ? `Texto de la miniatura: ${miniatura.trim()}` : undefined}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
