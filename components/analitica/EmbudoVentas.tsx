'use client'

import { CitasSinMarcar } from '@/components/metrics/CitasSinMarcar'
import { mayorFuga, type Fuga, type PasoEmbudo } from '@/lib/metrics/embudo-ventas'
import { pasoFlojoComercial } from '@/lib/funnels/paso-flojo'
import type { ResultadoAgendas } from '@/lib/metrics/resultado-agendas'
import { formatNumber, formatPercent } from '@/lib/utils'

const FUGA: Record<Fuga, (n: string, pct: string) => string> = {
  canceladas: (n, pct) => `La mayor fuga son las cancelaciones: ${n} agendas, el ${pct}.`,
  noPresentadas: (n, pct) => `La mayor fuga es quien no se presenta: ${n} agendas, el ${pct}.`,
  sinMarcar: (n, pct) => `Faltan por marcar ${n} agendas, el ${pct}: hasta entonces el embudo está incompleto.`,
}

/** Barras a escala: el largo es la cifra. A la derecha, qué pasó con cada agenda; las cinco partes suman el total. */
export function EmbudoVentas({ pasos, resultado: r }: { pasos: PasoEmbudo[]; resultado: ResultadoAgendas }) {
  const fuga = mayorFuga(r)
  // Misma regla que Funnels: señala el cierre cuando queda por debajo de su mínimo sano (25 %).
  const flojo = pasoFlojoComercial({
    asistencias: pasos.find((p) => p.clave === 'asistieron')?.valor ?? 0,
    ventas: pasos.find((p) => p.clave === 'ventas')?.valor ?? 0,
  }).flojo
  return (
    <section className="dashboard-card" aria-labelledby="embudo-comercial">
      <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="p-5 sm:p-6">
          <h2 id="embudo-comercial" className="text-lg font-semibold text-foreground">
            Embudo comercial
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {fuga ? FUGA[fuga.clave](formatNumber(fuga.n), formatPercent(fuga.pct, 0)) : 'De la agenda a la venta.'}
          </p>
          {flojo && (
            <div
              role="status"
              className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
            >
              <span className="font-semibold">
                Mira primero la llamada: compran {Math.round(flojo.tasa)} de cada 100 que asisten.
              </span>{' '}
              El mínimo sano es {formatPercent(flojo.minimo, 0)}. Son {formatNumber(flojo.perdidos)} asistencias sin
              compra.
            </div>
          )}
          <ol className="mt-5 space-y-4">
            {pasos.map((p, i) => (
              <li key={p.clave}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-foreground">{p.nombre}</span>
                  <span className="text-xl font-semibold tabular-nums text-foreground">{formatNumber(p.valor)}</span>
                </div>
                <div className="mt-1.5 h-3 overflow-hidden rounded bg-foreground/[0.06]" aria-hidden>
                  <div
                    className="h-full rounded bg-brand-500"
                    style={{ width: `${p.largo}%`, minWidth: p.valor > 0 ? 4 : 0 }}
                  />
                </div>
                {i > 0 && (p.pct !== null || p.motivo) && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {p.pct !== null ? (
                      <>
                        <span className="font-medium tabular-nums text-foreground">{formatPercent(p.pct, 1)}</span>{' '}
                        {p.base}
                      </>
                    ) : (
                      p.motivo
                    )}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="border-t border-border p-5 sm:p-6 lg:border-l lg:border-t-0">
          <QuePaso resultado={r} asistencia="Asistencia del equipo" />
        </div>
      </div>
    </section>
  )
}

/** Qué pasó con cada agenda: cinco partes que suman el total. */
export function QuePaso({ resultado: r, asistencia }: { resultado: ResultadoAgendas; asistencia?: string }) {
  const partes = [
    { nombre: 'Asistencias', n: r.asistidas, color: 'hsl(var(--brand-500))' },
    { nombre: 'No se presentaron', n: r.noPresentadas, color: 'hsl(var(--foreground) / 0.62)' },
    { nombre: 'Canceladas', n: r.canceladas, color: 'hsl(var(--foreground) / 0.32)' },
    { nombre: 'Sin marcar', n: r.sinMarcar, color: 'hsl(var(--aviso))' },
    { nombre: 'Por celebrar', n: r.porCelebrar, color: 'hsl(var(--foreground) / 0.12)' },
  ]
  const parte = (n: number) => (r.agendas > 0 ? (n / r.agendas) * 100 : 0)

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">Qué pasó con las {formatNumber(r.agendas)} agendas</h3>
        <CitasSinMarcar n={r.sinMarcar} />
      </div>
      <div className="mt-5 flex h-3 gap-0.5 overflow-hidden rounded" aria-hidden>
        {partes
          .filter((p) => p.n > 0)
          .map((p) => (
            <span key={p.nombre} style={{ flexGrow: p.n, flexBasis: 0, minWidth: 3, background: p.color }} />
          ))}
      </div>
      <ul className="mt-4">
        {partes.map((p) => (
          <li key={p.nombre} className="flex items-center gap-2.5 border-b border-border/60 py-2 text-sm last:border-0">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 text-foreground">{p.nombre}</span>
            <span className="tabular-nums text-foreground">{formatNumber(p.n)}</span>
            <span className="w-14 text-right tabular-nums text-muted-foreground">{formatPercent(parte(p.n), 0)}</span>
          </li>
        ))}
      </ul>
      {asistencia && r.pctAsistencia !== null && (
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {asistencia}: <span className="font-medium text-foreground">{formatPercent(r.pctAsistencia, 1)}</span>. Son{' '}
          {formatNumber(r.asistidas)} de las {formatNumber(r.resueltas)} agendas en las que la persona vino o faltó, sin
          canceladas ni sin marcar.
        </p>
      )}
    </>
  )
}
