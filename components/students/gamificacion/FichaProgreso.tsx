'use client'

import Link from 'next/link'
import { Check } from 'lucide-react'
import { Estado } from '@/components/cobros/tabla'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { AlumnoGamificacion, MisionAdmin } from '@/lib/students/gamificacion-servidor'
import { formatNumber } from '@/lib/utils'

const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`

/** El avance de un alumno y las misiones que se le pueden marcar como hechas. */
export function FichaProgreso({
  alumno,
  misiones,
  contacto,
  ocupado,
  onAlternar,
  onCerrar,
}: {
  alumno: AlumnoGamificacion | null
  misiones: MisionAdmin[]
  contacto: string | null
  ocupado: string | null
  onAlternar: (a: AlumnoGamificacion, m: MisionAdmin, completada: boolean) => void
  onCerrar: () => void
}) {
  return (
    <Sheet open={!!alumno} onOpenChange={(o) => !o && onCerrar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {alumno && (
          <>
            <SheetHeader>
              <SheetTitle>{alumno.alumno}</SheetTitle>
              <SheetDescription>{[alumno.programa, alumno.cohorte].filter(Boolean).join(' · ')}</SheetDescription>
            </SheetHeader>
            {contacto && (
              <Link href={contacto} className="mt-2 inline-block text-sm text-brand-400 hover:underline">
                Ver su ficha completa
              </Link>
            )}
            <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Puntos</dt>
                <dd className="text-lg font-bold tabular-nums text-foreground">{formatNumber(alumno.puntos)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Racha de ahora</dt>
                <dd className="text-foreground">{dias(alumno.racha_actual)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Su mejor racha</dt>
                <dd className="text-foreground">{dias(alumno.racha_maxima)}</dd>
              </div>
            </dl>
            {alumno.alias_ranking && (
              <p className="mt-3 text-xs text-muted-foreground">Sale en el ranking como «{alumno.alias_ranking}».</p>
            )}

            <h3 className="mt-6 border-t border-border pt-4 text-sm font-semibold text-foreground">Insignias</h3>
            <ul className="mt-3 space-y-2.5 text-sm">
              {alumno.insignias.map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3">
                  <span className={i.ganada ? 'text-foreground' : 'text-muted-foreground'}>
                    {i.nombre}
                    <span className="block text-xs text-muted-foreground">{i.descripcion}</span>
                  </span>
                  <Estado tono={i.ganada ? 'marca' : 'gris'}>{i.ganada ? 'La tiene' : 'Todavía no'}</Estado>
                </li>
              ))}
            </ul>

            <h3 className="mt-6 border-t border-border pt-4 text-sm font-semibold text-foreground">Misiones</h3>
            {misiones.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No hay misiones activas.</p>
            ) : (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  Toca una para marcarla como hecha o deshacerla. Los puntos cambian al momento.
                </p>
                <ul className="mt-3 space-y-2">
                  {misiones.map((m) => {
                    const hecha = alumno.misiones_completadas.includes(m.id)
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          aria-pressed={hecha}
                          disabled={ocupado === `comp:${alumno.formation_id}:${m.id}`}
                          onClick={() => onAlternar(alumno, m, hecha)}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted/40 disabled:opacity-50"
                        >
                          <span
                            className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${hecha ? 'border-brand-600 bg-brand-600 text-white' : 'border-border'}`}
                            aria-hidden
                          >
                            {hecha && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <span className="min-w-0 flex-1 text-foreground">{m.title}</span>
                          <span className="tabular-nums text-muted-foreground">+{m.points}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
