'use client'

// Cuánto se ha vendido y de dónde viene. Sin reservas abiertas (docs/MONEY.md D8).

import { useId } from 'react'
import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { sinDecimales } from '@/components/cobros/tabla'
import { COLOR, Degradado, EjeX, EjeY, Globo, Rejilla, enEje } from '@/components/os/grafica'
import type { PuntoVentas } from '@/lib/sales/serie-ventas'
import { formatCurrency, formatDate } from '@/lib/utils'

const nVentas = (n: number) => `${n} ${n === 1 ? 'venta' : 'ventas'}`
const mesLargo = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const mesCorto = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('es-ES', { month: 'short', timeZone: 'UTC' })

export function VendidoEnPeriodo({
  periodo,
  vendido,
  cobrado,
  ventas,
  serie,
}: {
  periodo: string
  vendido: number
  /** `null` si no se pudieron leer los cobros. */
  cobrado: number | null
  ventas: number
  serie: { porMes: boolean; puntos: PuntoVentas[] }
}) {
  const id = useId().replace(/:/g, '')
  return (
    <section className="dashboard-card min-w-0 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Vendido · {periodo}</h2>
        <span className="text-xs text-muted-foreground">{nVentas(ventas)} · sin reservas</span>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <span className="text-3xl font-bold tracking-tight tabular-nums">{sinDecimales(vendido)}</span>
        {cobrado != null && <span className="text-sm text-emerald-400">{sinDecimales(cobrado)} ya cobrados</span>}
      </p>
      {ventas === 0 ? (
        <p className="py-14 text-center text-sm text-muted-foreground">Sin ventas en este periodo.</p>
      ) : (
        <div className="mt-3 h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={serie.puntos} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
              <defs>
                <Degradado id={id} color={COLOR.marca} barra />
              </defs>
              <Rejilla />
              <EjeX
                dataKey="clave"
                tickFormatter={(v) => (serie.porMes ? mesCorto(String(v)) : String(Number(String(v).slice(8))))}
              />
              <EjeY width={62} tickCount={4} tickFormatter={(v) => enEje(formatCurrency(Number(v)))} />
              <Globo
                barras
                formato={(v, _n, p) => `${formatCurrency(v)} · ${nVentas((p as PuntoVentas).ventas)}`}
                etiqueta={(e) => (serie.porMes ? mesLargo(e) : formatDate(e))}
                colores={{ Vendido: COLOR.marca }}
              />
              <Bar
                dataKey="importe"
                name="Vendido"
                fill={`url(#${id})`}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}

const MAX_ORIGENES = 5

export function DeDondeVienen({ canales }: { canales: { channel: string; count: number; revenue: number }[] }) {
  const resto = canales.slice(MAX_ORIGENES)
  const filas = resto.length
    ? [
        ...canales.slice(0, MAX_ORIGENES),
        {
          channel: `Otros ${resto.length}`,
          count: resto.reduce((t, c) => t + c.count, 0),
          revenue: resto.reduce((t, c) => t + c.revenue, 0),
        },
      ]
    : canales
  const mayor = Math.max(...filas.map((f) => f.revenue), 1)
  return (
    <section className="dashboard-card min-w-0 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">De dónde vienen</h2>
        <span
          className="text-xs text-muted-foreground"
          title="Origen guardado en el contacto. No demuestra que el anuncio causara la venta."
        >
          origen registrado
        </span>
      </div>
      <ul className="mt-4 space-y-3.5">
        {filas.map((f) => (
          <li key={f.channel}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate" title={f.channel}>
                {f.channel} <span className="text-muted-foreground">· {nVentas(f.count)}</span>
              </span>
              <span className="font-semibold tabular-nums">{sinDecimales(f.revenue)}</span>
            </div>
            <div className="h-2 rounded-full bg-foreground/[0.07]" aria-hidden>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(f.revenue / mayor) * 100}%`,
                  background: `linear-gradient(90deg, color-mix(in srgb, ${COLOR.marca} 55%, transparent), ${COLOR.marca})`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
