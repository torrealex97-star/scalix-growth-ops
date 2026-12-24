'use client'

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { formatDateTime, formatNumber } from '@/lib/utils'
import type { LeadDetalle } from './tipos'

const DESGLOSE: { clave: keyof NonNullable<LeadDetalle['desglose']>; label: string }[] = [
  { clave: 'independencia', label: 'Independencia' },
  { clave: 'ingresos', label: 'Ingresos' },
  { clave: 'ambicion', label: 'Ambición' },
  { clave: 'edad', label: 'Edad' },
  { clave: 'relacionIA', label: 'Experiencia previa' },
]

const siNo = (v: boolean | null) => (v === null ? '—' : v ? 'Sí' : 'No')

/** Todo lo que se sabe de un apuntado: qué hizo, de dónde viene, su nota y lo que contestó. */
export function FichaLead({ lead, onCerrar }: { lead: LeadDetalle | null; onCerrar: () => void }) {
  return (
    <Sheet open={Boolean(lead)} onOpenChange={(o) => !o && onCerrar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {lead && (
          <>
            <SheetHeader>
              <SheetTitle>{lead.nombre || 'Sin nombre'}</SheetTitle>
              <SheetDescription>
                {[lead.email, lead.phone].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
              </SheetDescription>
            </SheetHeader>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Se apuntó</dt>
                <dd className="text-foreground">{formatDateTime(lead.fecha)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Confirmó asistencia</dt>
                <dd className="text-foreground">{siNo(lead.confirmado)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Agendó llamada</dt>
                <dd className="text-foreground">{siNo(lead.agendo)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Compró</dt>
                <dd className="text-foreground">{siNo(lead.compro)}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">Anuncio · campaña</dt>
                <dd className="break-words text-foreground">
                  {lead.anuncio ?? '—'} · {lead.campana ?? '—'}
                </dd>
              </div>
            </dl>

            <h4 className="mt-6 text-sm font-semibold text-foreground">
              Calidad{' '}
              {lead.quality !== null && (
                <span className="font-normal text-muted-foreground">
                  {formatNumber(lead.quality, { maximumFractionDigits: 1 })}/10
                </span>
              )}
            </h4>
            {lead.desglose ? (
              <ul className="mt-2 space-y-1 text-sm">
                {DESGLOSE.map((d) => (
                  <li key={d.clave} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">{d.label}</span>
                    <span className="text-foreground">
                      {formatNumber(lead.desglose![d.clave], { maximumFractionDigits: 1 })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No ha contestado la encuesta: no tiene nota.</p>
            )}

            <h4 className="mt-6 text-sm font-semibold text-foreground">Respuestas de la encuesta</h4>
            {lead.respuestas.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Sin respuestas guardadas.</p>
            ) : (
              <dl className="mt-2 space-y-3 text-sm">
                {lead.respuestas.map((r, i) => (
                  <div key={i}>
                    <dt className="text-xs text-muted-foreground">{r.q}</dt>
                    <dd className="whitespace-pre-wrap break-words text-foreground">{r.a}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
