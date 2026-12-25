'use client'

// PIEZAS DE LAS TABLAS DE VENTAS Y COBROS: la misma tabla que Contactos (borde simple, cabecera en mayúsculas,
// chips de estado con recuento) y la fila entera abre la ficha de la persona.

import { useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { MoreHorizontal } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { allowedPrefixesFor, type AppRole } from '@/lib/auth/permissions'
import type { Etapa, Tramo } from '@/lib/payments/cartera'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { cn, formatCurrency } from '@/lib/utils'
import { TablaLista } from '@/components/ui/tabla-movil'

export const TONO = {
  verde: 'hsl(var(--serie-3))',
  ambar: 'hsl(var(--serie-4))',
  rojo: 'hsl(var(--impago))',
  marca: 'hsl(var(--brand-500))',
  gris: 'hsl(var(--muted-foreground))',
  /** Relleno de lo que aún no ha pasado: por vencer, previsto. */
  tenue: 'hsl(var(--foreground) / 0.28)',
} as const
export type Tono = keyof typeof TONO

/** Texto y borde neutros: el color va solo en el punto, para que una tabla llena de estados no sea un arcoíris. */
export function Estado({ tono, children }: { tono: Tono; children: ReactNode }) {
  const c = TONO[tono]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[5px] border border-border bg-foreground/[0.03] px-2 py-0.5 text-xs font-medium',
        tono === 'gris' ? 'text-muted-foreground' : 'text-foreground'
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} aria-hidden />
      {children}
    </span>
  )
}

const TONO_ETAPA: Record<Etapa, Tono> = {
  impago: 'rojo',
  al_dia: 'gris',
  falta: 'ambar',
  reserva: 'ambar',
  completado: 'verde',
}

export function EstadoCobro({ etapa, vencidas, sinCuota }: { etapa: Etapa; vencidas: number; sinCuota: number }) {
  const texto =
    etapa === 'impago'
      ? vencidas > 1
        ? `Impago · ${vencidas} cuotas`
        : 'Impago'
      : etapa === 'falta'
        ? `Faltan ${sinDecimales(sinCuota)} sin cuota`
        : etapa === 'al_dia'
          ? 'Al día'
          : etapa === 'reserva'
            ? 'Reserva'
            : 'Completado'
  return <Estado tono={TONO_ETAPA[etapa]}>{texto}</Estado>
}

/** Sin céntimos cuando son cero: «1.200 €». */
export const sinDecimales = (n: number) => formatCurrency(n).replace(/,00(?=\D|$)/, '')

const COLOR_TRAMO: Record<Tramo, string> = {
  pagado: TONO.verde,
  vencido: TONO.rojo,
  sin_cuota: TONO.ambar,
  pendiente: 'hsl(var(--foreground) / 0.12)',
}

/** Un segmento por pago (entrada y cuotas). Sin calendario, una barra con la parte cobrada. */
export function BarraPagos({
  tramos,
  cobrado,
  precio,
  reserva = false,
}: {
  tramos: Tramo[]
  cobrado: number
  precio: number
  reserva?: boolean
}) {
  const pagados = tramos.filter((t) => t === 'pagado').length
  const etiqueta = tramos.length
    ? `${pagados} de ${tramos.length} pagos`
    : `${sinDecimales(cobrado)} de ${sinDecimales(precio)}`
  return (
    <div role="img" aria-label={etiqueta} className="flex h-1.5 gap-1">
      {tramos.length ? (
        tramos.map((t, i) => (
          <span key={i} className="min-w-1 flex-1 rounded-full" style={{ background: COLOR_TRAMO[t] }} />
        ))
      ) : (
        <span className="flex-1 overflow-hidden rounded-full bg-foreground/10">
          <span
            className="block h-full rounded-full"
            style={{
              width: `${precio > 0 ? Math.min(100, (cobrado / precio) * 100) : 0}%`,
              background: reserva ? TONO.ambar : TONO.verde,
            }}
          />
        </span>
      )}
    </div>
  )
}

export function Tabla({
  columnas,
  children,
  minimo = 'min-w-[860px]',
}: {
  columnas: ReactNode[]
  children: ReactNode
  minimo?: string
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <TablaLista className={cn('w-full text-sm', minimo)}>
        <thead>
          <tr className="border-b border-border text-2xs uppercase tracking-wider text-muted-foreground">
            {columnas.map((c, i) => (
              <th key={i} scope="col" className="p-3 text-left font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </TablaLista>
    </div>
  )
}

export function FilaVacia({ columnas, children }: { columnas: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columnas} className="p-10 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  )
}

/**
 * A dónde lleva la fila: la ficha de la persona, abierta por sus ventas. `null` si quien mira no puede entrar en
 * Contactos: sin destino, la fila no se ofrece como pulsable.
 */
export function useFicha() {
  const tenant = useTenant()
  const sesion = useSesion()
  const u = sesion?.user as { dept_overrides?: string[] | null; page_overrides?: string[] | null } | undefined
  const zonas =
    sesion && !sesion.isSuperAdmin
      ? allowedPrefixesFor(sesion.rol as AppRole, u?.dept_overrides, u?.page_overrides)
      : undefined
  const puede = !zonas || zonas.some((z) => '/crm/contactos'.startsWith(z))
  return (contactId: string | null | undefined, pestana = 'sales') =>
    puede && contactId ? `/${tenant}/crm/contactos/${contactId}?tab=${pestana}` : null
}

/** Fila que se puede pulsar entera. Los botones y enlaces de dentro siguen haciendo lo suyo. */
export function FilaFicha({
  href,
  onAbrir,
  className,
  children,
  ...resto
}: { href: string | null; onAbrir?: () => void } & ComponentProps<'tr'>) {
  const router = useRouter()
  const abrir = (e: MouseEvent<HTMLTableRowElement>) => {
    const donde = e.target as HTMLElement
    // Un desplegable se pinta fuera de la fila, pero React le sube el clic igualmente.
    if (
      (!href && !onAbrir) ||
      !e.currentTarget.contains(donde) ||
      donde.closest('a, button, input, textarea, [role="button"]')
    )
      return
    if (window.getSelection()?.toString()) return
    if (!href) onAbrir?.()
    else if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener')
    else router.push(href)
  }
  return (
    <tr
      {...resto}
      onClick={abrir}
      className={cn(
        'border-b border-border/50 last:border-0 hover:bg-card/60',
        (href || onAbrir) && 'cursor-pointer',
        className
      )}
    >
      {children}
    </tr>
  )
}

/** Nombre de la persona (enlace de verdad, para teclado y pestaña nueva) y una línea de contexto debajo. */
export function Persona({
  href,
  onAbrir,
  nombre,
  detalle,
}: {
  href: string | null
  /** Cuando la ficha se abre en la misma pantalla. */
  onAbrir?: () => void
  nombre: ReactNode
  detalle?: ReactNode
}) {
  return (
    <div className="min-w-0">
      {href ? (
        <Link href={href} className="block truncate font-medium text-foreground hover:text-brand-400">
          {nombre}
        </Link>
      ) : onAbrir ? (
        <button
          type="button"
          onClick={onAbrir}
          className="block max-w-full truncate text-left font-medium text-foreground hover:text-brand-400"
        >
          {nombre}
        </button>
      ) : (
        <p className="truncate font-medium text-foreground">{nombre}</p>
      )}
      {detalle && <p className="truncate text-xs text-muted-foreground">{detalle}</p>}
    </div>
  )
}

export type AccionFila = { texto: string; onClick?: () => void; href?: string; peligro?: boolean; disabled?: boolean }

export function MenuFila({
  etiqueta,
  acciones,
  className,
}: {
  etiqueta: string
  acciones: (AccionFila | false | null)[]
  className?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const lista = acciones.filter((a): a is AccionFila => !!a)
  if (!lista.length) return null
  const clase = 'block w-full rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-50'
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={etiqueta}
          className={cn(
            'grid h-8 w-8 max-sm:h-10 max-sm:w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground',
            className
          )}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1">
        {lista.map((a) =>
          a.href ? (
            <Link key={a.texto} href={a.href} className={clase}>
              {a.texto}
            </Link>
          ) : (
            <button
              key={a.texto}
              type="button"
              disabled={a.disabled}
              onClick={() => {
                setAbierto(false)
                a.onClick?.()
              }}
              className={cn(clase, a.peligro && 'text-red-400')}
            >
              {a.texto}
            </button>
          )
        )}
      </PopoverContent>
    </Popover>
  )
}

/** Chips de estado con su recuento, como los de Contactos. */
export function Chips<T extends string>({
  opciones,
  valor,
  onCambio,
  etiqueta,
}: {
  opciones: { key: T; label: string; n: number }[]
  valor: T
  onCambio: (v: T) => void
  etiqueta: string
}) {
  return (
    <div
      role="group"
      aria-label={etiqueta}
      className="sin-barra flex flex-wrap gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto"
    >
      {opciones.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={valor === o.key}
          onClick={() => onCambio(o.key)}
          className={cn(
            'rounded-lg border px-3 py-1.5 text-xs transition-colors max-sm:shrink-0 max-sm:py-2.5',
            valor === o.key
              ? 'border-brand-600 bg-brand-600 font-medium text-white'
              : 'border-border text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label} ({o.n})
        </button>
      ))}
    </div>
  )
}
