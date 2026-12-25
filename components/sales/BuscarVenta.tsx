'use client'

// Elegir una venta escribiendo el nombre, el email o el teléfono de la persona. La usan «Registrar cobro» y
// «Registrar devolución»: elegir mal aquí es mover el dinero de otra persona, así que enseña qué compró y cuánto lleva.

import { useEffect, useState } from 'react'
import { SearchBox } from '@/components/ui/search-box'
import { sinDecimales } from '@/components/cobros/tabla'
import { importesVenta } from '@/lib/sales/importes-venta'
import { patronContiene } from '@/lib/search/like'
import { createClient } from '@/lib/supabase/client'
import { useTenantId } from '@/lib/tenant-context'
import type { SaleWithRelations } from '@/lib/types/database'
import { formatDate } from '@/lib/utils'

export type VentaElegible = SaleWithRelations & {
  collections: { gross_amount: number; status: string }[]
  refunds: { gross_refund_amount: number }[]
}

const COLUMNAS =
  '*, contacts!inner(*), products(*), payment_plans(*), setter:setter_id(id, full_name), closer:closer_id(id, full_name), affiliate:affiliate_id(id, full_name), collections(gross_amount, status), refunds(gross_refund_amount)'

const MAX = 8

type Estado = { fase: 'quieto' | 'buscando' | 'error' } | { fase: 'listo'; ventas: VentaElegible[] }

export function BuscarVenta({
  onElegir,
  soloConCobros = false,
}: {
  onElegir: (v: VentaElegible) => void
  /** Para devolver: solo ventas con dinero que se pueda devolver. */
  soloConCobros?: boolean
}) {
  const tenantId = useTenantId()
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<Estado>({ fase: 'quieto' })

  useEffect(() => {
    const patron = texto.trim().length >= 2 ? patronContiene(texto) : null
    if (!patron) {
      setEstado({ fase: 'quieto' })
      return
    }
    const corte = new AbortController()
    setEstado({ fase: 'buscando' })
    const espera = setTimeout(async () => {
      const base = createClient().from('sales').select(COLUMNAS).eq('tenant_id', tenantId)
      const { data, error } = await (soloConCobros ? base.neq('status', 'refunded') : base)
        .or(`full_name.ilike.${patron},email.ilike.${patron},phone.ilike.${patron}`, { referencedTable: 'contacts' })
        .order('sale_date', { ascending: false })
        .limit(MAX)
        .abortSignal(corte.signal)
      if (corte.signal.aborted) return
      setEstado(error ? { fase: 'error' } : { fase: 'listo', ventas: (data ?? []) as unknown as VentaElegible[] })
    }, 300)
    return () => {
      clearTimeout(espera)
      corte.abort()
    }
  }, [texto, tenantId, soloConCobros])

  return (
    <div>
      <SearchBox
        value={texto}
        onChange={setTexto}
        placeholder="Nombre, email o teléfono…"
        ariaLabel="Buscar la venta por persona"
        className="w-full"
      />
      <div aria-live="polite" className="text-sm">
        {estado.fase === 'buscando' && <p className="p-3 text-muted-foreground">Buscando…</p>}
        {estado.fase === 'error' && (
          <p className="p-3 text-red-400">No se ha podido buscar. Cambia el texto para volver a intentarlo.</p>
        )}
        {estado.fase === 'listo' && !estado.ventas.length && (
          <p className="p-3 text-muted-foreground">Nadie con ese nombre, email o teléfono tiene una venta.</p>
        )}
      </div>
      {estado.fase === 'listo' && estado.ventas.length > 0 && (
        <ul className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-border">
          {estado.ventas.map((v) => {
            const { cobrado } = importesVenta(v)
            const cerrada = soloConCobros && importesVenta(v).devolvible <= 0
            return (
              <li key={v.id} className="border-b border-border/50 last:border-0">
                <button
                  type="button"
                  disabled={cerrada}
                  onClick={() => onElegir(v)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-muted disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{v.contacts?.full_name || 'Sin nombre'}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[v.products?.name ?? v.payment_plans?.name, formatDate(v.sale_date)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">
                    <b className="block text-sm font-semibold text-foreground tabular-nums">{sinDecimales(cobrado)}</b>
                    cobrados de {sinDecimales(Number(v.gross_amount))}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** La venta ya elegida, con lo que hace falta para no equivocarse de persona. */
export function VentaElegida({
  venta,
  detalle,
  onCambiar,
}: {
  venta: SaleWithRelations
  detalle: string
  onCambiar: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted p-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{venta.contacts?.full_name || 'Sin nombre'}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[venta.products?.name ?? venta.payment_plans?.name, detalle].filter(Boolean).join(' · ')}
        </p>
      </div>
      <button type="button" onClick={onCambiar} className="shrink-0 text-xs text-brand-400 hover:underline">
        Cambiar
      </button>
    </div>
  )
}
