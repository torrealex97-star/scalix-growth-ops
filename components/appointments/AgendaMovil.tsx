'use client'

// LA AGENDA EN EL TELÉFONO: las citas una debajo de otra por hora, sin columnas que arrastrar de lado.
// El calendario de columnas sigue igual en ordenador.

import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export type CitaMovil = {
  id: string
  fecha: string
  nombre: string
  detalle: string
  estado: string
  claseEstado: string
  tenue: boolean
}

const HORA = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' })
const DIA = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })

export function AgendaMovil({ citas, onAbrir }: { citas: CitaMovil[]; onAbrir: (id: string) => void }) {
  if (!citas.length) {
    return (
      <p className="rounded-lg border border-border px-4 py-10 text-center text-sm text-muted-foreground sm:hidden">
        No hay citas en estas fechas.
      </p>
    )
  }
  const dias = new Map<string, CitaMovil[]>()
  for (const c of citas) {
    const dia = DIA.format(new Date(c.fecha))
    dias.set(dia, [...(dias.get(dia) ?? []), c])
  }
  return (
    <div className="space-y-5 sm:hidden">
      {[...dias].map(([dia, lista]) => (
        <section key={dia}>
          <h2 className="mb-2 flex justify-between text-sm font-medium text-foreground">
            <span className="first-letter:uppercase">{dia}</span>
            <span className="font-normal text-muted-foreground">
              {lista.length} {lista.length === 1 ? 'cita' : 'citas'}
            </span>
          </h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {lista.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onAbrir(c.id)}
                  className={cn(
                    'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left active:bg-muted/50',
                    c.tenue && 'opacity-60'
                  )}
                >
                  <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-foreground">
                    {HORA.format(new Date(c.fecha))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{c.nombre}</span>
                    <span className="block truncate text-xs text-muted-foreground">{c.detalle}</span>
                  </span>
                  <span className={cn('shrink-0 rounded-md border px-2 py-0.5 text-2xs font-medium', c.claseEstado)}>
                    {c.estado}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
