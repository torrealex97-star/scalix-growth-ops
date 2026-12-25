'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Plus, Trash2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTenantId } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'

type Tramo = {
  id: string
  name: string
  threshold: number | string
  emoji: string | null
  reward: string | null
  sort_order: number
  is_active: boolean
}
type Metric = 'sales' | 'cash_collected'
type Period = 'month' | 'all'

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500'

export default function TramosSettingsPage() {
  const tenantId = useTenantId()
  const [tramos, setTramos] = useState<Tramo[]>([])
  const [metric, setMetric] = useState<Metric>('sales')
  const [period, setPeriod] = useState<Period>('month')
  const [loading, setLoading] = useState(true)
  const [savingCfg, setSavingCfg] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)

  // Nuevo tramo
  const [nName, setNName] = useState('')
  const [nThreshold, setNThreshold] = useState('')
  const [nEmoji, setNEmoji] = useState('')
  const [nReward, setNReward] = useState('')
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    const sb = createClient()
    const [tRes, cRes] = await Promise.all([
      sb.from('sales_tramos').select('*').eq('tenant_id', tenantId).order('threshold', { ascending: true }),
      sb.from('sales_tramos_config').select('metric, period').eq('id', 1).eq('tenant_id', tenantId).maybeSingle(),
    ])
    setFallo(tRes.error?.message ?? cRes.error?.message ?? null)
    setTramos((tRes.data as Tramo[]) ?? [])
    const cfg = cRes.data as { metric?: Metric; period?: Period } | null
    if (cfg?.metric) setMetric(cfg.metric)
    if (cfg?.period) setPeriod(cfg.period)
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    load()
  }, [load])

  const saveConfig = async (nextMetric: Metric, nextPeriod: Period) => {
    const antes = { metric, period }
    setMetric(nextMetric)
    setPeriod(nextPeriod)
    setSavingCfg(true)
    const sb = createClient()
    const { error } = await sb
      .from('sales_tramos_config')
      .upsert({ id: 1, tenant_id: tenantId, metric: nextMetric, period: nextPeriod })
    setSavingCfg(false)
    if (error) {
      toast.error('No se pudo guardar', { description: error.message })
      // La pantalla no puede enseñar algo que no se ha guardado.
      setMetric(antes.metric)
      setPeriod(antes.period)
      return
    }
    toast.success('Guardado')
  }

  const addTramo = async () => {
    const name = nName.trim()
    const threshold = parseFloat(nThreshold)
    if (!name) {
      toast.error('Ponle nombre al nivel')
      return
    }
    if (!Number.isFinite(threshold) || threshold <= 0) {
      toast.error('Indica con cuánto se llega')
      return
    }
    setAdding(true)
    const sb = createClient()
    const { data, error } = await sb
      .from('sales_tramos')
      .insert({
        name,
        threshold,
        emoji: nEmoji.trim() || null,
        reward: nReward.trim() || null,
        sort_order: tramos.length + 1,
        is_active: true,
        tenant_id: tenantId,
      })
      .select()
      .single()
    setAdding(false)
    if (error) {
      toast.error('No se pudo crear el nivel', { description: error.message })
      return
    }
    setTramos((prev) => [...prev, data as Tramo].sort((a, b) => Number(a.threshold) - Number(b.threshold)))
    setNName('')
    setNThreshold('')
    setNEmoji('')
    setNReward('')
    toast.success('Nivel creado')
  }

  const deleteTramo = async (id: string) => {
    if (!window.confirm('¿Borrar este nivel?')) return
    const sb = createClient()
    const { error } = await sb.from('sales_tramos').delete().eq('id', id).eq('tenant_id', tenantId)
    if (error) {
      toast.error('No se pudo borrar', { description: error.message })
      return
    }
    setTramos((prev) => prev.filter((t) => t.id !== id))
  }

  const unit = metric === 'cash_collected' ? '€' : 'ventas'

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Niveles del equipo</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Lo que cada uno desbloquea en su dashboard al llegar a una cifra
        </p>
      </div>

      {fallo && (
        <div className="rounded-lg border border-border p-4 text-sm" role="alert">
          No se han podido cargar los niveles. <span className="text-muted-foreground">{fallo}</span>{' '}
          <button type="button" onClick={() => void load()} className="text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      )}

      {/* Configuración global */}
      <div className="dashboard-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-foreground">Cómo se mide</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Qué cuenta</label>
            <select
              value={metric}
              onChange={(e) => {
                void saveConfig(e.target.value as Metric, period)
              }}
              className={cls}
              disabled={savingCfg}
            >
              <option value="sales">Número de ventas (las reservas no cuentan)</option>
              <option value="cash_collected">Dinero cobrado (€)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Periodo</label>
            <select
              value={period}
              onChange={(e) => {
                void saveConfig(metric, e.target.value as Period)
              }}
              className={cls}
              disabled={savingCfg}
            >
              <option value="month">Cada mes empieza de cero</option>
              <option value="all">Todo lo acumulado</option>
            </select>
          </div>
        </div>
      </div>

      {/* Lista de tramos */}
      <div className="dashboard-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-foreground">Niveles</h2>
        {loading ? (
          <Skeleton className="h-20 bg-muted/50" />
        ) : tramos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay niveles. Crea el primero aquí debajo.</p>
        ) : (
          <div className="space-y-2">
            {tramos.map((t, i) => (
              <div key={t.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
                <span className="text-xl w-8 text-center">{t.emoji || '🎯'}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground font-medium truncate">{t.name}</p>
                  {t.reward && <p className="text-xs text-muted-foreground truncate">{t.reward}</p>}
                </div>
                <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
                  {metric === 'cash_collected'
                    ? `${formatNumber(Number(t.threshold))} €`
                    : `${formatNumber(Number(t.threshold))} ventas`}
                </span>
                <span className="text-xs text-muted-foreground w-6 text-center">#{i + 1}</span>
                <button
                  type="button"
                  aria-label={`Borrar ${t.name}`}
                  onClick={() => deleteTramo(t.id)}
                  className="text-muted-foreground hover:text-red-400 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Nuevo tramo */}
        <div className="border-t border-border pt-4 grid grid-cols-1 sm:grid-cols-[auto_1fr_140px] gap-2 items-end">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Emoji</label>
            <input
              value={nEmoji}
              onChange={(e) => setNEmoji(e.target.value)}
              placeholder="🏆"
              className={`${cls} w-16 text-center`}
              maxLength={4}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Nombre del nivel</label>
            <input value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Nivel Oro" className={cls} />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Se llega con ({unit})</label>
            <input
              value={nThreshold}
              onChange={(e) => setNThreshold(e.target.value)}
              type="number"
              min={1}
              placeholder={metric === 'cash_collected' ? '10000' : '10'}
              className={cls}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className="text-xs text-muted-foreground">Premio (opcional)</label>
            <input
              value={nReward}
              onChange={(e) => setNReward(e.target.value)}
              placeholder="Bonus, premio, reconocimiento…"
              className={cls}
            />
          </div>
          <Button onClick={addTramo} disabled={adding} className="sm:col-span-1">
            {adding ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Plus className="w-4 h-4 mr-1" /> Añadir
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
