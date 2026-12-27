'use client'

import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ordenarPasos, type PasoJourney } from '@/lib/students/journey'

const cls =
  'text-xs rounded-md border border-border bg-muted text-foreground px-2 py-1 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500'

/**
 * Catálogo de pasos del journey de una subcuenta: añadir, renombrar y reordenar.
 *
 * Es lo único que hay que tocar para que el pipeline deje de coincidir con la semilla: el catálogo vive en la base por
 * subcuenta, así que estos cambios se ven en el kanban, en los filtros y en el selector de cada alumno. Renombrar no
 * mueve a nadie de paso —el progreso apunta al `id` del paso, no a su nombre— y reordenar no cambia el paso de nadie.
 */
export function StudentsJourneyStepsDialog({
  open,
  onOpenChange,
  tenant,
  journey,
  pasos,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  tenant: string
  /** Journey que se está editando (el del filtro, o el primero de la subcuenta). */
  journey: string
  /** Catálogo completo de la subcuenta; el diálogo se queda con los pasos de este journey. */
  pasos: PasoJourney[]
  onSaved: (pasos: PasoJourney[]) => void
}) {
  const [nombre, setNombre] = useState('')
  const [categoria, setCategoria] = useState('')
  // Borradores del nombre por paso: se escriben aquí y solo se mandan al salir del campo, para no guardar por tecla.
  const [borradores, setBorradores] = useState<Record<string, string>>({})
  const [guardando, setGuardando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const delJourney = ordenarPasos(pasos.filter((p) => p.journey === journey))
  const categorias = [...new Set(delJourney.map((p) => p.category))]

  async function enviar(metodo: 'POST' | 'PATCH', cuerpo: unknown, clave: string): Promise<boolean> {
    setGuardando(clave)
    setError(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/journey/steps`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })
      const datos = (await res.json().catch(() => ({}))) as { steps?: PasoJourney[]; error?: string }
      if (!res.ok) throw new Error(datos.error || 'No se pudo guardar el cambio')
      // El servidor devuelve el catálogo releído: la pantalla repinta con lo que quedó guardado de verdad.
      onSaved(datos.steps ?? [])
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio')
      return false
    } finally {
      setGuardando(null)
    }
  }

  const renombrar = async (paso: PasoJourney) => {
    const nuevo = (borradores[paso.id] ?? paso.name).trim()
    if (!nuevo || nuevo === paso.name) {
      setBorradores((prev) => ({ ...prev, [paso.id]: paso.name }))
      return
    }
    if (!(await enviar('PATCH', { id: paso.id, name: nuevo }, `nombre-${paso.id}`))) {
      setBorradores((prev) => ({ ...prev, [paso.id]: paso.name }))
    }
  }

  const mover = async (indice: number, delta: -1 | 1) => {
    const destino = indice + delta
    if (destino < 0 || destino >= delJourney.length) return
    const orden = delJourney.map((p) => p.id)
    ;[orden[indice], orden[destino]] = [orden[destino], orden[indice]]
    await enviar('PATCH', { journey, order: orden }, 'orden')
  }

  const anadir = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault()
    if (!categoria.trim()) {
      setError('Indica a qué categoría pertenece el paso')
      return
    }
    if (await enviar('POST', { journey, name: nombre.trim(), category: categoria.trim() }, 'crear')) {
      setNombre('')
      setCategoria('')
    }
  }

  const ocupado = guardando !== null
  const botonIcono =
    'rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-30'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Pasos de «{journey}»</DialogTitle>
          <DialogDescription>
            Añade, renombra o reordena los pasos de esta subcuenta. Se aplica al kanban, a los filtros y al selector de
            cada cliente; nadie cambia de paso.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[45vh] space-y-1.5 overflow-y-auto pr-1">
          {delJourney.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">Este journey todavía no tiene pasos.</p>
          ) : (
            delJourney.map((paso, indice) => (
              <div key={paso.id} className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-1.5">
                <span className="w-5 shrink-0 text-center text-2xs text-muted-foreground">{indice + 1}</span>
                <div className="min-w-0 flex-1">
                  <input
                    aria-label={`Nombre del paso ${paso.name}`}
                    value={borradores[paso.id] ?? paso.name}
                    maxLength={80}
                    disabled={ocupado}
                    onChange={(e) => setBorradores((prev) => ({ ...prev, [paso.id]: e.target.value }))}
                    onBlur={() => void renombrar(paso)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    className={`${cls} w-full`}
                  />
                  <p className="mt-0.5 text-3xs text-muted-foreground">
                    {paso.category}
                    {paso.is_terminal ? ' · cierre del journey' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void mover(indice, -1)}
                  disabled={indice === 0 || ocupado}
                  aria-label={`Subir ${paso.name}`}
                  className={botonIcono}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void mover(indice, 1)}
                  disabled={indice === delJourney.length - 1 || ocupado}
                  aria-label={`Bajar ${paso.name}`}
                  className={botonIcono}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <form onSubmit={(e) => void anadir(e)} className="space-y-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[150px] flex-1">
              <label htmlFor="journey-paso-nombre" className="mb-1 block text-2xs text-muted-foreground">
                Nuevo paso
              </label>
              <input
                id="journey-paso-nombre"
                value={nombre}
                maxLength={80}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Caso de éxito en vídeo"
                className={`${cls} w-full`}
              />
            </div>
            <div className="min-w-[130px] flex-1">
              <label htmlFor="journey-paso-categoria" className="mb-1 block text-2xs text-muted-foreground">
                Categoría
              </label>
              <input
                id="journey-paso-categoria"
                list="journey-paso-categorias"
                value={categoria}
                maxLength={80}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder={categorias[0] ?? 'Roleplay'}
                className={`${cls} w-full`}
              />
              <datalist id="journey-paso-categorias">
                {categorias.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
            <button
              type="submit"
              disabled={!nombre.trim() || ocupado}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
            >
              {guardando === 'crear' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Añadir
            </button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-red-400">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}
