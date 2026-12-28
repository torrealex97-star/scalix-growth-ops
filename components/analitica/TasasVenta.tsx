import type { ReactNode } from 'react'
import { ArrowDown, ArrowRight, ArrowUp } from 'lucide-react'
import { TargetRow } from '@/components/os/DashboardKPICard'
import { InfoHint } from '@/components/ui/info-hint'
import { cn } from '@/lib/utils'

export type Comparacion = {
  deltaType?: 'up' | 'down' | 'neutral'
  deltaSentiment?: 'positive' | 'negative' | 'neutral'
  /** «antes 50,0%»: el valor anterior, no una variación de un porcentaje. */
  compareLabel?: string
}

/** Flecha y valor anterior. El color dice si es mejor o peor; la flecha, hacia dónde va. */
export function Antes({ deltaType, deltaSentiment, compareLabel }: Comparacion) {
  if (!compareLabel) return null
  const Flecha = deltaType === 'up' ? ArrowUp : deltaType === 'down' ? ArrowDown : ArrowRight
  const lectura = deltaSentiment === 'positive' ? 'mejora' : deltaSentiment === 'negative' ? 'empeora' : 'igual'
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
      {deltaType && (
        <Flecha
          role="img"
          aria-label={lectura}
          className={cn(
            'h-3 w-3',
            deltaSentiment === 'positive' && 'text-emerald-400',
            deltaSentiment === 'negative' && 'text-red-400'
          )}
        />
      )}
      {compareLabel}
    </span>
  )
}

export type Objetivo = { status: 'verde' | 'ambar' | 'rojo'; gap: string; label: string }

/** Una cifra de la cabecera. */
export function Titular({
  title,
  value,
  description,
  target,
  ...antes
}: { title: string; value: string; description?: ReactNode; target?: Objetivo } & Comparacion) {
  return (
    <div className="min-w-0 border-border p-4 sm:p-5">
      <dt className="text-sm text-muted-foreground">{title}</dt>
      <dd className="mt-1">
        <span className="block text-2xl font-semibold tracking-tight tabular-nums text-foreground sm:text-3xl">
          {value}
        </span>
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <Antes {...antes} />
          {description}
        </span>
        {target && <TargetRow target={target} />}
      </dd>
    </div>
  )
}

/** Una tasa: nombre y base a la izquierda, cifra y valor anterior a la derecha. */
export function FilaTasa({
  title,
  value,
  ayuda,
  description,
  target,
  ...antes
}: {
  title: string
  /** `null` o «—»: no se puede medir; `description` dice por qué. */
  value: string | null
  ayuda?: string
  description?: ReactNode
  target?: Objetivo
} & Comparacion) {
  const sinDato = value === null || value === '—'
  return (
    <li className="flex items-start justify-between gap-4 border-b border-border/60 py-3 last:border-0">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm text-foreground">
          {title}
          {ayuda && <InfoHint text={ayuda} />}
        </p>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        {target && <TargetRow target={target} />}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <span
          className={cn(
            'tabular-nums',
            sinDato ? 'text-sm text-muted-foreground' : 'text-base font-semibold text-foreground'
          )}
        >
          {sinDato ? 'Sin datos' : value}
        </span>
        <Antes {...antes} />
      </div>
    </li>
  )
}

export function GrupoTasas({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="border-b border-border pb-2 text-sm font-semibold text-foreground">{titulo}</h3>
      <ul>{children}</ul>
    </div>
  )
}

/** Parte de un total: nombre, cifra y barra a escala. */
export function FilaBarra({
  nombre,
  cifra,
  nota,
  largo,
}: {
  nombre: string
  cifra: string
  nota: string
  largo: number
}) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate text-foreground">{nombre}</span>
        <span className="shrink-0 tabular-nums">
          <span className="text-muted-foreground">{nota}</span>
          <span className="ml-3 font-semibold text-foreground">{cifra}</span>
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded bg-foreground/[0.06]" aria-hidden>
        <div className="h-full rounded bg-brand-500" style={{ width: `${largo}%` }} />
      </div>
    </li>
  )
}
