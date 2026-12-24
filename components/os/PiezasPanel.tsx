import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { IconoMetrica } from '@/components/os/IconoMetrica'
import type { FamiliaMetrica } from '@/lib/metrics/icono'
import { cn, formatNumber, formatPercent } from '@/lib/utils'

// Piezas de los paneles con gráfico: cabecera, anillo, medidor y barras. SVG y CSS, sin librería: son pocos arcos.
// El color nunca va solo: cada porción lleva su nombre, su cifra y su porcentaje.

export type Porcion = { nombre: string; valor: number; color: string; icono?: LucideIcon; familia?: FamiliaMetrica }

export function PanelGrafico({
  icono,
  familia,
  titulo,
  nota,
  className,
  children,
}: {
  icono: LucideIcon
  familia?: FamiliaMetrica
  titulo: string
  nota?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('dashboard-card flex flex-col p-5', className)}>
      <div className="mb-4 flex items-center gap-2.5">
        <IconoMetrica icono={icono} familia={familia} />
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-foreground">{titulo}</h4>
          {nota ? <p className="text-xs text-muted-foreground">{nota}</p> : null}
        </div>
      </div>
      {children}
    </div>
  )
}

export function SinDatoPanel({ children }: { children: ReactNode }) {
  return <p className="my-auto py-6 text-center text-sm text-muted-foreground">{children}</p>
}

const R = 48
const C = 2 * Math.PI * R

export function Anillo({
  porciones,
  centro,
  bajoCentro,
  formato = (n) => formatNumber(n),
  etiqueta,
  grande = false,
}: {
  porciones: Porcion[]
  centro: string
  bajoCentro: string
  formato?: (n: number) => string
  etiqueta: string
  grande?: boolean
}) {
  const total = porciones.reduce((s, p) => s + p.valor, 0)
  let previo = 0
  return (
    <>
      <div className="my-auto flex justify-center pb-5 pt-1">
        <svg viewBox="0 0 120 120" className={grande ? 'h-44 w-44' : 'h-36 w-36'} role="img" aria-label={etiqueta}>
          <circle cx="60" cy="60" r={R} fill="none" stroke="hsl(var(--muted))" strokeWidth="14" />
          {porciones
            .filter((p) => p.valor > 0)
            .map((p) => {
              const parte = p.valor / total
              const inicio = previo
              previo += parte
              return (
                <circle
                  key={p.nombre}
                  cx="60"
                  cy="60"
                  r={R}
                  fill="none"
                  stroke={p.color}
                  strokeWidth="14"
                  strokeDasharray={`${Math.max(0, parte * C - (parte < 1 ? 2 : 0))} ${C}`}
                  strokeDashoffset={-inicio * C}
                  transform="rotate(-90 60 60)"
                />
              )
            })}
          <text
            x="60"
            y="61"
            textAnchor="middle"
            fontSize={centro.length > 9 ? 13 : 17}
            fontWeight="600"
            fill="hsl(var(--foreground))"
          >
            {centro}
          </text>
          <text x="60" y="76" textAnchor="middle" fontSize="9.5" fill="hsl(var(--muted-foreground))">
            {bajoCentro}
          </text>
        </svg>
      </div>
      <ul className="space-y-2 text-sm">
        {porciones.map((p) => (
          <li key={p.nombre} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-foreground">{p.nombre}</span>
            <span className="font-semibold tabular-nums text-foreground">{formato(p.valor)}</span>
            <span className="w-11 text-right tabular-nums text-muted-foreground">
              {formatPercent(total > 0 ? (p.valor / total) * 100 : 0, 0)}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Media esfera de 0 a 100 %, con una marca en el objetivo si lo hay. El color solo cambia si hay objetivo. */
export function Medidor({ valor, objetivo, etiqueta }: { valor: number; objetivo?: number; etiqueta: string }) {
  const largo = Math.PI * 50
  const v = Math.max(0, Math.min(100, valor))
  const color =
    objetivo == null ? 'hsl(var(--brand-500))' : valor >= objetivo ? 'hsl(var(--serie-3))' : 'hsl(var(--serie-4))'
  const angulo = Math.PI * (1 - (objetivo ?? 0) / 100)
  const punto = (r: number) => ({ x: 60 + r * Math.cos(angulo), y: 62 - r * Math.sin(angulo) })
  const [a, b] = [punto(42), punto(58)]
  return (
    <svg
      viewBox="0 0 120 70"
      className="mx-auto w-full max-w-48"
      role="img"
      aria-label={`${etiqueta}: ${formatPercent(valor, 0)}${objetivo == null ? '' : `, objetivo ${objetivo} %`}`}
    >
      <path
        d="M10 62A50 50 0 0 1 110 62"
        fill="none"
        stroke="hsl(var(--muted))"
        strokeWidth="11"
        strokeLinecap="round"
      />
      {v > 0 ? (
        <path
          d="M10 62A50 50 0 0 1 110 62"
          fill="none"
          stroke={color}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${(largo * v) / 100} ${largo * 2}`}
        />
      ) : null}
      {objetivo != null ? (
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="hsl(var(--foreground))" strokeWidth="2.2" />
      ) : null}
      <text x="60" y="56" textAnchor="middle" fontSize="22" fontWeight="600" fill="hsl(var(--foreground))">
        {formatPercent(valor, 0)}
      </text>
    </svg>
  )
}

export function Barras({ filas, total }: { filas: Porcion[]; total: number }) {
  const mayor = Math.max(1, ...filas.map((f) => f.valor))
  return (
    <ul className="space-y-4">
      {filas.map((f) => (
        <li key={f.nombre} className="flex items-center gap-3">
          {f.icono ? <IconoMetrica icono={f.icono} familia={f.familia} /> : null}
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2 text-sm">
              <span className="truncate text-foreground">{f.nombre}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <b className="font-semibold text-foreground">{formatNumber(f.valor)}</b>{' '}
                {formatPercent(total > 0 ? (f.valor / total) * 100 : 0, 0)}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{ width: `${(f.valor / mayor) * 100}%`, background: f.color }}
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
