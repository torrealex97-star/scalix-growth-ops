'use client'

// Las dos preguntas de Cobros: de lo vendido, qué ha entrado; y qué entra cada mes.

import { useId } from 'react'
import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { TONO, sinDecimales } from '@/components/cobros/tabla'
import { Degradado, EjeX, EjeY, Globo, Leyenda, Rejilla, enEje } from '@/components/os/grafica'
import { Skeleton } from '@/components/ui/skeleton'
import { entradasPorMes, resumenCartera, type VentaCartera } from '@/lib/payments/cartera'
import { formatCurrency, formatPercent } from '@/lib/utils'

export function QueHaEntrado({ ventas }: { ventas: VentaCartera[] }) {
  const r = resumenCartera(ventas)
  const partes = [
    { nombre: 'Cobrado', valor: r.cobrado, color: TONO.verde },
    { nombre: 'Vencido', valor: r.vencido, color: TONO.rojo },
    { nombre: 'Por vencer', valor: r.porVencer, color: TONO.violeta },
    { nombre: 'Sin cuota puesta', valor: r.sinCuota, color: TONO.ambar },
  ]
  // Con un sobrecobro las partes pasan de lo vendido: el reparto se mide sobre lo que de verdad suman.
  const total = Math.max(
    partes.reduce((t, p) => t + p.valor, 0),
    r.vendido
  )
  return (
    <section className="dashboard-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">De lo vendido, qué ha entrado</h2>
        <span className="text-xs text-muted-foreground">
          {r.ventas} {r.ventas === 1 ? 'venta' : 'ventas'} · sin reservas
        </span>
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-4xl font-bold tracking-tight tabular-nums">{sinDecimales(r.cobrado)}</span>
        <span className="text-sm text-muted-foreground">cobrados de {sinDecimales(r.vendido)}</span>
      </p>
      <div className="my-4 flex h-4 gap-[3px]" aria-hidden>
        {total > 0 ? (
          partes
            .filter((p) => p.valor > 0)
            .map((p) => (
              <span
                key={p.nombre}
                className="min-w-1 rounded-[5px]"
                style={{
                  flexGrow: p.valor,
                  flexBasis: 0,
                  background: `linear-gradient(180deg, ${p.color}, color-mix(in srgb, ${p.color} 70%, transparent))`,
                }}
              />
            ))
        ) : (
          <span className="flex-1 rounded-[5px] bg-foreground/10" />
        )}
      </div>
      <dl className="space-y-2 text-sm">
        {partes.map((p) => (
          <div key={p.nombre} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-[3px]" style={{ background: p.color }} aria-hidden />
            <dt>{p.nombre}</dt>
            <dd className="ml-auto font-semibold tabular-nums">{sinDecimales(p.valor)}</dd>
            <dd className="w-11 text-right tabular-nums text-muted-foreground">
              {total > 0 ? formatPercent((p.valor / total) * 100, 0) : '—'}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function GraficasCargando() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr]">
      <Skeleton className="h-72 rounded-xl" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  )
}

const SERIES = [
  { clave: 'cobrado', nombre: 'Cobrado', color: TONO.verde },
  { clave: 'vencido', nombre: 'Vencido', color: TONO.rojo },
  { clave: 'previsto', nombre: 'Previsto', color: TONO.violeta },
] as const

export function QueEntraCadaMes({ ventas, hoy }: { ventas: VentaCartera[]; hoy: string }) {
  const id = useId().replace(/:/g, '')
  const datos = entradasPorMes(ventas, hoy)
  const vacio = datos.every((d) => !d.cobrado && !d.vencido && !d.previsto)
  return (
    <section className="dashboard-card flex min-w-0 flex-col p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Qué entra cada mes</h2>
        <Leyenda items={SERIES.map((s) => ({ nombre: s.nombre, color: s.color }))} />
      </div>
      {vacio ? (
        <p className="m-auto py-12 text-sm text-muted-foreground">Ni cobros ni cuotas en estos seis meses.</p>
      ) : (
        <div className="relative mt-4 min-h-56 flex-1">
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={datos} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
                <defs>
                  {SERIES.map((s) => (
                    <Degradado key={s.clave} id={`${s.clave}${id}`} color={s.color} barra />
                  ))}
                </defs>
                <Rejilla />
                <EjeX dataKey="mes" interval={0} />
                <EjeY width={62} tickCount={4} tickFormatter={(v) => enEje(formatCurrency(Number(v)))} />
                <Globo
                  barras
                  formato={(v) => formatCurrency(v)}
                  colores={Object.fromEntries(SERIES.map((s) => [s.nombre, s.color]))}
                />
                {SERIES.map((s, i) => (
                  <Bar
                    key={s.clave}
                    dataKey={s.clave}
                    name={s.nombre}
                    stackId="mes"
                    fill={`url(#${s.clave}${id})`}
                    stroke="hsl(var(--card))"
                    strokeWidth={1}
                    radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                    maxBarSize={56}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  )
}
