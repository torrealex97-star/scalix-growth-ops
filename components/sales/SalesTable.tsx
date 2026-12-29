'use client'

import { toast } from 'sonner'
import {
  BarraPagos,
  Estado,
  EstadoCobro,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { useMostrarMas } from '@/lib/hooks/useMostrarMas'
import type { Situacion } from '@/lib/payments/cartera'
import { useTenant } from '@/lib/tenant-context'
import type { SaleStatus, SaleWithRelations } from '@/lib/types/database'
import { formatDate } from '@/lib/utils'

// Una venta activa no dice «Activa»: dice cómo va su cobro. Las demás, qué pasó con ella.
const CERRADA: Partial<Record<SaleStatus, { texto: string; tono: Tono }>> = {
  refunded: { texto: 'Devuelta', tono: 'rojo' },
  partial_refund: { texto: 'Dev. parcial', tono: 'ambar' },
  chargeback: { texto: 'Chargeback', tono: 'rojo' },
  cancelled: { texto: 'Cancelada', tono: 'gris' },
}

const COLUMNAS = ['Fecha', 'Contacto', 'Producto', 'Cobrado', 'Equipo', 'Estado', '']
const COLUMNAS_SUYAS = ['Fecha', 'Contacto', 'Producto', 'Closer', 'Cobrado', 'Tu comisión', 'Estado', '']

/** Lo que gana en una venta: lo ya generado y lo que falta. `futura: null`: no se pudo leer. */
export type ComisionDeVenta = { generada: number; futura: number | null }

export function SalesTable({
  sales,
  situaciones,
  origenDe,
  comisiones,
  isAdmin = false,
  onDeleted,
}: {
  sales: SaleWithRelations[]
  /** Situación de cobro por venta. `null`: no se pudieron leer los cobros, y se dice en vez de pintar 0 €. */
  situaciones: Map<string, Situacion> | null
  origenDe: (s: SaleWithRelations) => string
  /** Solo en la vista de quien mira sus propias ventas: cambia «Equipo» por el closer y su comisión. `null`: sin leer. */
  comisiones?: Map<string, ComisionDeVenta> | null
  isAdmin?: boolean
  onDeleted?: (saleId: string) => void
}) {
  const tenant = useTenant()
  const suyas = comisiones !== undefined
  const columnas = suyas ? COLUMNAS_SUYAS : COLUMNAS
  const ficha = useFicha()
  const { visibles, restantes, mostrarMas } = useMostrarMas(sales, sales)

  const eliminar = async (saleId: string) => {
    if (!confirm('¿Eliminar esta venta? Esta acción no se puede deshacer. La agenda enlazada NO se borra.')) return
    // Server-side: borra comisiones/devoluciones/cobros y desenlaza contratos/eventos CSM/bajas
    // en el orden correcto (el delete directo desde el cliente fallaba por violación de FK en
    // cuanto la venta tenía algo colgando — cobro, comisión, contrato...).
    const res = await fetch(`/api/${tenant}/evergreen/sales/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saleId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'Error al eliminar')
      return
    }
    toast.success('Venta eliminada')
    onDeleted?.(saleId)
  }

  return (
    <div className="space-y-3">
      <Tabla columnas={columnas} minimo="min-w-[980px]">
        {!visibles.length ? (
          <FilaVacia columnas={columnas.length}>No hay ventas con estos filtros.</FilaVacia>
        ) : (
          visibles.map((s) => {
            const venta = `/${tenant}/ventas/registro/${s.id}`
            const href = ficha(s.contact_id)
            const sit = situaciones?.get(s.id)
            const cerrada = CERRADA[s.status]
            const comision = comisiones?.get(s.id) ?? { generada: 0, futura: 0 }
            return (
              <FilaFicha key={s.id} href={href ?? venta}>
                <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDate(s.sale_date)}</td>
                <td className="max-w-60 p-3">
                  <Persona
                    href={href ?? venta}
                    nombre={
                      <>
                        {s.contacts?.full_name || '—'}
                        {(s as { attribution_conflict?: boolean }).attribution_conflict && (
                          <span
                            className="ml-2 rounded border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-3xs font-semibold text-amber-400"
                            title="Conflicto de atribución: revisar quién se lleva la comisión"
                          >
                            ⚠ atrib.
                          </span>
                        )}
                      </>
                    }
                    detalle={origenDe(s)}
                  />
                </td>
                <td className="max-w-56 p-3">
                  <p className="truncate font-medium">{s.products?.name || '—'}</p>
                  <p className="truncate text-xs text-muted-foreground">{s.payment_plans?.name || 'Sin plan'}</p>
                </td>
                {suyas && <td className="max-w-48 truncate p-3">{s.closer?.full_name || '—'}</td>}
                <td className="w-52 p-3">
                  {sit ? (
                    <>
                      <BarraPagos
                        tramos={sit.tramos}
                        cobrado={sit.cobrado}
                        precio={Number(s.gross_amount)}
                        reserva={sit.etapa === 'reserva'}
                      />
                      <p className="mt-1.5 text-xs tabular-nums">
                        <span className="font-semibold">{sinDecimales(sit.cobrado)}</span>{' '}
                        <span className="text-muted-foreground">de {sinDecimales(Number(s.gross_amount))}</span>
                      </p>
                    </>
                  ) : (
                    <p className="tabular-nums" title="No se pudieron leer los cobros">
                      {sinDecimales(Number(s.gross_amount))}{' '}
                      <span className="text-muted-foreground">· cobro sin leer</span>
                    </p>
                  )}
                </td>
                {suyas ? (
                  <td className="p-3 tabular-nums">
                    {comisiones ? (
                      <>
                        <p className="font-semibold">{sinDecimales(comision.generada)}</p>
                        {comision.futura === null ? (
                          <p className="text-xs text-muted-foreground">futura sin leer</p>
                        ) : (
                          comision.futura > 0 && (
                            <p className="text-xs text-muted-foreground">+ {sinDecimales(comision.futura)} futura</p>
                          )
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">Sin leer</span>
                    )}
                  </td>
                ) : (
                  <td className="max-w-48 p-3 text-xs">
                    <p className="truncate" title="Closer">
                      C · {s.closer?.full_name || '—'}
                    </p>
                    <p className="truncate text-muted-foreground" title="Setter">
                      S · {s.setter?.full_name || '—'}
                    </p>
                  </td>
                )}
                <td className="p-3">
                  {cerrada ? (
                    <Estado tono={cerrada.tono}>{cerrada.texto}</Estado>
                  ) : sit ? (
                    <EstadoCobro
                      etapa={sit.etapa}
                      sinCuota={sit.sinCuota}
                      vencidas={sit.cuotas.filter((c) => c.estado === 'vencida').length}
                    />
                  ) : (
                    <Estado tono="gris">Activa</Estado>
                  )}
                </td>
                <td className="w-12 p-3 text-right">
                  <MenuFila
                    etiqueta={`Más opciones de la venta de ${s.contacts?.full_name || 'esta persona'}`}
                    acciones={[
                      href ? { texto: 'Abrir ficha', href } : null,
                      { texto: 'Ver la venta', href: venta },
                      isAdmin && { texto: 'Eliminar venta', peligro: true, onClick: () => void eliminar(s.id) },
                    ]}
                  />
                </td>
              </FilaFicha>
            )
          })
        )}
      </Tabla>
      {restantes > 0 && (
        <Button variant="outline" size="sm" onClick={mostrarMas}>
          Mostrar más ({restantes})
        </Button>
      )}
    </div>
  )
}
