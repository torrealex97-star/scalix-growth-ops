import { Fragment, useId } from 'react'
import { formatNumber, formatPercent } from '@/lib/utils'

export interface ConnectedFunnelStage {
  label: string
  value: number
  /** Texto extra del paso cuando necesita nombre («CTR 1,86%»). */
  paso?: string
  /** Coste o aclaración del paso («CPC 0,76 €»). Se pinta debajo de la etapa. */
  detalle?: string
}

// De más oscuro a más claro dentro de la rampa de la marca. El primero lleva texto blanco; el resto, oscuro.
const TONOS = ['--brand-700', '--brand-500', '--brand-400', '--brand-300']
const tono = (i: number, total: number) => TONOS[total <= 1 ? 1 : Math.round((i / (total - 1)) * (TONOS.length - 1))]
const pintura = (i: number, total: number) => `hsl(var(${tono(i, total)}))`
const tinta = (i: number, total: number) => (tono(i, total) === '--brand-700' ? 'text-white' : 'text-slate-950')

/** Diagrama de etapas: la silueta es esquemática, no una escala de volúmenes. */
export function ConnectedFunnel({
  stages,
  loading = false,
  activityOnly = false,
  compact = false,
  nota,
}: {
  stages: ConnectedFunnelStage[]
  loading?: boolean
  compact?: boolean
  activityOnly?: boolean
  /** Sustituye a la nota de pie; `null` la quita cuando el panel ya lo explica en su cabecera. */
  nota?: string | null
}) {
  const id = useId()
  if (loading) return <div className={`${compact ? 'h-28' : 'h-48'} motion-safe:animate-pulse rounded-xl bg-muted`} />

  const n = stages.length
  const alto = compact ? 108 : 176
  const altura = (i: number) => alto - (i / Math.max(n - 1, 1)) * (compact ? 44 : 84)
  const conDetalle = stages.some((s) => s.detalle)
  const ancho = (s: ConnectedFunnelStage) => Math.max(130, formatNumber(s.value).length * 17 + 36)
  // Caída entre el volumen de una etapa y el de la anterior. Se calcula siempre con las cifras que
  // se ven: si la etapa anterior es 0 no hay porcentaje posible (no se divide entre cero).
  const caida = (i: number): string | null => {
    const previa = stages[i - 1]
    const actual = stages[i]
    if (!previa || !actual || previa.value <= 0) return null
    const pct = ((previa.value - actual.value) / previa.value) * 100
    const abs = Math.abs(pct)
    const decimales = abs < 10 && !Number.isInteger(abs) ? 1 : 0
    return `${pct >= 0 ? '−' : '+'}${formatPercent(abs, decimales)}`
  }

  return (
    <div className="connected-funnel">
      <div
        className="connected-funnel-horizontal overflow-x-auto pb-1"
        tabIndex={0}
        role="region"
        aria-label="Etapas del embudo de conversión"
      >
        <div className="flex items-start" style={{ minWidth: stages.reduce((s, e) => s + ancho(e), 0) + (n - 1) * 88 }}>
          {stages.map((stage, i) => (
            <Fragment key={stage.label}>
              {i > 0 && (
                <div className="relative flex w-[88px] shrink-0 items-center justify-center" style={{ height: alto }}>
                  <svg
                    className="absolute inset-0 h-full w-full opacity-45"
                    viewBox={`0 0 88 ${alto}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id={`${id}-${i}`}>
                        <stop stopColor={pintura(i - 1, n)} />
                        <stop offset="1" stopColor={pintura(i, n)} />
                      </linearGradient>
                    </defs>
                    <path
                      d={`M0,${(alto - altura(i - 1)) / 2} C44,${(alto - altura(i - 1)) / 2} 44,${(alto - altura(i)) / 2} 88,${(alto - altura(i)) / 2} V${(alto + altura(i)) / 2} C44,${(alto + altura(i)) / 2} 44,${(alto + altura(i - 1)) / 2} 0,${(alto + altura(i - 1)) / 2}Z`}
                      fill={`url(#${id}-${i})`}
                    />
                  </svg>
                  {caida(i) ? (
                    <span className="relative flex flex-col items-center gap-0.5">
                      <span
                        className="whitespace-nowrap rounded-full border border-border bg-background px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground"
                        title={`Caída respecto al paso anterior`}
                        aria-label={`Caída de ${caida(i)?.replace('−', '')} respecto al paso anterior`}
                      >
                        {caida(i)}
                      </span>
                      <span className="text-3xs leading-none text-muted-foreground">caída</span>
                      {stage.paso ? (
                        <span className="whitespace-nowrap text-3xs leading-none text-muted-foreground">
                          {stage.paso}
                        </span>
                      ) : null}
                    </span>
                  ) : stage.paso ? (
                    <span className="relative whitespace-nowrap rounded-full border border-border bg-background px-2 py-0.5 text-xs font-semibold text-foreground">
                      {stage.paso}
                    </span>
                  ) : null}
                </div>
              )}
              <div className="flex-1" style={{ minWidth: ancho(stage) }}>
                <div className="flex items-center" style={{ height: alto }}>
                  <div
                    className={`flex w-full flex-col justify-center rounded-md px-4 ${tinta(i, n)}`}
                    style={{ height: altura(i), backgroundColor: pintura(i, n) }}
                  >
                    <p className="text-sm font-medium">{stage.label}</p>
                    <p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
                      {formatNumber(stage.value)}
                    </p>
                  </div>
                </div>
                {conDetalle ? <p className="mt-2 text-sm text-muted-foreground">{stage.detalle}</p> : null}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
      <ol className="connected-funnel-vertical" aria-label="Etapas del embudo de conversión">
        {stages.map((stage, i) => (
          <li key={stage.label} className="flex flex-col items-center">
            {i > 0 && (
              <p className="py-1.5 text-xs font-medium text-muted-foreground tabular-nums">
                {caida(i) ? (
                  <>
                    <span aria-hidden="true">↓ </span>
                    {caida(i)} caída
                    {stage.paso ? <span className="font-normal"> · {stage.paso}</span> : null}
                  </>
                ) : (
                  stage.paso
                )}
              </p>
            )}
            <div
              className={`flex flex-wrap items-center justify-between gap-x-2 rounded-lg px-4 py-3 ${tinta(i, n)}`}
              style={{ width: `${100 - i * 5}%`, backgroundColor: pintura(i, n) }}
            >
              <span className="text-sm font-semibold">{stage.label}</span>
              <span className="text-xl font-semibold tabular-nums">{formatNumber(stage.value)}</span>
              {stage.detalle ? <span className="w-full text-xs">{stage.detalle}</span> : null}
            </div>
          </li>
        ))}
      </ol>
      {nota === null ? null : (
        <p className="mt-2 text-xs text-muted-foreground">
          {nota ??
            `${activityOnly ? 'Actividad del periodo; la caída compara el volumen de cada paso, no personas que pasan de uno a otro.' : 'Caída respecto a la etapa anterior.'} Silueta esquemática, no a escala.`}
        </p>
      )}
    </div>
  )
}
