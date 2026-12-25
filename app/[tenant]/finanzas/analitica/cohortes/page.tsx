'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { useTenantId } from '@/lib/tenant-context'
import { leerTodas } from '@/lib/supabase/paginate'
import { createClient } from '@/lib/supabase/client'
import { cuentaComoVenta, monthLabel } from '@/lib/analytics'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { sinDecimales } from '@/components/cobros/tabla'
import { formatCurrency, formatPercent } from '@/lib/utils'
import {
  buildCohorts,
  COHORT_WINDOWS,
  type CohortRow,
  type CohortSaleRow,
  type CohortCollectionRow,
} from '@/lib/finance/cohortes'

type SaleRow = CohortSaleRow & { payment_plans?: unknown }
type CollectionRow = CohortCollectionRow

const WINDOWS = COHORT_WINDOWS

export default function CohortsPage() {
  const tenantId = useTenantId()
  const [loading, setLoading] = useState(true)
  const [sales, setSales] = useState<SaleRow[]>([])
  const [collections, setCollections] = useState<CollectionRow[]>([])
  const [fuentesEnError, setFuentesEnError] = useState<string[]>([])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      const supabase = createClient()
      const [salesRes, collRes] = await Promise.all([
        leerTodas(() =>
          supabase
            .from('sales')
            // reservation_completed_at + payment_plans(method): sin ellos una reserva abierta es
            // indistinguible de una venta y vuelve a contarse como facturación (MONEY D8, F03).
            .select('id, sale_date, gross_amount, status, contact_id, reservation_completed_at, payment_plans(method)')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        leerTodas(() =>
          supabase
            .from('collections')
            .select('sale_id, gross_amount, collected_at, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
      ])
      if (!mounted) return
      // Un fallo de lectura NO es "esa fuente a cero": cohortes con ventas o cobros parciales
      // pintarían retenciones falsas. Se declara el estado ilegible y la UI avisa.
      if (salesRes.error || collRes.error) {
        setFuentesEnError([salesRes.error && 'ventas', collRes.error && 'cobros'].filter(Boolean) as string[])
        setSales([])
        setCollections([])
        setLoading(false)
        return
      }
      setFuentesEnError([])
      // El embed de payment_plans llega anidado: se aplana aquí para que el predicado de venta
      // (cuentaComoVenta) pueda ver si la fila es una reserva todavía abierta.
      setSales(((salesRes.data || []) as SaleRow[]).map((v) => ({ ...v, payment_plan_method: metodoDePlan(v) })))
      setCollections(collRes.data || [])
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenantId])

  const cohorts = useMemo(() => buildCohorts(sales, collections).slice(0, 12), [sales, collections])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Cohortes</h1>
        <p className="text-muted-foreground text-sm mt-1">
          De lo que vendiste cada mes, cuánto habías cobrado a los 30, 60, 90 y 180 días
        </p>
      </div>

      <div className="dashboard-card overflow-hidden">
        {fuentesEnError.length > 0 ? (
          <p className="text-sm text-red-400 py-6" role="alert">
            No se pudieron leer: {fuentesEnError.join(', ')}. Las cohortes NO se muestran porque estarían incompletas.
            Recarga cuando la fuente vuelva a responder.
          </p>
        ) : loading ? (
          <div className="p-5 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 bg-muted rounded" />
            ))}
          </div>
        ) : cohorts.length === 0 ? (
          <p className="text-sm text-muted-foreground py-10 text-center">Sin datos todavía</p>
        ) : (
          <div className="overflow-x-auto">
            <table data-fija className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-xs uppercase tracking-wider">
                  <th className="text-left px-4 py-3">Vendido en</th>
                  <th className="text-right px-4 py-3">Importe</th>
                  <th className="text-right px-4 py-3">Clientes</th>
                  {WINDOWS.map((w) => (
                    <th key={w} className="text-left px-1.5 py-3">
                      A los {w} días
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohorts.map((row) => (
                  <tr key={row.ym} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3 text-foreground font-medium capitalize">{monthLabel(row.ym)}</td>
                    <td className="px-4 py-3 text-right text-foreground">{formatCurrency(row.contracted)}</td>
                    <td className="px-4 py-3 text-right text-muted-foreground">{row.clients}</td>
                    {WINDOWS.map((w) => {
                      const collected = row.collectedAt[w]
                      const pct = row.contracted ? (collected / row.contracted) * 100 : 0
                      return (
                        <td key={w} className="p-1.5">
                          {row.mature[w] && row.contracted ? (
                            <div
                              className="rounded-md px-3 py-2"
                              style={{
                                background: `hsl(var(--brand-500) / ${(0.06 + Math.min(pct, 100) * 0.0062).toFixed(3)})`,
                              }}
                            >
                              <div className="font-semibold tabular-nums text-foreground">{formatPercent(pct, 0)}</div>
                              <div className="text-xs tabular-nums text-foreground/75">{sinDecimales(collected)}</div>
                            </div>
                          ) : (
                            <div className="px-3 py-2 text-muted-foreground" title="Todavía no han pasado esos días">
                              —
                            </div>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground max-w-3xl">
        Cuanto más azul, antes cobras. Cuenta los cobros apuntados en la app y enlazados a su venta; cada casilla
        aparece cuando han pasado los días desde el final de ese mes. Mide velocidad de cobro, no cuántos clientes se
        quedan.
      </p>
    </div>
  )
}
