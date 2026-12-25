'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chips } from '@/components/cobros/tabla'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/client'
import { formatCurrency, formatDate } from '@/lib/utils'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { TablaLista } from '@/components/ui/tabla-movil'

type StatusKey = 'pendiente' | 'contactado' | 'recuperado' | 'incobrable'

type DelinquentRow = {
  id: string
  order_reference: string
  customer_name: string | null
  customer_email: string | null
  product_name: string | null
  order_value: number | null
  debt_amount: number | null
  overdue_days: number | null
  overdue_since: string | null
  status: StatusKey
  notes: string | null
  last_synced_at: string
}

type TabKey = StatusKey | 'todas'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'pendiente', label: 'Pendientes' },
  { key: 'contactado', label: 'Contactados' },
  { key: 'recuperado', label: 'Recuperados' },
  { key: 'incobrable', label: 'Incobrables' },
  { key: 'todas', label: 'Todas' },
]

const STATUS_BADGE: Record<StatusKey, string> = {
  pendiente: 'bg-red-500/20 text-red-400 border-red-500/30',
  contactado: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  recuperado: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  incobrable: 'bg-muted/50 text-muted-foreground border-border/30',
}

export function SequraMorosidadView() {
  const tenantId = useTenantId()
  const tenant = useTenant()
  const [rows, setRows] = useState<DelinquentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [tab, setTab] = useState<TabKey>('pendiente')
  const [q, setQ] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  // Estable entre renders; lo comparten el efecto y el botón de re-sync.
  const load = useCallback(async () => {
    setLoading(true)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('sequra_delinquent_customers')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('overdue_days', { ascending: false })
    if (error) {
      toast.error('Error al cargar morosos', { description: error.message })
      setRows([])
    } else {
      setRows((data as DelinquentRow[]) || [])
    }
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    load()
  }, [load])

  const lastSyncedAt = useMemo(
    () => rows.reduce<string | null>((max, r) => (!max || r.last_synced_at > max ? r.last_synced_at : max), null),
    [rows]
  )

  const visibleRows = useMemo(() => {
    const base = tab === 'todas' ? rows : rows.filter((r) => r.status === tab)
    const nq = normalizeText(q.trim())
    if (!nq) return base
    return base.filter(
      (r) =>
        normalizeText(r.customer_name || '').includes(nq) ||
        normalizeText(r.customer_email || '').includes(nq) ||
        normalizeText(r.order_reference || '').includes(nq)
    )
  }, [rows, tab, q])

  const pendiente = rows.filter((r) => r.status === 'pendiente').reduce((t, r) => t + (r.debt_amount || 0), 0)

  const runSync = async () => {
    setSyncing(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/cron/sequra-morosos`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        toast.error('No se pudo sincronizar con sequra', { description: data.error })
        return
      }
      toast.success(
        `Sincronizado: ${data.delinquentFound} morosos activos (${data.checked} pedidos revisados, ${data.recovered} recuperados)`
      )
      await load()
    } catch (err) {
      toast.error('Error de red', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setSyncing(false)
    }
  }

  const updateRow = async (id: string, fields: { status?: StatusKey; notes?: string }) => {
    setBusyId(id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/sequra-morosos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        toast.error('No se pudo actualizar', { description: data.error })
        return
      }
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...fields } : r)))
    } catch (err) {
      toast.error('Error de red', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-brand-400" /> seQura
          </h2>
          <p className="text-muted-foreground text-xs mt-1">
            Clientes con cuotas de seQura vencidas
            {pendiente > 0 && (
              <>
                {' '}
                · <span className="font-medium text-foreground">{formatCurrency(pendiente)}</span> sin recuperar
              </>
            )}
          </p>
        </div>
        <div className="text-right shrink-0">
          <button
            onClick={runSync}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-3 py-2 rounded text-sm bg-brand-600/20 text-brand-400 border border-brand-600/30 hover:bg-brand-600/30 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Sincronizando…' : 'Actualizar ahora'}
          </button>
          {lastSyncedAt && (
            <p className="text-xs text-muted-foreground mt-1.5">Última sincronización: {formatDate(lastSyncedAt)}</p>
          )}
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Chips
              etiqueta="Estado del seguimiento"
              valor={tab}
              onCambio={setTab}
              opciones={TABS.map((t) => ({
                ...t,
                n: t.key === 'todas' ? rows.length : rows.filter((r) => r.status === t.key).length,
              }))}
            />
            <SearchBox value={q} onChange={setQ} placeholder="Cliente, email o pedido…" className="w-full sm:w-64" />
          </div>

          {visibleRows.length === 0 ? (
            <div className="bg-card/50 border border-border rounded-lg p-10 text-center">
              <p className="text-muted-foreground text-sm">Sin morosos en esta vista</p>
            </div>
          ) : (
            <div className="bg-card/50 border border-border rounded-lg overflow-x-auto">
              <TablaLista className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase tracking-wide">
                    <th className="px-4 py-3 font-medium">Cliente</th>
                    <th className="px-4 py-3 font-medium">Producto</th>
                    <th className="px-4 py-3 font-medium">Vencido desde</th>
                    <th className="px-4 py-3 font-medium">Días de mora</th>
                    <th className="px-4 py-3 font-medium">Deuda</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 font-medium">Notas</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const isBusy = busyId === row.id
                    return (
                      <tr key={row.id} className="border-b border-border/70 last:border-0 hover:bg-card/70 align-top">
                        <td className="px-4 py-3">
                          <p className="text-foreground">{row.customer_name || '—'}</p>
                          <p className="text-xs text-muted-foreground">{row.customer_email || '—'}</p>
                          <p className="text-xs text-muted-foreground">{row.order_reference}</p>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground text-xs">{row.product_name || '—'}</td>
                        <td className="px-4 py-3 text-orange-400">{formatDate(row.overdue_since)}</td>
                        <td className="px-4 py-3 text-foreground">{row.overdue_days ?? '—'}</td>
                        <td className="px-4 py-3 text-foreground font-medium">{formatCurrency(row.debt_amount)}</td>
                        <td className="px-4 py-3">
                          <select
                            value={row.status}
                            disabled={isBusy}
                            onChange={(e) => updateRow(row.id, { status: e.target.value as StatusKey })}
                            className={`text-3xs font-semibold px-2 py-1 rounded border disabled:opacity-50 ${STATUS_BADGE[row.status]}`}
                          >
                            {TABS.filter((t) => t.key !== 'todas').map((t) => (
                              <option key={t.key} value={t.key} className="bg-card text-foreground">
                                {t.label.toUpperCase()}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            defaultValue={row.notes ?? ''}
                            disabled={isBusy}
                            onBlur={(e) => {
                              if (e.target.value !== (row.notes ?? '')) updateRow(row.id, { notes: e.target.value })
                            }}
                            placeholder="Añadir nota..."
                            className="w-48 bg-transparent border border-border rounded px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground disabled:opacity-50"
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </TablaLista>
            </div>
          )}
        </>
      )}
    </div>
  )
}
