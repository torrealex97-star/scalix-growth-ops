'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency, formatPercent } from '@/lib/utils'
import { nombreDeMes } from '@/lib/commissions/meses'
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

const ESTADO: Record<string, { label: string; className: string }> = {
  pending: { label: 'Pendiente', className: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
  approved: { label: 'Aprobada', className: 'bg-blue-500/20 text-blue-400 border-blue-500/30' },
  liquidated: { label: 'Liquidada', className: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
  cancelled: { label: 'Cancelada', className: 'bg-zinc-500/20 text-muted-foreground border-border/30' },
  mixto: { label: 'Mixto', className: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
}

const TIPO_COLOR: Record<string, string> = {
  setter: 'bg-amber-500/20 text-amber-400',
  closer: 'bg-emerald-500/20 text-emerald-400',
  affiliate: 'bg-zinc-500/20 text-muted-foreground',
  collaborator: 'bg-violet-500/20 text-violet-300',
}

type FilaTabla = FilaComision & {
  base_amount?: number | string | null
  percent?: number | string | null
  sales?: { id?: string; contacts?: { full_name?: string | null } | null } | null
}

export function CommissionsPorPersona({
  commissions,
  facturas,
  canApprove = false,
  onApprove,
  canLiquidate = false,
  onLiquidate,
  onOpenInvoice,
}: {
  commissions: FilaTabla[]
  /** Facturas indexadas con `indexarFacturas` (persona + mes generado). */
  facturas: Map<string, FacturaMes>
  canApprove?: boolean
  onApprove?: (ids: string[]) => void
  canLiquidate?: boolean
  onLiquidate?: (ids: string[]) => void
  onOpenInvoice?: (url: string) => void
}) {
  const [abierto, setAbierto] = useState<Record<string, boolean>>({})
  const grupos: GrupoPersonaMes<FilaTabla>[] = agruparPorPersonaYMes(commissions)

  if (grupos.length === 0) {
    return (
      <div className="rounded-lg border border-border py-12 text-center text-muted-foreground">
        No hay comisiones en esta categoria
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <TableHead className="text-muted-foreground">Persona</TableHead>
            <TableHead className="text-muted-foreground">Mes de pago</TableHead>
            <TableHead className="text-right text-muted-foreground">Importe del mes</TableHead>
            <TableHead className="text-muted-foreground">Factura</TableHead>
            <TableHead className="text-muted-foreground">Estado</TableHead>
            <TableHead className="text-right text-muted-foreground">Acción</TableHead>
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
                      className="flex items-center gap-2 text-left"
                    >
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${desplegado ? 'rotate-180' : '-rotate-90'}`}
                        aria-hidden="true"
                      />
                      <span className="text-sm text-foreground">{g.nombre}</span>
                      {g.tipos.map((t) => (
                        <span
                          key={t}
                          className={`rounded-full px-2 py-0.5 text-xs capitalize ${TIPO_COLOR[t] ?? TIPO_COLOR.affiliate}`}
                        >
                          {t}
                        </span>
                      ))}
                      <span className="text-xs text-muted-foreground">
                        {g.lineas.length} {g.lineas.length === 1 ? 'venta' : 'ventas'}
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {g.mes ? nombreDeMes(g.mes) : '—'}
                    {g.mesGenerado && (
                      <span className="block text-xs text-muted-foreground/70">
                        generado en {nombreDeMes(g.mesGenerado)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-medium text-emerald-400">
                    {g.total < 0 ? '-' : ''}
                    {formatCurrency(Math.abs(g.total))}
                  </TableCell>
                  <TableCell className="text-sm">
                    {factura ? (
                      <span className="flex items-center gap-2">
                        <span className={factura.status === 'pagada' ? 'text-emerald-400' : 'text-amber-400'}>
                          {factura.status === 'pagada' ? 'Pagada' : 'Recibida'}
                        </span>
                        {factura.amount != null && (
                          <span className="tabular-nums text-muted-foreground">{formatCurrency(factura.amount)}</span>
                        )}
                        {factura.invoice_url && onOpenInvoice && (
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(factura.invoice_url!)}
                            className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300"
                          >
                            Ver <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/60">Sin factura</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge className={`border text-xs ${estado.className}`}>{estado.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {canApprove && g.aprobables.length > 0 && (
                      <Button size="sm" variant="outline" onClick={() => onApprove?.(g.aprobables)}>
                        Aprobar mes
                      </Button>
                    )}
                    {canLiquidate && g.liquidables.length > 0 && (
                      <Button size="sm" variant="outline" onClick={() => onLiquidate?.(g.liquidables)}>
                        Liquidar mes
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
                {desplegado &&
                  g.lineas.map((c) => {
                    const st = ESTADO[c.status] ?? ESTADO.pending
                    return (
                      <TableRow key={c.id} className="border-border bg-muted/20 hover:bg-muted/30">
                        <TableCell className="pl-10 text-sm text-muted-foreground">
                          {c.sales?.contacts?.full_name || `Venta ${c.sales?.id?.slice(0, 8) ?? '—'}`}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          Base {formatCurrency(Number(c.base_amount ?? 0))}
                          {c.percent != null && <> · {formatPercent(Number(c.percent))}</>}
                        </TableCell>
                        <TableCell
                          className={`text-right text-sm ${c.direction === 'negative' ? 'text-red-400' : 'text-foreground'}`}
                        >
                          {c.direction === 'negative' ? '-' : ''}
                          {formatCurrency(Number(c.commission_amount ?? 0))}
                        </TableCell>
                        <TableCell />
                        <TableCell>
                          <span className="text-xs text-muted-foreground">{st.label}</span>
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    )
                  })}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
