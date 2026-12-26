'use client'

// Importe del periodo en barras y reparto por origen. Las usan Ventas (vendido, sin reservas abiertas: docs/MONEY.md
// D8) y Cobros (cobrado, por método de pago).

import { useId } from 'react'
import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { sinDecimales } from '@/components/cobros/tabla'
import { COLOR, Degradado, EjeX, EjeY, Globo, Rejilla, enEje } from '@/components/os/grafica'
import type { PuntoVentas } from '@/lib/sales/serie-ventas'
import { formatCurrency, formatDate } from '@/lib/utils'

type Unidad = readonly [uno: string, varios: string]
const VENTA: Unidad = ['venta', 'ventas']
const contar = (n: number, u: Unidad) => `${n} ${n === 1 ? u[0] : u[1]}`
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
  titulo = 'Vendido',
  unidad = VENTA,
  nota = 'sin reservas',
}: {
  periodo: string
  vendido: number
  /** `null` si no se pudieron leer los cobros. */
  cobrado?: number | null
  ventas: number
  serie: { porMes: boolean; puntos: PuntoVentas[] }
  titulo?: string
  unidad?: Unidad
  nota?: string
}) {
  const id = useId().replace(/:/g, '')
  return (
    <section className="dashboard-card min-w-0 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {titulo} · {periodo}
        </h2>
        <span className="text-xs text-muted-foreground">
          {contar(ventas, unidad)} · {nota}
        </span>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <span className="text-3xl font-bold tracking-tight tabular-nums">{sinDecimales(vendido)}</span>
        {cobrado != null && <span className="text-sm text-emerald-400">{sinDecimales(cobrado)} ya cobrados</span>}
      </p>
      {ventas === 0 ? (
        <p className="py-14 text-center text-sm text-muted-foreground">Sin {unidad[1]} en este periodo.</p>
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
                formatoConPunto={(v, { punto }) =>
                  `${formatCurrency(v)} · ${contar((punto as PuntoVentas).ventas, unidad)}`
                }
                etiqueta={(e) => (serie.porMes ? mesLargo(e) : formatDate(e))}
                colores={{ [titulo]: COLOR.marca }}
              />
              <Bar
                dataKey="importe"
                name={titulo}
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

export function DeDondeVienen({
  canales,
  titulo = 'De dónde vienen',
  nota = 'origen registrado',
  ayuda = 'Origen guardado en el contacto. No demuestra que el anuncio causara la venta.',
  unidad = VENTA,
}: {
  canales: { channel: string; count: number; revenue: number }[]
  titulo?: string
  nota?: string
  ayuda?: string
  unidad?: Unidad
}) {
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
        <h2 className="text-sm font-semibold">{titulo}</h2>
        <span className="text-xs text-muted-foreground" title={ayuda}>
          {nota}
        </span>
      </div>
      <ul className="mt-4 space-y-3.5">
        {filas.map((f) => (
          <li key={f.channel}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate" title={f.channel}>
                {f.channel} <span className="text-muted-foreground">· {contar(f.count, unidad)}</span>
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
