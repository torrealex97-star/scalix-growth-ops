'use client'

// Piezas visuales comunes de las secciones de vídeo (Vídeos cortos y Long form). Copian a propósito
// el patrón de Instagram — pestañas arriba, cabecera con icono + título + subtítulo + acciones, fila de
// KPIs y contenido — para que las tres secciones se usen igual.

import type { LucideIcon } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useTenant } from '@/lib/tenant-context'
import { RouteTabs, type RouteTab } from '@/components/os/RouteTabs'
import { cn } from '@/lib/utils'

export function LayoutSeccion({ tabs, children }: { tabs: RouteTab[]; children: React.ReactNode }) {
  const tenant = useTenant()
  const pathname = usePathname()
  const rel = pathname.replace(new RegExp(`^/${tenant}`), '') || '/'
  return (
    <div className="p-6 space-y-6">
      <div className="max-w-full overflow-x-auto pb-1">
        <RouteTabs tabs={tabs.map((t) => ({ ...t, href: `/${tenant}${t.href}` }))} relPathname={rel} />
      </div>
      {children}
    </div>
  )
}

export function CabeceraPagina({
  icon: Icon,
  color = 'text-primary',
  titulo,
  subtitulo,
  acciones,
}: {
  icon: LucideIcon
  color?: string
  titulo: string
  subtitulo: string
  acciones?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
          <Icon className={cn('h-6 w-6', color)} /> {titulo}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{subtitulo}</p>
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </div>
  )
}

export function Kpi({
  icon: Icon,
  etiqueta,
  valor,
  pista,
  color = 'text-muted-foreground',
}: {
  icon: LucideIcon
  etiqueta: string
  valor: string
  pista?: string
  color?: string
}) {
  return (
    <div className="dashboard-card bg-card/50 p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className={cn('h-4 w-4', color)} />
        {etiqueta}
      </div>
      <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{valor}</p>
      {pista && <p className="mt-0.5 text-3xs text-muted-foreground">{pista}</p>}
    </div>
  )
}

/** Pasos numerados de «cómo se usa esta pantalla»: la primera visita no debería necesitar manual. */
export function ComoFunciona({ pasos }: { pasos: string[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {pasos.map((p, i) => (
        <li key={p} className="flex items-start gap-2 rounded-lg border border-border bg-card/40 p-3 text-xs">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-3xs font-bold text-primary">
            {i + 1}
          </span>
          <span className="text-muted-foreground">{p}</span>
        </li>
      ))}
    </ol>
  )
}

/** Umbrales del hookscore original: ≥72 fuerte, ≥55 trabajable. Las notas de packaging usan 80/60. */
export const UMBRALES_HOOK: [number, number] = [72, 55]

/** Color de una nota 0-100, igual en todas las pantallas: verde ≥alto, ámbar ≥medio, rojo debajo. */
export function colorNota(n: number | null | undefined, [alto, medio]: [number, number] = [80, 60]): string {
  if (n == null) return 'bg-muted text-muted-foreground'
  return n >= alto
    ? 'bg-emerald-500/15 text-emerald-400'
    : n >= medio
      ? 'bg-amber-500/15 text-amber-400'
      : 'bg-red-500/15 text-red-400'
}

export function ChipNota({
  etiqueta,
  nota,
  titulo,
  umbrales,
}: {
  etiqueta: string
  nota: number | null
  titulo?: string
  umbrales?: [number, number]
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-3xs font-medium',
        colorNota(nota, umbrales)
      )}
      title={titulo}
    >
      {etiqueta} {nota == null ? '—' : nota}
    </span>
  )
}

const COLOR_PLATAFORMA = {
  brand: { activa: 'border-brand-500 bg-brand-500/10', icono: 'text-brand-400' },
  pink: { activa: 'border-pink-500 bg-pink-500/10', icono: 'text-pink-400' },
  red: { activa: 'border-red-500 bg-red-500/10', icono: 'text-red-400' },
} as const

/** Tarjeta grande y clicable de plataforma: la misma que usa Instagram › Rendimiento para filtrar. */
export function TarjetaPlataforma({
  activa,
  onClick,
  icon: Icon,
  color,
  etiqueta,
  valor,
  pista,
}: {
  activa: boolean
  onClick: () => void
  icon: LucideIcon
  color: keyof typeof COLOR_PLATAFORMA
  etiqueta: string
  valor: string
  pista: string
}) {
  const c = COLOR_PLATAFORMA[color]
  return (
    <button
      onClick={onClick}
      aria-pressed={activa}
      className={cn(
        'rounded-xl border-2 p-4 text-left transition-colors',
        activa ? c.activa : 'border-border bg-card/50 hover:border-border/80'
      )}
    >
      <div className={cn('flex items-center gap-2 text-sm font-semibold', activa ? c.icono : 'text-muted-foreground')}>
        <Icon className="h-4 w-4" /> {etiqueta}
      </div>
      <p className="mt-2 text-2xl font-bold text-foreground tabular-nums">{valor}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{pista}</p>
    </button>
  )
}
