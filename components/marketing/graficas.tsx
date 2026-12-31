'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { TONO, sinDecimales, type Tono } from '@/components/cobros/tabla'
import { formatNumber, formatPercent } from '@/lib/utils'
import { repartoCobrado, type FilaCampana } from '@/lib/marketing/retorno'

// Un solo color, el de la marca. Lo secundario va en gris; ámbar y rojo quedan para avisar.
const DEGRADADO = `linear-gradient(90deg, color-mix(in srgb, ${TONO.marca} 60%, hsl(var(--card))), ${TONO.marca})`
const SECUNDARIO = TONO.tenue

/** Un coste medio: desde 10 € los céntimos solo estorban al comparar. */
export const costeMedio = (n: number) => sinDecimales(n >= 10 ? Math.round(n) : n)

/** «36% de quien entró». Por debajo de 10 se enseña un decimal: 1,5% y 2% no son lo mismo. */
export const parteDe = (n: number, base: number, de: string) => {
  if (base <= 0) return '—'
  const pct = Math.round((n / base) * 1000) / 10
  return `${formatPercent(pct, pct < 10 && !Number.isInteger(pct) ? 1 : 0)} ${de}`
}

export function Tarjeta({ titulo, nota, children }: { titulo: string; nota?: ReactNode; children: ReactNode }) {
  return (
    <section className="dashboard-card min-w-0 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-foreground">{titulo}</h2>
        {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
      </div>
      {children}
    </section>
  )
}

const Vacio = ({ children }: { children: ReactNode }) => (
  <p className="py-14 text-center text-sm text-muted-foreground">{children}</p>
)

const Muestra = ({ color, borde }: { color?: string; borde?: string }) => (
  <span
    className="inline-block h-2.5 w-2.5 rounded-[3px]"
    style={{ background: color, border: borde && `1px dashed ${borde}` }}
    aria-hidden
  />
)

const MAX_BARRAS = 6

/** «4,0 €»: lo que ha vuelto por cada euro gastado. */
export const porEuro = (n: number) => `${formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} €`

export function CuantoHaVuelto({ filas }: { filas: FilaCampana[] }) {
  const conDatos = filas
    .filter((f) => f.resultado && (f.gasto > 0 || f.resultado.cashCollected > 0))
    .sort((a, b) => Math.max(b.gasto, b.resultado!.cashCollected) - Math.max(a.gasto, a.resultado!.cashCollected))
  if (!conDatos.length) return <Vacio>Ninguna campaña de Meta ha gastado ni traído dinero en este periodo.</Vacio>
  const vistas = conDatos.slice(0, MAX_BARRAS)
  const max = Math.max(...vistas.map((f) => Math.max(f.gasto, f.resultado!.cashCollected)))
  const ancho = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`
  return (
    <>
      <ul className="mt-4 space-y-2.5">
        {vistas.map((f) => {
          const cobrado = Math.max(0, f.resultado!.cashCollected)
          const facturado = Math.max(0, f.resultado!.bookedRevenue ?? 0)
          return (
            <li
              key={f.campana.id}
              className="grid grid-cols-[minmax(0,7rem)_1fr_5rem] items-center gap-3 text-sm sm:grid-cols-[minmax(0,10rem)_1fr_6.5rem]"
              title={`${f.campana.name}: ${sinDecimales(f.gasto)} gastados, ${sinDecimales(cobrado)} cobrados, ${sinDecimales(facturado)} facturados`}
            >
              <span className="truncate">{f.campana.name}</span>
              <span className="relative block h-[18px]" aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 rounded-[5px]"
                  style={{ width: ancho(cobrado), background: DEGRADADO }}
                />
                {cobrado < f.gasto && (
                  <span
                    className="absolute inset-y-0 rounded-r-[5px] border border-dashed"
                    style={{
                      left: ancho(cobrado),
                      width: ancho(f.gasto - cobrado),
                      borderColor: TONO.rojo,
                      background: `color-mix(in srgb, ${TONO.rojo} 30%, transparent)`,
                    }}
                  />
                )}
                {f.gasto > 0 && (
                  <span
                    className="absolute -inset-y-[3px] -ml-0.5 w-0.5 bg-foreground"
                    style={{ left: ancho(f.gasto) }}
                  />
                )}
              </span>
              <span className="text-right tabular-nums">
                {f.retorno === null ? (
                  <span className="font-semibold text-muted-foreground">Sin gasto</span>
                ) : (
                  <>
                    <span className="block font-semibold">{porEuro(f.retorno)}</span>
                    <span className="block text-xs text-muted-foreground">
                      Facturado: {f.retornoFacturado === null ? '—' : porEuro(f.retornoFacturado)}
                    </span>
                  </>
                )}
              </span>
              <span className="sr-only">
                {sinDecimales(f.gasto)} gastados, {sinDecimales(cobrado)} cobrados, {sinDecimales(facturado)} facturados
              </span>
            </li>
          )
        })}
      </ul>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Muestra color={TONO.marca} /> Cobrado
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-foreground" aria-hidden /> Lo gastado
        </span>
        <span className="flex items-center gap-1.5">
          <Muestra borde={TONO.rojo} /> Aún sin recuperar
        </span>
        {conDatos.length > MAX_BARRAS && (
          <span className="ml-auto">y {conDatos.length - MAX_BARRAS} más en la tabla</span>
        )}
      </div>
    </>
  )
}

export type EtapaCinta = {
  nombre: string
  valor: number
  detalle: string
  /** Paso flojo: el detalle en ámbar. */ aviso?: boolean
}

/** Embudo en cinta. El alto va con la raíz del valor para que la última etapa se vea: la cifra exacta es la de debajo. */
export function EmbudoCinta({ etapas }: { etapas: EtapaCinta[] }) {
  const id = `cinta-${useId().replace(/:/g, '')}`
  const max = Math.max(...etapas.map((e) => e.valor))
  if (max <= 0) return <Vacio>Todavía no hay movimiento en este periodo.</Vacio>
  const W = 560
  const C = 78
  const paso = W / etapas.length
  const medio = etapas.map((e) => Math.max(e.valor > 0 ? 5 : 1, Math.sqrt(e.valor / max) * 56))
  const trozos = etapas.map((_, i) => {
    const x0 = i * paso
    const x1 = x0 + paso * 0.55
    const x2 = x0 + paso
    const xm = (x1 + x2) / 2
    const a = medio[i]
    const b = medio[i + 1] ?? a
    return `M${x0} ${C - a}H${x1}C${xm} ${C - a} ${xm} ${C - b} ${x2} ${C - b}V${C + b}C${xm} ${C + b} ${xm} ${C + a} ${x1} ${C + a}H${x0}Z`
  })
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${W} 156`} preserveAspectRatio="none" className="h-36 w-full" aria-hidden>
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2={W}>
            <stop stopColor={`color-mix(in srgb, ${TONO.marca} 38%, hsl(var(--card)))`} />
            <stop offset="1" stopColor={TONO.marca} />
          </linearGradient>
        </defs>
        {trozos.map((d, i) => (
          <path key={i} d={d} fill={`url(#${id})`} stroke={`url(#${id})`} strokeWidth="1" />
        ))}
      </svg>
      <dl className="grid" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))` }}>
        {etapas.map((e) => (
          <div key={e.nombre} className="flex min-w-0 flex-col pr-2">
            <dt className={`order-2 text-foreground sm:text-sm ${etapas.length > 4 ? 'text-3xs' : 'text-xs'}`}>
              {e.nombre}
            </dt>
            <dd
              className={`order-1 font-bold tabular-nums text-foreground ${etapas.length > 4 ? 'text-xl max-sm:text-sm' : 'text-xl'}`}
            >
              {formatNumber(e.valor)}
            </dd>
            <dd
              className={`order-3 text-2xs sm:text-xs ${e.aviso ? '' : 'text-muted-foreground'}`}
              style={e.aviso ? { color: TONO.ambar } : undefined}
            >
              {e.detalle}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export type FilaPersona = { id: string; nombre: string; cobrado: number; comision: number }

const iniciales = (n: string) =>
  n
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase()

/** Iniciales en un círculo neutro. */
export function Iniciales({ nombre }: { nombre: string }) {
  return (
    <span
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-border bg-foreground/[0.06] text-2xs font-semibold text-foreground/80"
      aria-hidden
    >
      {iniciales(nombre)}
    </span>
  )
}

/** Una fila de barras horizontales: qué es, cuánto se llena y la cifra. */
export function BarraFila({
  etiqueta,
  pct,
  apagada = false,
  children,
}: {
  etiqueta: ReactNode
  pct: number
  /** En gris: la cifra existe pero no pesa lo mismo. */
  apagada?: boolean
  children: ReactNode
}) {
  return (
    <li className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_6rem]">
      <span className="truncate text-foreground">{etiqueta}</span>
      <span className="h-2 overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden>
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.min(100, Math.max(0, pct))}%`,
            background: apagada ? SECUNDARIO : DEGRADADO,
          }}
        />
      </span>
      <span className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{children}</span>
    </li>
  )
}

/** Pantalla sin datos todavía: qué falta y el primer paso, en vez de gráficas a cero. */
export function PrimerPaso({ titulo, children, accion }: { titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section className="dashboard-card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <h2 className="text-base font-semibold text-foreground">{titulo}</h2>
      <p className="max-w-lg text-sm text-muted-foreground">{children}</p>
      {accion && <div className="mt-3">{accion}</div>}
    </section>
  )
}

export function QuienTraeDinero({ personas, onAbrir }: { personas: FilaPersona[]; onAbrir: (id: string) => void }) {
  const orden = personas
    .map((p) => ({ ...p, ...repartoCobrado(p.cobrado, p.comision) }))
    .filter((p) => p.sinComision + p.comision > 0)
    .sort((a, b) => b.cobrado - a.cobrado || b.comision - a.comision)
  if (!orden.length) return <Vacio>Nadie ha traído cobros en este periodo.</Vacio>
  const vistas = orden.slice(0, MAX_BARRAS)
  const max = Math.max(...vistas.map((p) => p.sinComision + p.comision))
  return (
    <>
      <ul className="mt-4 space-y-3">
        {vistas.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onAbrir(p.id)}
              className="grid w-full grid-cols-[minmax(0,6rem)_1fr_4rem] items-center gap-2.5 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 sm:grid-cols-[1.625rem_minmax(0,7.5rem)_1fr_4.5rem]"
              title={`${p.nombre}: ${sinDecimales(p.cobrado)} cobrados, ${sinDecimales(p.comision)} de comisión`}
            >
              <span
                className="hidden h-[26px] w-[26px] place-items-center sm:grid rounded-full bg-brand-500/25 text-3xs font-bold"
                aria-hidden
              >
                {iniciales(p.nombre)}
              </span>
              <span className="truncate">{p.nombre}</span>
              <span className="block h-[18px] overflow-hidden rounded-[5px] bg-foreground/5" aria-hidden>
                <span
                  className="flex h-full gap-0.5"
                  style={{ width: `${((p.sinComision + p.comision) / max) * 100}%` }}
                >
                  {p.sinComision > 0 && (
                    <span style={{ flexGrow: p.sinComision, flexBasis: 0, background: DEGRADADO }} />
                  )}
                  {p.comision > 0 && (
                    <span
                      className="min-w-[3px]"
                      style={{ flexGrow: p.comision, flexBasis: 0, background: SECUNDARIO }}
                    />
                  )}
                </span>
              </span>
              <span className="text-right font-semibold tabular-nums">{sinDecimales(p.cobrado)}</span>
              <span className="sr-only">cobrados, {sinDecimales(p.comision)} de comisión</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Muestra color={TONO.marca} /> Cobrado, sin su comisión
        </span>
        <span className="flex items-center gap-1.5">
          <Muestra color={SECUNDARIO} /> Su comisión
        </span>
        {orden.length > MAX_BARRAS && <span className="ml-auto">y {orden.length - MAX_BARRAS} más en la tabla</span>}
      </div>
      {vistas.some((p) => p.comision > p.cobrado) && (
        <p className="mt-2 text-xs text-muted-foreground">
          Cuando la comisión pasa de lo cobrado, incluye cuotas de ventas anteriores a este periodo.
        </p>
      )}
    </>
  )
}

/**
 * Bloque plegado: título, resumen a la derecha y el contenido al abrir.
 * Botón con estado propio (aria-expanded + hidden) en vez de <details>/<summary>: un clic o toque
 * siempre alterna, sin depender del comportamiento nativo de summary.
 */
export function Plegado({
  titulo,
  resumen,
  children,
  abierto,
  id,
}: {
  titulo: string
  resumen?: ReactNode
  children: ReactNode
  /** Cómo empieza. Después lo abre y lo cierra quien mira. */
  abierto?: boolean
  id?: string
}) {
  const [abiertoAhora, setAbiertoAhora] = useState(!!abierto)
  const autoId = useId().replace(/:/g, '')
  const panelId = `${id ?? 'plegado'}-${autoId}`
  // Si el padre pide abrirlo después de montar (p. ej. al llegar un resultado), se abre.
  useEffect(() => {
    if (abierto) setAbiertoAhora(true)
  }, [abierto])
  return (
    <section id={id} className="scroll-mt-24 rounded-xl border border-border">
      <button
        type="button"
        aria-expanded={abiertoAhora}
        aria-controls={panelId}
        onClick={() => setAbiertoAhora((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm hover:bg-card/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
      >
        <span role="heading" aria-level={2} className="text-sm font-medium text-foreground">
          {titulo}
        </span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {resumen}
          <ChevronDown className={`h-4 w-4 transition-transform ${abiertoAhora ? 'rotate-180' : ''}`} aria-hidden />
        </span>
      </button>
      <div id={panelId} hidden={!abiertoAhora} className="border-t border-border">
        {children}
      </div>
    </section>
  )
}

/** Porcentaje con su barra: se compara de un vistazo y la cifra va al lado. */
export function BarraPct({ valor, tono = 'marca' }: { valor: number; tono?: Tono }) {
  return (
    <span className="flex items-center gap-2.5 whitespace-nowrap">
      <span className="h-1.5 w-[74px] overflow-hidden rounded-full bg-foreground/10" aria-hidden>
        <span
          className="block h-full rounded-full"
          style={{ width: `${Math.min(100, Math.max(0, valor))}%`, background: TONO[tono] }}
        />
      </span>
      <span className="tabular-nums">{formatPercent(valor, 0)}</span>
    </span>
  )
}

/** Una sola cosa que mirar primero, con su porqué y a dónde ir. */
export function Aviso({ titulo, children, accion }: { titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-3.5">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONO.ambar }} aria-hidden />
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="text-sm font-semibold text-foreground">{titulo}</h2>
        <p className="text-xs text-muted-foreground sm:text-sm">{children}</p>
      </div>
      {accion}
    </section>
  )
}
