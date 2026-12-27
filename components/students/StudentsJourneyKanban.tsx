'use client'

import Link from 'next/link'
import { ExternalLink, GripVertical } from 'lucide-react'
import { formatCurrency, formatPercent } from '@/lib/utils'
import { SIN_PASO, type PasoJourney } from '@/lib/students/journey'
import { useTenant } from '@/lib/tenant-context'

export type EstudianteKanban = {
  id: string
  nombre: string
  email: string | null
  programa: string | null
  /** Importe de la matrícula. `null` = la persona que mira no puede ver dinero (ni se le ha pedido). */
  importe: number | null
  /** Paso actual guardado. `null` = todavía sin paso (no es el primero del journey). */
  stepId: string | null
  engagement: 'bajo' | 'medio' | 'alto' | null
  /** Contacto de la venta: sin él no hay ficha que abrir (la tarjeta se queda sin enlace, no apunta a otra persona). */
  contactId: string | null
}

const ENGAGEMENT: Record<NonNullable<EstudianteKanban['engagement']>, string> = {
  bajo: 'bg-red-500/20 text-red-400 border-red-500/30',
  medio: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  alto: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
}

/**
 * Kanban del journey del alumno: una columna por paso del pipeline y una tarjeta por alumn@ en el paso donde está.
 *
 * Se puede arrastrar (ratón) y usar el selector de la tarjeta (teclado y táctil): el arrastre solo no es accesible, y
 * en móvil no existe. Las dos vías llaman a `onMove`, y la tarjeta se pinta optimista desde la página.
 */
export function StudentsJourneyKanban({
  estudiantes,
  pasos,
  pasosTodos,
  onMove,
  savingId,
}: {
  estudiantes: EstudianteKanban[]
  /** Columnas visibles (ya filtradas por jornada/categoría). */
  pasos: PasoJourney[]
  /** Todas las opciones del selector, para poder mover a un paso fuera del filtro actual. */
  pasosTodos: PasoJourney[]
  onMove: (saleId: string, stepId: string | null) => void
  savingId: string | null
}) {
  const tenant = useTenant()
  const porPaso = new Map<string, EstudianteKanban[]>()
  porPaso.set(SIN_PASO, [])
  for (const paso of pasos) porPaso.set(paso.id, [])
  // Una tarjeta con un paso que NO es de las columnas visibles no se cae en «Sin paso»: eso diría que no tiene paso
  // cuando sí lo tiene. La página ya filtra por jornada/categoría, así que no debería llegar ninguna; si llega, se
  // omite en vez de mentir y el recuento de la cabecera sigue cuadrando con lo que se ve.
  for (const est of estudiantes) {
    if (!est.stepId) porPaso.get(SIN_PASO)!.push(est)
    else if (porPaso.has(est.stepId)) porPaso.get(est.stepId)!.push(est)
  }
  const total = [...porPaso.values()].reduce((suma, lista) => suma + lista.length, 0)

  const columnas: { id: string; label: string; terminal: boolean; alumnos: EstudianteKanban[] }[] = [
    { id: SIN_PASO, label: 'Sin paso', terminal: false, alumnos: porPaso.get(SIN_PASO) ?? [] },
    ...pasos.map((p) => ({
      id: p.id,
      label: p.name,
      terminal: p.is_terminal,
      alumnos: porPaso.get(p.id) ?? [],
    })),
  ]

  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {columnas.map((col) => {
        const pct = total > 0 ? (col.alumnos.length / total) * 100 : null
        return (
          <section
            key={col.id}
            aria-label={`${col.label}, ${col.alumnos.length} clientes`}
            onDragOver={(event) => {
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
            }}
            onDrop={(event) => {
              event.preventDefault()
              const saleId = event.dataTransfer.getData('text/plain')
              if (saleId) onMove(saleId, col.id === SIN_PASO ? null : col.id)
            }}
            className={`flex w-[264px] shrink-0 flex-col rounded-lg border bg-card/40 ${
              col.terminal ? 'border-emerald-500/30' : 'border-border'
            }`}
          >
            <div className="flex items-start justify-between gap-2 border-b border-border/60 px-3 py-2.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-foreground" title={col.label}>
                  {col.label}
                </h3>
                <p className="mt-0.5 text-2xs text-muted-foreground">
                  {col.alumnos.length} {col.alumnos.length === 1 ? 'cliente' : 'clientes'}
                  {pct !== null ? ` · ${formatPercent(pct, 0)}` : ''}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {col.alumnos.length}
              </span>
            </div>

            <div className="max-h-[70vh] flex-1 space-y-2 overflow-y-auto p-2.5">
              {col.alumnos.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">Nadie en este paso</p>
              ) : (
                col.alumnos.map((est) => (
                  <article
                    key={est.id}
                    draggable={savingId !== est.id}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', est.id)
                    }}
                    className={`rounded-lg border border-border bg-card p-2.5 transition-colors hover:border-brand-500/50 ${
                      savingId === est.id ? 'opacity-60' : 'cursor-grab active:cursor-grabbing'
                    }`}
                  >
                    <div className="flex items-start gap-1.5">
                      <GripVertical aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/60" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground" title={est.nombre}>
                          {est.nombre}
                        </p>
                        {est.email && (
                          <p className="truncate text-2xs text-muted-foreground" title={est.email}>
                            {est.email}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {est.programa && (
                        <span className="truncate rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                          {est.programa}
                        </span>
                      )}
                      {est.importe !== null && (
                        <span className="text-3xs text-foreground">{formatCurrency(est.importe)}</span>
                      )}
                      {est.engagement && (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-3xs ${ENGAGEMENT[est.engagement]}`}
                          title={`Engagement ${est.engagement}`}
                        >
                          {est.engagement}
                        </span>
                      )}
                    </div>

                    <select
                      aria-label={`Mover a ${est.nombre} a otro paso del journey`}
                      value={est.stepId ?? SIN_PASO}
                      disabled={savingId === est.id}
                      onChange={(e) => onMove(est.id, e.target.value === SIN_PASO ? null : e.target.value)}
                      className="mt-2 w-full rounded-md border border-border bg-muted px-2 py-1 text-xs text-foreground focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60"
                    >
                      <option value={SIN_PASO}>Sin paso</option>
                      {pasosTodos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.category} · {p.name}
                        </option>
                      ))}
                    </select>

                    {est.contactId && (
                      <Link
                        href={`/${tenant}/crm/contactos/${est.contactId}?tab=alumno`}
                        className="mt-1.5 inline-flex items-center gap-1 text-3xs text-brand-400 hover:text-brand-300 hover:underline"
                      >
                        <ExternalLink aria-hidden="true" className="h-3 w-3" />
                        Abrir ficha
                      </Link>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
