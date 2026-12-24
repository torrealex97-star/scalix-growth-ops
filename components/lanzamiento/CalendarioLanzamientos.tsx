'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Estado, MenuFila, type Tono } from '@/components/cobros/tabla'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn, formatNumber } from '@/lib/utils'
import { diaEvento, diasHasta, ETIQUETA_ESTADO, type Lanzamiento } from './tipos'

// CALENDARIO Y SUS ACCIONES. Toda acción que cambia algo pasa por un diálogo que dice qué va a pasar
// antes de hacerlo. "Abrir" en particular mueve gente de un lanzamiento a otro y cambia a dónde van
// los leads nuevos: antes era un botón sin confirmación.

export type AccionCalendario =
  | { accion: 'programar'; fecha: string; nombre?: string }
  | { accion: 'abrir'; esperado: string }
  | { accion: 'editar'; id: string; nombre?: string; fecha?: string }
  | { accion: 'cerrar'; id: string }
  | { accion: 'borrar'; id: string }

export type Dialogo =
  | { tipo: 'programar' }
  | { tipo: 'abrir' }
  | { tipo: 'editar'; l: Lanzamiento }
  | { tipo: 'cerrar'; l: Lanzamiento }
  | { tipo: 'borrar'; l: Lanzamiento }
  | null

const TONO_ESTADO: Record<Lanzamiento['estado'], Tono> = { programado: 'violeta', abierto: 'verde', cerrado: 'gris' }

export function CalendarioLanzamientos({
  calendario,
  activo,
  siguiente,
  visto,
  puedeEditar,
  motivoSoloLectura,
  ejecutando,
  onAccion,
  onVer,
  dialogo,
  onDialogo,
}: {
  calendario: Lanzamiento[]
  activo: Lanzamiento | null
  siguiente: Lanzamiento | null
  visto: Lanzamiento | null
  puedeEditar: boolean
  motivoSoloLectura: string | null
  ejecutando: boolean
  /** Devuelve true si la acción salió bien (para cerrar el diálogo) o false si falló (se queda abierto). */
  onAccion: (a: AccionCalendario) => Promise<boolean>
  onVer: (id: string) => void
  /** Lo abren también la cabecera y el asistente de activación: por eso lo guarda la pantalla. */
  dialogo: Dialogo
  onDialogo: (d: Dialogo) => void
}) {
  const [fecha, setFecha] = useState('')
  const [nombre, setNombre] = useState('')

  const [lista, setLista] = useState(false)

  useEffect(() => {
    if (dialogo?.tipo !== 'editar') return
    setFecha(dialogo.l.fecha)
    setNombre(dialogo.l.label)
  }, [dialogo])

  const cerrar = () => {
    onDialogo(null)
    setFecha('')
    setNombre('')
  }
  const abrir = (d: Dialogo) => {
    setLista(false)
    onDialogo(d)
  }
  const lanzar = async (a: AccionCalendario) => {
    if (await onAccion(a)) cerrar()
  }
  const minFecha = activo ? activo.fecha : undefined

  // Sin nada abierto, lo que importa es la próxima fecha.
  const foco = visto ?? siguiente
  const dias = foco ? diasHasta(foco.fecha) : 0
  const despues = siguiente && siguiente.id !== foco?.id ? siguiente : null

  return (
    <section aria-label="Lanzamiento" className="dashboard-card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
      {foco ? (
        <>
          <p className="flex items-baseline gap-1 whitespace-nowrap text-sm text-muted-foreground">
            {dias < 0 && 'hace'}
            <span className="text-3xl font-bold tabular-nums tracking-tight text-foreground">
              {dias === 0 ? 'Hoy' : formatNumber(Math.abs(dias))}
            </span>
            {dias !== 0 && (Math.abs(dias) === 1 ? 'día' : 'días')}
          </p>
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-semibold text-foreground">
              {foco.label}
              <Estado tono={TONO_ESTADO[foco.estado]}>
                {activo?.id === foco.id ? 'Abierto · recibe leads' : ETIQUETA_ESTADO[foco.estado]}
              </Estado>
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Evento el {diaEvento(foco.fecha)}
              {despues && ` · después, ${despues.label} (${diaEvento(despues.fecha)})`}
            </p>
            {motivoSoloLectura && <p className="mt-1 text-xs text-muted-foreground">{motivoSoloLectura}</p>}
          </div>
        </>
      ) : (
        <p className="flex-1 text-sm text-muted-foreground">
          {calendario.length > 0
            ? 'No hay ninguna fecha por delante.'
            : `Todavía no hay ninguna fecha.${puedeEditar ? ' Empieza por «Programar fecha».' : ''}`}
        </p>
      )}

      {calendario.length > 0 && (
        <Popover open={lista} onOpenChange={setLista}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              Cambiar de lanzamiento <ChevronDown className="ml-1.5 h-4 w-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-80 w-80 overflow-y-auto p-1">
            <ul>
              {calendario.map((l) => {
                const datos = (
                  <>
                    <span className="block truncate text-sm font-medium text-foreground">{l.label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {diaEvento(l.fecha)} · {ETIQUETA_ESTADO[l.estado].toLowerCase()}
                    </span>
                  </>
                )
                return (
                  <li key={l.id} className={cn('flex items-center rounded-md', visto?.id === l.id && 'bg-muted')}>
                    {/* Programado no recibe leads: no tiene datos que ver. */}
                    {l.estado === 'programado' ? (
                      <div className="min-w-0 flex-1 px-2.5 py-2">{datos}</div>
                    ) : (
                      <button
                        type="button"
                        aria-pressed={visto?.id === l.id}
                        onClick={() => {
                          setLista(false)
                          onVer(l.id)
                        }}
                        className="min-w-0 flex-1 rounded-md px-2.5 py-2 text-left hover:bg-muted"
                      >
                        {datos}
                      </button>
                    )}
                    {puedeEditar && (
                      <MenuFila
                        etiqueta={`Acciones de ${l.label}`}
                        acciones={[
                          { texto: 'Editar', onClick: () => abrir({ tipo: 'editar', l }) },
                          l.estado === 'abierto' && {
                            texto: 'Cerrar',
                            onClick: () => abrir({ tipo: 'cerrar', l }),
                          },
                          l.estado === 'programado' && {
                            texto: 'Borrar',
                            peligro: true,
                            onClick: () => abrir({ tipo: 'borrar', l }),
                          },
                        ]}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </PopoverContent>
        </Popover>
      )}

      {/* ── Programar / editar ─────────────────────────────────────────── */}
      <Dialog
        open={dialogo?.tipo === 'programar' || dialogo?.tipo === 'editar'}
        onOpenChange={(o) => !o && !ejecutando && cerrar()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogo?.tipo === 'editar' ? 'Editar lanzamiento' : 'Programar un lanzamiento'}</DialogTitle>
            <DialogDescription>
              {dialogo?.tipo === 'editar'
                ? 'El nombre se puede cambiar siempre. La fecha, solo mientras no se haya abierto.'
                : 'Programar solo reserva la fecha. No recibe leads hasta que lo abras.'}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (dialogo?.tipo === 'editar') {
                void lanzar({
                  accion: 'editar',
                  id: dialogo.l.id,
                  nombre,
                  fecha: dialogo.l.estado === 'programado' ? fecha : undefined,
                })
              } else void lanzar({ accion: 'programar', fecha, nombre: nombre || undefined })
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="lz-fecha">Día del evento</Label>
              <Input
                id="lz-fecha"
                type="date"
                required
                value={fecha}
                min={dialogo?.tipo === 'programar' ? minFecha : undefined}
                disabled={dialogo?.tipo === 'editar' && dialogo.l.estado !== 'programado'}
                onChange={(e) => setFecha(e.target.value)}
              />
              {dialogo?.tipo === 'programar' && activo && (
                <p className="text-xs text-muted-foreground">Tiene que ser posterior a {diaEvento(activo.fecha)}.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lz-nombre">Nombre{dialogo?.tipo === 'programar' ? ' (opcional)' : ''}</Label>
              <Input
                id="lz-nombre"
                value={nombre}
                maxLength={80}
                required={dialogo?.tipo === 'editar'}
                placeholder="Si lo dejas vacío, se usa la fecha"
                onChange={(e) => setNombre(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={cerrar} disabled={ejecutando}>
                Cancelar
              </Button>
              <Button type="submit" disabled={ejecutando || !fecha}>
                {ejecutando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                {dialogo?.tipo === 'editar' ? 'Guardar' : 'Programar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Abrir ──────────────────────────────────────────────────────── */}
      <AlertDialog open={dialogo?.tipo === 'abrir'} onOpenChange={(o) => !o && !ejecutando && cerrar()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Abrir {siguiente?.label}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Al abrirlo:</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>
                    Los leads nuevos que mande GHL se apuntarán a <strong>{siguiente?.label}</strong>
                    {siguiente ? ` (evento del ${diaEvento(siguiente.fecha)})` : ''}.
                  </li>
                  {activo ? (
                    <li>
                      Quien se apuntó a {activo.label} <strong>después</strong> de su evento ({diaEvento(activo.fecha)})
                      se mueve a este, porque llegó cuando aquel ya había pasado.
                    </li>
                  ) : (
                    <li>Es el primero de esta subcuenta: no hay apuntados que mover.</li>
                  )}
                  <li>No se puede deshacer desde aquí. Si te equivocas de fecha, ciérralo y programa otra.</li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={ejecutando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={ejecutando || !siguiente}
              onClick={(e) => {
                e.preventDefault()
                if (siguiente) void lanzar({ accion: 'abrir', esperado: siguiente.id })
              }}
            >
              {ejecutando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Abrir lanzamiento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Cerrar / borrar ────────────────────────────────────────────── */}
      <AlertDialog
        open={dialogo?.tipo === 'cerrar' || dialogo?.tipo === 'borrar'}
        onOpenChange={(o) => !o && !ejecutando && cerrar()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialogo?.tipo === 'cerrar'
                ? `¿Cerrar ${dialogo.l.label}?`
                : `¿Borrar ${dialogo?.tipo === 'borrar' ? dialogo.l.label : ''}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialogo?.tipo === 'cerrar'
                ? 'Pasa a histórico: conserva sus leads, su contenido y su informe, pero deja de recibir leads. Hasta que abras otro, los leads que mande GHL no se apuntarán a ninguno. No se puede reabrir.'
                : 'Se quita la fecha del calendario junto con el contenido y el checklist que hubieras preparado para ella. Como aún no se ha abierto, no tiene leads.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={ejecutando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={ejecutando}
              className={dialogo?.tipo === 'borrar' ? 'bg-red-600 text-white hover:bg-red-700' : undefined}
              onClick={(e) => {
                e.preventDefault()
                if (dialogo?.tipo === 'cerrar') void lanzar({ accion: 'cerrar', id: dialogo.l.id })
                if (dialogo?.tipo === 'borrar') void lanzar({ accion: 'borrar', id: dialogo.l.id })
              }}
            >
              {ejecutando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {dialogo?.tipo === 'cerrar' ? 'Cerrar lanzamiento' : 'Borrar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
