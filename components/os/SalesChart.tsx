'use client'

import { Area, AreaChart, ResponsiveContainer } from 'recharts'
import { COLOR, Degradado, EjeX, EjeY, Globo, Leyenda, Rejilla, puntoActivo } from './grafica'
import { formatCurrency, formatNumber } from '@/lib/utils'

interface SalesChartProps {
  data: Array<{ date: string; amount: number }>
  title?: string
  /** Clases extra para la card raíz (p. ej. `h-full` para estirar en una fila de grid). */
  className?: string
  /**
   * Serie opcional de CASH COBRADO por periodo, alineada con `data` (misma fecha/label).
   * Cuando existe, el chart superpone las dos tendencias — FACTURACIÓN (ventas contratadas)
   * vs CASH (dinero realmente cobrado) — para que la distancia entre ambas se vea de un
   * vistazo (data-viz-pro: mismo eje Y, misma unidad €, nunca dual-axis).
   */
  cashData?: Array<{ date: string; cash: number }>
}

type PuntoDual = { date: string; amount: number; cash: number | null }

// Área en vez de barras: comunica mejor evolución/volumen (punto 18) y usa el token de marca del
// tenant (--brand-500, rosa en WDC / azul en Evergreen) en vez de un blanco fijo — antes el chart
// no cambiaba de acento aunque el resto de la UI sí lo hiciera por tenant.
export function SalesChart({ data, title = 'Cash Collected por día', className, cashData }: SalesChartProps) {
  const dual = cashData && cashData.length > 0
  // Fusiona las dos series por periodo para superponerlas en el mismo eje.
  const dataDual: PuntoDual[] = dual
    ? data.map((d) => ({
        date: d.date,
        amount: d.amount,
        cash: cashData!.find((c) => c.date === d.date)?.cash ?? null,
      }))
    : data.map((d) => ({ date: d.date, amount: d.amount, cash: null }))

  return (
    <div className={`dashboard-card p-5 flex flex-col ${className ?? ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
        {dual && (
          <Leyenda
            items={[
              { nombre: 'Facturación', color: COLOR.marca },
              { nombre: 'Cash Collected', color: COLOR.cobrado },
            ]}
          />
        )}
      </div>
      <div className="flex-1 min-h-64">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={dataDual} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
            <defs>
              <Degradado id="salesChartFill" color={COLOR.marca} />
              <Degradado id="salesChartFillCash" color={COLOR.cobrado} />
            </defs>
            <Rejilla />
            <EjeX dataKey="date" />
            <EjeY tickFormatter={(v) => (v === 0 ? '' : `${formatNumber(v / 1000, { maximumFractionDigits: 1 })}k`)} />
            <Globo formato={formatCurrency} />
            <Area
              type="monotone"
              dataKey="amount"
              name="Facturación"
              stroke={COLOR.marca}
              strokeWidth={2}
              activeDot={puntoActivo(COLOR.marca)}
              fill="url(#salesChartFill)"
              isAnimationActive
              animationDuration={400}
            />
            {dual && (
              <Area
                type="monotone"
                dataKey="cash"
                name="Cash Collected"
                stroke={COLOR.cobrado}
                strokeWidth={2}
                activeDot={puntoActivo(COLOR.cobrado)}
                fill="url(#salesChartFillCash)"
                connectNulls
                isAnimationActive
                animationDuration={400}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
