// CUÁNTO ENTRA, EN QUÉ SE VA Y QUÉ QUEDA. Una cascada: cada barra empieza donde acaba la anterior, así que se ve qué se
// lleva más y la suma siempre cuadra con el resultado. Las cifras vienen de lib/finance/pnl.ts; aquí no se calcula nada.

import type { ReactNode } from 'react'
import { TONO, sinDecimales } from '@/components/cobros/tabla'
import { cn, formatNumber } from '@/lib/utils'

export type Resta = { label: string; amount: number }

const CENTIMO = 0.01

export function QueQueda({
  mes,
  entra,
  restas,
  queda,
  margen,
  pie,
}: {
  mes: string
  entra: number
  restas: Resta[]
  queda: number
  /** Sobre ingresos netos (cobros menos devoluciones y descuentos), en %. */
  margen: number | null
  pie?: ReactNode
}) {
  const visibles = restas.filter((r) => Math.abs(r.amount) >= CENTIMO)
  // Si las partidas no explican todo el resultado, se dice: una cascada que no llega al final engaña.
  const sinExplicar = entra - restas.reduce((t, r) => t + r.amount, 0) - queda
  if (Math.abs(sinExplicar) >= CENTIMO) visibles.push({ label: 'Otros ajustes', amount: sinExplicar })

  let resto = entra
  const pasos = visibles.map((r) => {
    const antes = resto
    resto -= r.amount
    return { ...r, desde: Math.min(antes, resto), hasta: Math.max(antes, resto) }
  })
  const min = Math.min(0, queda, ...pasos.map((p) => p.desde))
  const max = Math.max(0, entra, queda, ...pasos.map((p) => p.hasta))
  const ancho = max - min || 1

  const fila = (label: string, importe: string, desde: number, hasta: number, color: string, fuerte = false) => (
    <li
      key={label}
      className="grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-3 text-sm sm:grid-cols-[9rem_1fr_6.5rem]"
    >
      <span className={cn('truncate', fuerte ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
      <span className="relative h-2.5 rounded-full bg-foreground/[0.05]" aria-hidden>
        <span
          className="absolute inset-y-0 rounded-full"
          style={{
            left: `${((desde - min) / ancho) * 100}%`,
            width: `${Math.max(((hasta - desde) / ancho) * 100, 0.6)}%`,
            background: color,
          }}
        />
      </span>
      <span className={cn('text-right tabular-nums', fuerte && 'font-semibold')}>{importe}</span>
    </li>
  )

  return (
    <section className="dashboard-card min-w-0 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Qué queda · {mes}</h2>
        <span className="text-xs text-muted-foreground">antes de impuestos</span>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <span className={cn('text-3xl font-bold tracking-tight tabular-nums', queda < 0 && 'text-red-400')}>
          {sinDecimales(queda)}
        </span>
        {margen !== null && Number.isFinite(margen) && (
          <span className="text-sm text-muted-foreground">
            {margen < 0
              ? 'se gastó más de lo que entró'
              : `${formatNumber(Math.round(margen))} de cada 100 € que entran`}
          </span>
        )}
      </p>
      {entra === 0 && !visibles.length ? (
        <p className="py-14 text-center text-sm text-muted-foreground">Sin cobros ni gastos este mes.</p>
      ) : (
        <ul className="mt-5 space-y-3">
          {fila('Cobrado', sinDecimales(entra), 0, entra, TONO.marca, true)}
          {pasos.map((p) =>
            fila(
              p.label,
              `${p.amount > 0 ? '−' : '+'} ${sinDecimales(Math.abs(p.amount))}`,
              p.desde,
              p.hasta,
              TONO.tenue
            )
          )}
          {fila(
            'Queda',
            sinDecimales(queda),
            Math.min(0, queda),
            Math.max(0, queda),
            queda < 0 ? TONO.rojo : TONO.marca,
            true
          )}
        </ul>
      )}
      {pie && <div className="mt-4 text-xs text-muted-foreground">{pie}</div>}
    </section>
  )
}
