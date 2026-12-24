'use client'

import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { COLOR, EjeX, EjeY, Globo, Rejilla } from '@/components/os/grafica'
import { formatNumber } from '@/lib/utils'
import { diaCorto } from './tipos'

// Apuntados por día: la altura es el total y la parte fuerte, quien confirmó. Mismo color en dos intensidades porque
// son las mismas personas. Leyenda con texto y total, y debajo la serie como tabla para lectores de pantalla.
const COLOR_CONFIRMADOS = COLOR.marca
const COLOR_RESTO = 'hsl(var(--brand-500) / 0.32)'

export function GraficaApuntados({ dias }: { dias: { fecha: string; leads: number; confirmados: number }[] }) {
  const totalLeads = dias.reduce((a, d) => a + d.leads, 0)
  const totalConfirmados = dias.reduce((a, d) => a + d.confirmados, 0)

  const datos = dias.map((d) => ({ ...d, resto: Math.max(0, d.leads - d.confirmados) }))

  return (
    <>
      <div className="mt-4 h-56" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos} margin={{ top: 4, right: 4, bottom: 0, left: -20 }} barCategoryGap="18%">
            <Rejilla />
            <EjeX dataKey="fecha" tickFormatter={diaCorto} />
            <EjeY allowDecimals={false} />
            <Globo barras etiqueta={diaCorto} />
            <Bar dataKey="confirmados" name="Confirmaron" stackId="dia" fill={COLOR_CONFIRMADOS} maxBarSize={40} />
            <Bar
              dataKey="resto"
              name="Sin confirmar"
              stackId="dia"
              fill={COLOR_RESTO}
              radius={[5, 5, 0, 0]}
              maxBarSize={40}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_CONFIRMADOS }} aria-hidden />
          Confirmaron: {formatNumber(totalConfirmados)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_RESTO }} aria-hidden />
          Sin confirmar: {formatNumber(Math.max(0, totalLeads - totalConfirmados))}
        </span>
      </p>
      <table className="sr-only">
        <caption>Apuntados y confirmados por día</caption>
        <thead>
          <tr>
            <th>Día</th>
            <th>Apuntados</th>
            <th>Confirmaron</th>
          </tr>
        </thead>
        <tbody>
          {dias.map((d) => (
            <tr key={d.fecha}>
              <td>{diaCorto(d.fecha)}</td>
              <td>{d.leads}</td>
              <td>{d.confirmados}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
