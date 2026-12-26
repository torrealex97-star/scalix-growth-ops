'use client'

// LAS PIEZAS DE TODAS LAS GRÁFICAS: un solo sitio para ejes, rejilla, globo, degradados y leyenda.
//
// · El color sigue al CONCEPTO, no al orden: lo facturado y el volumen llevan el acento de la subcuenta, lo cobrado
//   verde y el coste ámbar, en cualquier pantalla.
// · Nunca dos escalas en un mismo gráfico: la forma la decidiría la escala elegida. Van en dos paneles con el mismo
//   eje de tiempo y el cursor sincronizado (`DosPaneles`).
// · El texto va siempre con color de texto; el punto de al lado lleva el color de la serie.

import { useId, type ComponentProps, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cn, formatNumber } from '@/lib/utils'

export const COLOR = {
  marca: 'hsl(var(--brand-500))',
  cobrado: 'hsl(var(--serie-3))',
  coste: 'hsl(var(--serie-4))',
  segunda: 'hsl(var(--serie-3))',
  tercera: 'hsl(var(--serie-6))',
} as const

const TICK = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' }

/** En un eje sobran los céntimos: «1.200,00 €» → «1.200 €». */
export const enEje = (texto: string) => texto.replace(/,00(?=\D|$)/, '')

export function Rejilla({ horizontal = false }: { horizontal?: boolean }) {
  return (
    <CartesianGrid
      vertical={horizontal}
      horizontal={!horizontal}
      stroke="hsl(var(--border))"
      strokeOpacity={0.7}
      strokeDasharray="2 5"
    />
  )
}

export function EjeX(props: ComponentProps<typeof XAxis>) {
  return (
    <XAxis
      tick={TICK}
      axisLine={false}
      tickLine={false}
      tickMargin={8}
      minTickGap={24}
      interval="equidistantPreserveStart"
      {...props}
    />
  )
}

export function EjeY(props: ComponentProps<typeof YAxis>) {
  return <YAxis tick={TICK} axisLine={false} tickLine={false} width={48} {...props} />
}

/** Relleno vertical: áreas que se desvanecen y barras con un matiz de luz arriba. */
export function Degradado({ id, color, barra = false }: { id: string; color: string; barra?: boolean }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={barra ? 1 : 0.34} />
      <stop offset="100%" stopColor={color} stopOpacity={barra ? 0.72 : 0} />
    </linearGradient>
  )
}

/** El punto bajo el cursor: relleno con el color de la serie y anillo del color de la tarjeta. */
export const puntoActivo = (color: string) => ({ r: 5, fill: color, stroke: 'hsl(var(--card))', strokeWidth: 2.5 })

type Entrada = {
  name?: unknown
  value?: unknown
  color?: string
  stroke?: string
  dataKey?: unknown
  payload?: unknown
}

export function Globo({
  formato = (v) => formatNumber(v),
  formatoConPunto,
  etiqueta,
  colores,
  barras = false,
}: {
  /**
   * Recibe SOLO el valor. Con un segundo argumento, `formatCurrency` tomaba el nombre de la serie por la moneda
   * («Cobrado») y tumbaba la pantalla al pasar el ratón; los tipos no lo ven si la función llega por una variable.
   */
  formato?: (valor: number) => string
  /** Cuando el texto depende de la serie o de otros datos del punto. Manda sobre `formato`. */
  formatoConPunto?: (valor: number, contexto: { nombre: string; punto: unknown }) => string
  etiqueta?: (etiqueta: string, punto: unknown) => string
  /** Color de cada serie por su nombre, cuando el relleno es un degradado. */
  colores?: Record<string, string>
  barras?: boolean
}) {
  return (
    <Tooltip
      isAnimationActive={false}
      cursor={
        barras
          ? { fill: 'hsl(var(--muted) / 0.5)', stroke: 'none' }
          : { stroke: 'hsl(var(--muted-foreground))', strokeOpacity: 0.6, strokeWidth: 1 }
      }
      content={({ active, payload, label }) => {
        const filas = ((payload ?? []) as unknown as Entrada[]).filter((p) => p.value != null)
        if (!active || !filas.length) return null
        const punto = filas[0].payload
        const titulo = etiqueta ? etiqueta(String(label ?? ''), punto) : String(label ?? '')
        return (
          <div className="vidrio max-w-64 rounded-xl border border-border px-3 py-2 text-xs shadow-xl">
            {titulo && <p className="mb-1.5 text-muted-foreground">{titulo}</p>}
            <ul className="space-y-1">
              {filas.map((p) => {
                const nombre = String(p.name ?? '')
                const color = colores?.[nombre] ?? p.stroke ?? p.color
                return (
                  <li key={String(p.dataKey)} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                    <span className="text-muted-foreground">{nombre}</span>
                    <span className="ml-auto pl-3 font-semibold tabular-nums text-foreground">
                      {formatoConPunto
                        ? formatoConPunto(Number(p.value), { nombre, punto: p.payload })
                        : formato(Number(p.value))}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      }}
    />
  )
}

export function Leyenda({ items, className }: { items: { nombre: string; color: string }[]; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)}>
      {items.map((i) => (
        <li
          key={i.nombre}
          className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground"
        >
          <span className="h-2 w-2 rounded-full" style={{ background: i.color }} aria-hidden />
          {i.nombre}
        </li>
      ))}
    </ul>
  )
}

type Panel = { clave: string; nombre: string; formato: (v: number) => string }

/** Un volumen y su coste: barras arriba, línea abajo, el mismo eje de tiempo y el cursor a la vez en los dos. */
export function DosPaneles<T extends object>({
  datos,
  eje,
  volumen,
  coste,
  categorias = false,
  etiqueta,
}: {
  datos: T[]
  eje: string
  volumen: Panel
  coste: Panel
  /** Elementos sueltos (campañas) en vez de días: el coste va en puntos, sin una línea que finja evolución. */
  categorias?: boolean
  etiqueta?: (etiqueta: string, punto: unknown) => string
}) {
  const id = useId().replace(/:/g, '')
  const pocos = datos.length < 20
  const panel = (p: Panel, grafico: ReactNode, alto: string) => (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: p === volumen ? COLOR.marca : COLOR.coste }}
          aria-hidden
        />
        {p.nombre}
      </p>
      <div className={alto}>
        <ResponsiveContainer width="100%" height="100%">
          {grafico}
        </ResponsiveContainer>
      </div>
    </div>
  )
  return (
    <div className="space-y-3">
      {panel(
        volumen,
        <BarChart data={datos} syncId={id} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <Degradado id={`v${id}`} color={COLOR.marca} barra />
          </defs>
          <Rejilla />
          <EjeX dataKey={eje} hide />
          <EjeY width={56} allowDecimals={false} tickCount={4} />
          <Globo barras colores={{ [volumen.nombre]: COLOR.marca }} formato={volumen.formato} etiqueta={etiqueta} />
          <Bar
            dataKey={volumen.clave}
            name={volumen.nombre}
            fill={`url(#v${id})`}
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
            isAnimationActive={false}
          />
        </BarChart>,
        'h-32'
      )}
      {panel(
        coste,
        <LineChart data={datos} syncId={id} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <Rejilla />
          <EjeX dataKey={eje} scale={categorias ? 'band' : 'auto'} />
          <EjeY tickCount={3} width={56} tickFormatter={(v) => enEje(coste.formato(Number(v)))} />
          <Globo formato={coste.formato} etiqueta={etiqueta} />
          <Line
            type="monotone"
            dataKey={coste.clave}
            name={coste.nombre}
            stroke={COLOR.coste}
            strokeWidth={categorias ? 0 : 2}
            strokeLinecap="round"
            dot={categorias || pocos ? { r: categorias ? 5 : 3, fill: COLOR.coste, strokeWidth: 0 } : false}
            activeDot={puntoActivo(COLOR.coste)}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>,
        'h-28'
      )}
    </div>
  )
}
