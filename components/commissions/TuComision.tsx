import { TONO, sinDecimales } from '@/components/cobros/tabla'
import { monthLabel } from '@/lib/analytics'
import type { comisionFutura, comisionPorEstado } from '@/lib/dashboard/setter'

/** La comisión de una persona repartida por estado, y lo que falta por llegar con el mes en que se le paga. */
export function TuComision({
  comision,
  futura,
  titulo = 'Tu comisión',
}: {
  comision: ReturnType<typeof comisionPorEstado>
  /** `undefined`: cargando. `null`: no se pudo leer. */
  futura: ReturnType<typeof comisionFutura> | null | undefined
  titulo?: string
}) {
  const partes = [
    { nombre: 'Pagada', n: comision.pagada, color: TONO.verde },
    { nombre: 'Por pagar', n: comision.porPagar, color: TONO.marca },
    { nombre: 'Por aprobar', n: comision.porAprobar, color: TONO.tenue },
  ]
  return (
    <>
      <h2 className="text-sm text-muted-foreground">{titulo}</h2>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{sinDecimales(comision.total)}</p>
      <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
        {partes
          .filter((p) => p.n > 0)
          .map((p) => (
            <span key={p.nombre} style={{ flexGrow: p.n, flexBasis: 0, background: p.color }} />
          ))}
      </div>
      <dl className="mt-3 space-y-1.5 text-sm">
        {partes.map((p) => (
          <div key={p.nombre} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />
            <dt className="flex-1 text-muted-foreground">{p.nombre}</dt>
            <dd className="tabular-nums text-foreground">{sinDecimales(p.n)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 border-t border-border pt-4 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-medium text-foreground">Comisión futura</h3>
          <span className="font-semibold tabular-nums text-foreground">
            {futura === undefined ? '…' : futura === null ? 'No se pudo leer' : sinDecimales(futura.total)}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Se te paga el mes siguiente a que el cliente pague su cuota.
        </p>
        {!!futura?.meses.length && (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {futura.meses.map((m) => (
              <li key={m.mes}>
                <span className="text-muted-foreground">{monthLabel(m.mes)}</span>{' '}
                <span className="tabular-nums text-foreground">{sinDecimales(m.importe)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
