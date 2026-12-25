'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import { ClipboardCopy } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate } from '@/lib/utils'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { sinDecimales } from '@/components/cobros/tabla'
import { TablaFacturas, nombreCategoria, type Factura } from '@/components/finanzas/TablaFacturas'
import { useTenantId } from '@/lib/tenant-context'
import { PRESETS_MESES, enRangoMeses, rangoDeMeses, type PresetMeses } from '@/lib/commissions/facturas-meses'

function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function FacturasPage() {
  const tenantId = useTenantId()
  const [items, setItems] = useState<Factura[]>([])
  const [loading, setLoading] = useState(true)
  const hoyYm = currentMonth()
  const [preset, setPreset] = useState<PresetMeses>('mes')
  const [desde, setDesde] = useState(hoyYm)
  const [hasta, setHasta] = useState(hoyYm)
  const rango = rangoDeMeses(preset, hoyYm, desde, hasta)
  const [q, setQ] = useState('')
  const [fallo, setFallo] = useState<string | null>(null)

  // Estable entre renders; solo cambia si cambia la subcuenta.
  const load = useCallback(async () => {
    setLoading(true)
    const supabase = createClient()
    const { data, error } = await leerTodas(() =>
      supabase
        .from('expenses')
        .select('*')
        .eq('tenant_id', tenantId)
        .not('invoice_url', 'is', null)
        .order('expense_date', { ascending: false })
        .order('id')
    )
    // Un fallo de lectura no es «no hay facturas»: se dice y no se pinta la lista a cero.
    setFallo(error ? error.message : null)
    setItems((data as Factura[]) || [])
    setLoading(false)
  }, [tenantId])
  useEffect(() => {
    load()
  }, [load])

  const monthItems = useMemo(
    () => items.filter((e) => e.expense_date && enRangoMeses(e.expense_date.slice(0, 7), rango)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, rango.desde, rango.hasta]
  )

  const totals = useMemo(() => {
    const count = monthItems.length
    const total = monthItems.reduce((sum, e) => sum + Number(e.amount || 0), 0)
    const porCategoria = new Map<string, number>()
    for (const e of monthItems)
      porCategoria.set(e.category, (porCategoria.get(e.category) || 0) + Number(e.amount || 0))
    return {
      count,
      total,
      categorias: [...porCategoria.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]),
    }
  }, [monthItems])

  const visible = useMemo(() => {
    const nq = normalizeText(q.trim())
    if (!nq) return monthItems
    return monthItems.filter(
      (e) =>
        normalizeText(e.concept || '').includes(nq) ||
        normalizeText(e.counterparty || '').includes(nq) ||
        normalizeText(nombreCategoria(e.category)).includes(nq)
    )
  }, [monthItems, q])

  const copyList = async () => {
    if (monthItems.length === 0) {
      toast.error('No hay facturas en este rango de meses para copiar')
      return
    }
    const lines = monthItems.map(
      (e) =>
        `${e.expense_date ? formatDate(e.expense_date) : 'Sin fecha'} - ${e.concept} - ${e.counterparty || 'Sin proveedor'} - ${formatCurrency(Number(e.amount || 0))}`
    )
    const text = lines.join('\n')
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Listado copiado al portapapeles')
    } catch (err) {
      toast.error('No se pudo copiar el listado', { description: err instanceof Error ? err.message : undefined })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Facturas</h1>
          <p className="text-muted-foreground text-sm mt-1">Las facturas de tus gastos, listas para la gestoría</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Buscar factura..." className="w-56" />
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as PresetMeses)}
            className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground"
          >
            {PRESETS_MESES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          {preset === 'rango' &&
            (
              [
                [rango.desde, setDesde],
                [rango.hasta, setHasta],
              ] as const
            ).map(([valor, set], i) => (
              <input
                key={i}
                type="month"
                value={valor}
                onChange={(e) => {
                  setDesde(rango.desde)
                  setHasta(rango.hasta)
                  set(e.target.value)
                  setPreset('rango')
                }}
                className="bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:border-brand-500"
              />
            ))}
          <button
            onClick={copyList}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm bg-muted border border-border text-foreground hover:border-brand-500"
          >
            <ClipboardCopy className="w-4 h-4 text-brand-400" /> Copiar listado
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se han podido cargar las facturas.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={load} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {totals.count > 0 && (
            <section className="dashboard-card grid gap-5 p-5 sm:grid-cols-[auto_1fr] sm:gap-10" aria-label="Total">
              <div>
                <h2 className="text-sm font-semibold">Total del periodo</h2>
                <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">{sinDecimales(totals.total)}</p>
                <p className="text-xs text-muted-foreground">
                  {totals.count === 1 ? '1 factura' : `${totals.count} facturas`}
                </p>
              </div>
              <ul className="space-y-2.5 self-center text-sm">
                {totals.categorias.map(([c, n]) => (
                  <li key={c} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-3">
                    <span className="truncate text-muted-foreground">{nombreCategoria(c)}</span>
                    <span className="h-2 rounded-full bg-foreground/[0.07]" aria-hidden>
                      <span
                        className="block h-full rounded-full bg-gradient-to-r from-brand-500/55 to-brand-500"
                        style={{ width: `${(n / totals.categorias[0][1]) * 100}%` }}
                      />
                    </span>
                    <span className="text-right tabular-nums">{sinDecimales(n)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <TablaFacturas
            facturas={visible}
            vacio={
              monthItems.length === 0 ? 'No hay facturas en este periodo' : 'Ninguna factura coincide con la búsqueda'
            }
          />
        </>
      )}
    </div>
  )
}
