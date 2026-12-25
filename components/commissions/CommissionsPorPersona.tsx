'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency, formatPercent } from '@/lib/utils'
import { nombreDeMes } from '@/lib/commissions/meses'
import { etiquetaEstadoFactura } from '@/lib/commissions/factura-revision'
import {
  agruparPorPersonaYMes,
  claveFactura,
  type FacturaMes,
  type FilaComision,
  type GrupoPersonaMes,
} from '@/lib/commissions/agrupar-persona-mes'

// Lista de comisiones por PERSONA Y MES: una fila por persona y mes de pago, con su factura mensual al lado y el
// desglose por venta dentro (desplegable). Sustituye a la lista plana de una fila por comisión, donde un mismo setter
// salía repetido una vez por venta y su factura (lo que de verdad se aprueba y se paga) vivía en otra tabla.

// UN SOLO sistema de color: el color solo significa ESTADO. El rol y los importes van en neutro; la factura solo
// se tiñe cuando es una señal (pagada = verde, rechazada = rojo).
const ESTADO: Record<string, { label: string; className: string }> = {
  pending: { label: 'Pendiente', className: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  approved: { label: 'Aprobada', className: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  liquidated: { label: 'Liquidada', className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  cancelled: { label: 'Cancelada', className: 'bg-muted text-muted-foreground border-border' },
  mixto: { label: 'Mixto', className: 'bg-muted text-muted-foreground border-border' },
}

const TIPO: Record<string, string> = {
  setter: 'Setter',
  closer: 'Closer',
  collaborator: 'Colaborador',
  affiliate: 'Afiliado',
  cold_caller: 'Cold caller',
}

const claseFactura = (status: string) =>
  status === 'pagada' ? 'text-emerald-400' : status === 'rechazada' ? 'text-red-400' : 'text-muted-foreground'

const fechaCorta = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : null

type FilaTabla = FilaComision & {
  base_amount?: number | string | null
  percent?: number | string | null
  sale_id?: string | null
  sales?: { id?: string; contacts?: { full_name?: string | null } | null } | null
  collections?: { collected_at?: string | null } | null
}

export function CommissionsPorPersona({
  commissions,
  facturas,
  canApprove = false,
  onApprove,
  canLiquidate = false,
  onLiquidate,
  onOpenInvoice,
  ventaHref,
}: {
  commissions: FilaTabla[]
  /** Facturas indexadas con `indexarFacturas` (persona + mes generado). */
  facturas: Map<string, FacturaMes>
  canApprove?: boolean
  onApprove?: (ids: string[]) => void
  canLiquidate?: boolean
  onLiquidate?: (ids: string[]) => void
  onOpenInvoice?: (url: string) => void
  /** Enlace a la venta de una comisión (trazabilidad comisión → venta). */
  ventaHref?: (saleId: string) => string
}) {
  const [abierto, setAbierto] = useState<Record<string, boolean>>({})
  const grupos: GrupoPersonaMes<FilaTabla>[] = agruparPorPersonaYMes(commissions)

  if (grupos.length === 0) {
    return (
      <div className="rounded-lg border border-border py-12 text-center text-sm text-muted-foreground">
        No hay comisiones en esta categoría
      </div>
    )
  }

  const totalVentas = grupos.reduce((n, g) => n + g.lineas.length, 0)
  const total = Math.round(grupos.reduce((n, g) => n + g.total, 0) * 100) / 100
  const personas = new Set(grupos.map((g) => g.userId)).size

  return (
    <div className="space-y-2">
      <p className="px-1 text-xs text-muted-foreground">
        {personas} {personas === 1 ? 'persona' : 'personas'} · {totalVentas} {totalVentas === 1 ? 'venta' : 'ventas'} ·{' '}
        <span className="font-medium text-foreground">{formatCurrency(total)}</span> en total
      </p>
      <div className="overflow-hidden rounded-lg border border-border">
        <Table lista>
          <TableHeader>
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="text-muted-foreground">Persona</TableHead>
              <TableHead className="text-muted-foreground">Mes de pago</TableHead>
              <TableHead className="text-right text-muted-foreground">Importe</TableHead>
              <TableHead className="text-muted-foreground">Factura</TableHead>
              <TableHead className="text-muted-foreground">Estado</TableHead>
              <TableHead className="w-px text-right text-muted-foreground">
                <span className="sr-only">Acción</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grupos.map((g) => {
              const factura = g.mesGenerado ? facturas.get(claveFactura(g.userId, g.mesGenerado)) : undefined
              const estado = ESTADO[g.estado] ?? ESTADO.pending
              const desplegado = !!abierto[g.key]
              return (
                <Fragment key={g.key}>
                  <TableRow className="border-border hover:bg-card/50">
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setAbierto((a) => ({ ...a, [g.key]: !a[g.key] }))}
                        aria-expanded={desplegado}
                        aria-label={`${desplegado ? 'Ocultar' : 'Ver'} el desglose de ${g.nombre}`}
                        className="flex items-center gap-2 text-left"
                      >
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${desplegado ? 'rotate-180' : '-rotate-90'}`}
                          aria-hidden="true"
                        />
                        <span>
                          <span className="block text-sm text-foreground">{g.nombre}</span>
                          <span className="block text-xs text-muted-foreground">
                            {g.tipos.map((t) => TIPO[t] ?? t).join(' · ')} · {g.lineas.length}{' '}
                            {g.lineas.length === 1 ? 'venta' : 'ventas'}
                          </span>
                        </span>
                      </button>
                    </TableCell>
                    <TableCell className="text-sm text-foreground">
                      {g.mes ? nombreDeMes(g.mes) : '—'}
                      {g.mesGenerado && (
                        <span className="block text-xs text-muted-foreground">
                          de lo generado en {nombreDeMes(g.mesGenerado)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell
                      className={`text-right text-sm font-medium tabular-nums ${g.total < 0 ? 'text-red-400' : 'text-foreground'}`}
                    >
                      {g.total < 0 ? '-' : ''}
                      {formatCurrency(Math.abs(g.total))}
                    </TableCell>
                    <TableCell className="text-sm">
                      {factura ? (
                        <span className="flex items-center gap-2">
                          <span className={claseFactura(factura.status)}>{etiquetaEstadoFactura(factura.status)}</span>
                          {factura.invoice_url && onOpenInvoice && (
                            <button
                              type="button"
                              onClick={() => onOpenInvoice(factura.invoice_url!)}
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                            >
                              Ver <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge className={`border text-xs font-normal ${estado.className}`}>{estado.label}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {canApprove && g.aprobables.length > 0 && (
                        <Button size="sm" variant="outline" onClick={() => onApprove?.(g.aprobables)}>
                          Aprobar
                        </Button>
                      )}
                      {canLiquidate && g.liquidables.length > 0 && (
                        <Button size="sm" variant="outline" onClick={() => onLiquidate?.(g.liquidables)}>
                          Liquidar
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  {desplegado &&
                    g.lineas.map((c) => {
                      const saleId = c.sale_id ?? c.sales?.id ?? null
                      const cobro = fechaCorta(c.collections?.collected_at)
                      return (
                        <TableRow key={c.id} className="border-border bg-muted/20 hover:bg-muted/30">
                          <TableCell className="pl-10 text-sm text-foreground">
                            {c.sales?.contacts?.full_name || 'Cliente sin nombre'}
                            {c.participant_type !== g.tipos[0] && (
                              <span className="ml-2 text-xs text-muted-foreground">
                                {TIPO[c.participant_type] ?? c.participant_type}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {cobro ? `Cobrado el ${cobro} · ` : ''}base {formatCurrency(Number(c.base_amount ?? 0))}
                            {c.percent != null && <> · {formatPercent(Number(c.percent))}</>}
                          </TableCell>
                          <TableCell
                            className={`text-right text-sm tabular-nums ${c.direction === 'negative' ? 'text-red-400' : 'text-foreground'}`}
                          >
                            {c.direction === 'negative' ? '-' : ''}
                            {formatCurrency(Number(c.commission_amount ?? 0))}
                          </TableCell>
                          <TableCell colSpan={2} className="text-xs text-muted-foreground">
                            {ESTADO[c.status]?.label ?? c.status}
                          </TableCell>
                          <TableCell className="text-right">
                            {saleId && ventaHref && (
                              <a
                                href={ventaHref(saleId)}
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                              >
                                Ver venta <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
