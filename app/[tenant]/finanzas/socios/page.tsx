'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { sinDecimales } from '@/components/cobros/tabla'
import { lastNMonths, monthLabel } from '@/lib/analytics'
import { cn, formatCurrency, formatPercent } from '@/lib/utils'
import { useSesion, useTenant } from '@/lib/tenant-context'
import Link from 'next/link'

type RepartoSocio = { id: string; name: string; profitPercent: number; amount: number }
type RepartoCompleto = { ym: string; preTaxProfit: number; totalPercent: number; socios: RepartoSocio[] }
type RepartoPropio = { ym: string; socios: RepartoSocio[] }

function nowYm() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Ganancias REALES de los socios: % fijo sobre el Pre-Tax Profit del periodo (lib/finance/pnl.ts),
// NO una comisión de venta (docs/MONEY.md D9). El endpoint decide qué se ve: dirección ve el
// reparto completo con el beneficio total; un socio sin rol de dirección (vinculado por
// partners.user_id) ve SOLO su propia fila, nunca el beneficio total de la empresa ni el reparto
// de los demás.
export default function SociosGananciasPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const puedeGestionar = sesion?.rol === 'admin' || sesion?.rol === 'director'
  const [ym, setYm] = useState(nowYm())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<RepartoCompleto | RepartoPropio | null>(null)

  const monthOptions = useMemo(() => lastNMonths(12, nowYm()).reverse(), [])

  useEffect(() => {
    let mounted = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(`/api/${tenant}/evergreen/finanzas/socios?ym=${ym}`)
        const d = await res.json().catch(() => ({}))
        if (!mounted) return
        if (!res.ok) {
          setError(d?.error || 'No se pudo cargar el reparto de socios')
          setData(null)
          return
        }
        setData(d)
      } catch {
        if (mounted) setError('No hay conexión con el servidor. Recarga la página.')
      } finally {
        if (mounted) setLoading(false)
      }
    }
    load()
    return () => {
      mounted = false
    }
  }, [tenant, ym])

  const esRepartoCompleto = (d: RepartoCompleto | RepartoPropio | null): d is RepartoCompleto =>
    !!d && 'preTaxProfit' in d

  return (
    <div className="dashboard-surface space-y-5 max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Socios</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Cuánto toca a cada socio del beneficio del mes. No son comisiones de venta.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {puedeGestionar && (
            <Link
              href={`/${tenant}/settings/socios`}
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-sm text-foreground transition-colors hover:border-brand-500/60"
            >
              Gestionar socios
            </Link>
          )}
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Mes</span>
            <select
              value={ym}
              onChange={(e) => setYm(e.target.value)}
              className="bg-card border border-border rounded-lg px-3 py-1.5 text-foreground focus:outline-none focus:border-brand-500"
            >
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {loading ? (
        <div className="dashboard-card p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-8 bg-muted rounded" style={{ width: `${50 + (i % 3) * 15}%` }} />
          ))}
        </div>
      ) : error ? (
        <div className="dashboard-card p-6 text-sm text-red-400">{error}</div>
      ) : !data || data.socios.length === 0 ? (
        <div className="dashboard-card p-6 text-sm text-muted-foreground">
          No hay socios activos configurados. Añádelos con «Gestionar socios».
        </div>
      ) : (
        <>
          <section className="dashboard-card p-5">
            {esRepartoCompleto(data) && (
              <div className="mb-6">
                <h2 className="text-sm font-semibold">Beneficio de {monthLabel(data.ym)}</h2>
                <p
                  className={cn(
                    'mt-2 text-3xl font-bold tracking-tight tabular-nums',
                    data.preTaxProfit < 0 && 'text-red-400'
                  )}
                >
                  {sinDecimales(data.preTaxProfit)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Antes de impuestos, ya sin gastos ni comisiones. Repartido: {formatPercent(data.totalPercent, 0)}
                  {data.totalPercent < 100 && `, queda en la empresa el ${formatPercent(100 - data.totalPercent, 0)}`}
                  {data.totalPercent > 100 && (
                    <span className="text-red-400"> — pasa del 100%, revisa Configuración → Socios</span>
                  )}
                </p>
              </div>
            )}
            <ul className="space-y-4">
              {data.socios.map((s) => (
                <li key={s.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">
                      {s.name}{' '}
                      <span className="text-muted-foreground">
                        · {formatPercent(s.profitPercent, s.profitPercent % 1 ? 2 : 0)}
                      </span>
                    </span>
                    <span className={cn('font-semibold tabular-nums', s.amount < 0 && 'text-red-400')}>
                      {formatCurrency(s.amount)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-foreground/[0.07]" aria-hidden>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500/55 to-brand-500"
                      style={{ width: `${Math.min(100, Math.max(0, s.profitPercent))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {!esRepartoCompleto(data) && (
            <p className="text-xs text-muted-foreground">
              Ves solo tu propia parte. El beneficio total y el reparto de otros socios lo ve dirección en esta misma
              pantalla.
            </p>
          )}
        </>
      )}
    </div>
  )
}
