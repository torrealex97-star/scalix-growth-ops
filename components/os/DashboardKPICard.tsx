import type { ReactNode } from 'react'
import { TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { IconoMetrica } from '@/components/os/IconoMetrica'
import { InfoHint } from '@/components/ui/info-hint'
import { Skeleton } from '@/components/ui/skeleton'
import { iconoDeMetrica } from '@/lib/metrics/icono'
import { cn } from '@/lib/utils'

// LA TARJETA DE UNA CIFRA. Una sola para toda la app (ficha M-06): nombre, cifra, nota, variación y estado.
// No calcula ni decide el estado: se lo dan. Quien tenga una `MetricaMedida` usa `components/metrics/KpiCard`,
// que se pinta con esta.

type Tono = 'ok' | 'aviso' | 'mal'
const COLOR: Record<Tono, string> = { ok: 'text-emerald-400', aviso: 'text-amber-400', mal: 'text-red-400' }

interface KPICardProps {
  title: ReactNode
  /** Nombre de la métrica cuando el título no es texto plano: de él sale el icono. */
  nombre?: string
  /** `null`: no hay dato. Se dice, nunca se pinta un cero. */
  value: string | number | null
  /** Qué falta cuando no hay dato. */
  sinDato?: string
  /** Color de la cifra cuando ella misma es la noticia. */
  tone?: Tono
  /** Estado con palabras: el color solo no lo entiende todo el mundo. */
  estado?: { texto: string; tono?: Tono }
  prefix?: string
  suffix?: string
  delta?: number
  deltaType?: 'up' | 'down' | 'neutral'
  deltaSentiment?: 'positive' | 'negative' | 'neutral'
  loading?: boolean
  /** La base de la cifra («24 de 36 con resultado»). Se ve siempre. */
  description?: ReactNode
  /** Qué significa. Va tras el icono de ayuda para no llenar la tarjeta de texto. */
  ayuda?: string
  // Comparación explícita (punto 12: nunca mostrar "+23%" sin decir contra qué).
  compareLabel?: string
  // Sparkline opcional (recharts) — solo para KPIs donde la tendencia rápida aporta (punto 11).
  spark?: ReactNode
  // Sin objetivo configurado la tarjeta se muestra limpia, nunca un falso "0% del objetivo".
  target?: {
    status: 'verde' | 'ambar' | 'rojo'
    gap: string
    label: string
  }
  /** Para filas de seis u ocho cifras. */
  compact?: boolean
  className?: string
  children?: ReactNode
}

// Diferencia con el objetivo: el signo acompaña siempre al color.
export function TargetRow({ target }: { target: NonNullable<KPICardProps['target']> }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      <span
        className={cn(
          'font-medium tabular-nums',
          target.status === 'verde' && 'text-emerald-400',
          target.status === 'ambar' && 'text-amber-400',
          target.status === 'rojo' && 'text-red-400'
        )}
      >
        {target.gap}
      </span>
      <span className="text-muted-foreground">{target.label}</span>
    </div>
  )
}

export function KPICard({
  title,
  nombre = typeof title === 'string' ? title : undefined,
  value,
  sinDato = 'Sin datos',
  tone,
  estado,
  prefix,
  suffix,
  delta,
  deltaType,
  deltaSentiment,
  loading = false,
  description,
  ayuda,
  compareLabel,
  spark,
  target,
  compact = false,
  className,
  children,
}: KPICardProps) {
  const visual = nombre ? iconoDeMetrica(nombre) : null
  return (
    <div className={cn('dashboard-card', compact ? 'p-4' : 'p-5', className)}>
      <div className="flex items-start justify-between gap-2">
        <div className={cn('flex min-w-0 items-center gap-2 text-muted-foreground', compact ? 'text-xs' : 'text-sm')}>
          {visual && <IconoMetrica icono={visual.Icono} familia={visual.familia} pequeno={compact} />}
          <span className="min-w-0">{title}</span>
          {ayuda && <InfoHint text={ayuda} />}
        </div>
        {estado && (
          <span className={cn('shrink-0 text-xs', estado.tono ? COLOR[estado.tono] : 'text-muted-foreground')}>
            {estado.texto}
          </span>
        )}
      </div>

      {loading ? (
        <Skeleton className="mt-3 h-8 w-24 rounded bg-muted" />
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
            {value === null ? (
              <span className="text-sm font-medium text-muted-foreground">{sinDato}</span>
            ) : (
              <span
                className={cn(
                  'font-semibold tracking-tight tabular-nums',
                  compact ? 'text-xl' : 'text-[clamp(1.4rem,2.2vw,1.875rem)] leading-tight',
                  tone ? COLOR[tone] : 'text-foreground'
                )}
              >
                {prefix}
                {value}
                {suffix}
              </span>
            )}
            {spark && <div className="h-10 w-20 shrink-0">{spark}</div>}
          </div>

          {(delta !== undefined || description || compareLabel) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              {delta !== undefined && deltaType && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-semibold tabular-nums',
                    (deltaSentiment ? deltaSentiment === 'positive' : deltaType === 'up') &&
                      cn('bg-emerald-400/15', COLOR.ok),
                    (deltaSentiment ? deltaSentiment === 'negative' : deltaType === 'down') &&
                      cn('bg-red-400/15', COLOR.mal)
                  )}
                >
                  {deltaType === 'up' && <TrendingUp className="h-3 w-3" />}
                  {deltaType === 'down' && <TrendingDown className="h-3 w-3" />}
                  {deltaType === 'neutral' && <Minus className="h-3 w-3" />}
                  {delta > 0 ? '+' : ''}
                  {delta}%
                </span>
              )}
              {(compareLabel ?? description) && <span>{compareLabel ?? description}</span>}
            </div>
          )}

          {target && <TargetRow target={target} />}
          {children}
        </>
      )}
    </div>
  )
}
