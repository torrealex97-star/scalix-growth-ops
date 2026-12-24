'use client'

import { Area, AreaChart, ResponsiveContainer } from 'recharts'
import { COLOR as SERIE, Degradado, EjeX, EjeY, Globo, Rejilla, puntoActivo } from '@/components/os/grafica'
import { Skeleton } from '@/components/ui/skeleton'
import { acumular } from '@/lib/metrics/acumulado'
import { cn, formatNumber, formatPercent } from '@/lib/utils'

// EL DINERO DEL PERIODO en un solo sitio: facturado, cobrado, invertido y ventas, con la evolución acumulada debajo.
// No calcula dinero: recibe las cifras ya consolidadas del dashboard (MONEY.md) y las pinta.

type Variacion = { delta?: number; deltaType?: 'up' | 'down' | 'neutral' }
export type DatosDinero = {
  facturado: number
  facturadoAntes: number
  facturadoVar: Variacion
  cobrado: number
  cobradoVar: Variacion
  ventas: number
  ventasVar: Variacion
  /** Ticket medio o primer pago medio, según lo que el periodo permita calcular. */
  medio: { nombre: string; valor: number | null }
  serieFacturado: { date: string; amount: number }[]
  serieCobrado: { date: string; cash: number }[]
  porMes: boolean
  /** Con una persona elegida en los filtros, estas cifras son solo suyas. */
  persona: string | null
  cargando: boolean
}

const COLOR = { facturado: SERIE.marca, cobrado: SERIE.cobrado, invertido: SERIE.coste }

function Variante({ delta, deltaType }: Variacion) {
  if (delta === undefined) return null
  return (
    <span
      className={cn(
        'whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
        deltaType === 'up' && 'bg-emerald-400/15 text-emerald-400',
        deltaType === 'down' && 'bg-red-400/15 text-red-400',
        deltaType === 'neutral' && 'bg-muted text-muted-foreground'
      )}
    >
      {deltaType === 'up' ? '↑ ' : deltaType === 'down' ? '↓ ' : ''}
      {formatPercent(Math.abs(delta), 0)}
    </span>
  )
}

function Cifra({
  color,
  nombre,
  valor,
  nota,
  variacion = {},
  cargando,
}: {
  color: string
  nombre: string
  valor: string
  nota: string
  variacion?: Variacion
  cargando: boolean
}) {
  return (
    <div className="min-w-0 sm:border-l sm:border-border sm:pl-4 sm:first:border-l-0 sm:first:pl-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        {nombre}
      </p>
      {cargando ? (
        <Skeleton className="mt-2 h-8 w-24" />
      ) : (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {valor}
            </span>
            <Variante {...variacion} />
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>
        </>
      )}
    </div>
  )
}

const euros = (n: number) => formatNumber(n, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const corto = (v: number) => (v === 0 ? '' : Math.abs(v) >= 1000 ? `${formatNumber(v / 1000)}k` : formatNumber(v))

export function PanelDinero({
  datos: d,
  invertido,
  cargandoInvertido,
  className,
}: {
  datos: DatosDinero
  invertido: number | null
  cargandoInvertido: boolean
  className?: string
}) {
  const puntos = acumular(d.serieFacturado, d.serieCobrado)
  const pct = (parte: number) => formatPercent((parte / d.facturado) * 100, 0)
  return (
    <div className={cn('dashboard-card flex flex-col p-5', className)}>
      {d.persona ? (
        <p className="mb-3 text-xs text-muted-foreground">Facturado, cobrado y ventas de {d.persona}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-[1.25fr_1.25fr_1fr_0.9fr]">
        <Cifra
          color={COLOR.facturado}
          nombre="Facturado"
          valor={euros(d.facturado)}
          nota={d.facturadoVar.delta === undefined ? 'Contratado en el periodo' : `Antes: ${euros(d.facturadoAntes)}`}
          variacion={d.facturadoVar}
          cargando={d.cargando}
        />
        <Cifra
          color={COLOR.cobrado}
          nombre="Cobrado"
          valor={euros(d.cobrado)}
          nota="Devoluciones restadas"
          variacion={d.cobradoVar}
          cargando={d.cargando}
        />
        <Cifra
          color={COLOR.invertido}
          nombre="Invertido en Meta"
          valor={invertido === null ? 'Sin dato' : euros(invertido)}
          nota={
            invertido === null || d.persona || d.facturado <= 0
              ? 'Cuentas seleccionadas'
              : `${pct(invertido)} de lo facturado`
          }
          cargando={cargandoInvertido}
        />
        <Cifra
          color="hsl(var(--serie-6))"
          nombre="Ventas"
          valor={formatNumber(d.ventas)}
          nota={d.medio.valor === null ? 'Sin reservas abiertas' : `${d.medio.nombre}: ${euros(d.medio.valor)}`}
          variacion={d.ventasVar}
          cargando={d.cargando}
        />
      </div>
      <div className="mt-5 min-h-56 flex-1" role="img" aria-label="Evolución acumulada de lo facturado y lo cobrado">
        {d.cargando ? (
          <Skeleton className="h-full min-h-56 w-full" />
        ) : puntos.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Sin ventas ni cobros en este periodo.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%" minHeight={224}>
            <AreaChart data={puntos} margin={{ top: 8, right: 6, bottom: 0, left: -18 }}>
              <defs>
                {(['facturado', 'cobrado'] as const).map((k) => (
                  <Degradado key={k} id={`dinero-${k}`} color={COLOR[k]} />
                ))}
              </defs>
              <Rejilla />
              <EjeX dataKey="fecha" />
              <EjeY tickFormatter={corto} />
              <Globo formato={euros} etiqueta={(f) => `Acumulado hasta ${f}`} />
              {(['facturado', 'cobrado'] as const).map((k) => (
                <Area
                  key={k}
                  type="monotone"
                  dataKey={k}
                  name={k === 'facturado' ? 'Facturado' : 'Cobrado'}
                  stroke={COLOR[k]}
                  strokeWidth={2.5}
                  activeDot={puntoActivo(COLOR[k])}
                  fill={`url(#dinero-${k})`}
                  dot={puntos.length === 1}
                  animationDuration={400}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Total acumulado {d.porMes ? 'mes a mes' : 'día a día'}. Lo cobrado incluye cuotas de ventas anteriores.
      </p>
    </div>
  )
}
