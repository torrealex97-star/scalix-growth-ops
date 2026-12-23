'use client'

import { useEffect, useMemo, useState } from 'react'
import { Users, Activity, FileText, Target, MousePointerClick, LogOut, Globe2, MonitorSmartphone } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { addDaysYmd, businessToday } from '@/lib/dates/business'
import { KPICard } from '@/components/os/DashboardKPICard'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { DEFAULT_PERIOD, getPeriodRange, toDateInputValue, type PeriodPreset } from '@/lib/filters/period'
import { pctDelta } from '@/lib/analytics'
import { formatNumber, formatPercent } from '@/lib/utils'
import type { FilaConteo, ResumenTrafico } from '@/lib/analytics/trafico-web'

type Respuesta = {
  actual: ResumenTrafico
  anterior: ResumenTrafico
  truncated: boolean
  periodo: { from: string; to: string; prevFrom: string; prevTo: string }
}

function deltaProps(curr: number | null, prev: number | null, invertir = false) {
  if (curr === null || prev === null) return {}
  const d = pctDelta(curr, prev)
  if (d === null) return {}
  const delta = Math.round(d * 10) / 10
  const sube = delta > 0
  const baja = delta < 0
  return {
    delta,
    deltaType: sube ? ('up' as const) : baja ? ('down' as const) : ('neutral' as const),
    deltaSentiment: invertir
      ? sube
        ? ('negative' as const)
        : baja
          ? ('positive' as const)
          : ('neutral' as const)
      : sube
        ? ('positive' as const)
        : baja
          ? ('negative' as const)
          : ('neutral' as const),
  }
}

function TopLista({
  titulo,
  filas,
  vacio,
  icono: Icono,
}: {
  titulo: string
  filas: FilaConteo[]
  vacio: string
  icono: React.ElementType
}) {
  return (
    <div className="dashboard-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icono className="h-4 w-4 text-brand-400" aria-hidden /> {titulo}
      </h3>
      {filas.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{vacio}</p>
      ) : (
        <ul className="space-y-3">
          {filas.map((f) => (
            <li key={f.clave} className="text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="max-w-[70%] truncate text-foreground" title={f.clave}>
                  {f.clave}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {formatNumber(f.visitantes)} <span className="text-xs">· {formatPercent(f.porcentaje, 0)}</span>
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full rounded-full bg-brand-500/80"
                  style={{ width: `${Math.max(2, Math.min(100, f.porcentaje))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function TraficoWebPage() {
  const tenant = useTenant()
  const [preset, setPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [data, setData] = useState<Respuesta | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const range = useMemo(() => getPeriodRange(preset, customFrom, customTo), [preset, customFrom, customTo])
  const hoy = businessToday()
  const todoElPeriodo = preset === 'all'
  const desde = todoElPeriodo ? addDaysYmd(hoy, -364) : range.from ? toDateInputValue(range.from) : ''
  const hasta = todoElPeriodo ? hoy : range.to ? toDateInputValue(range.to) : ''

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    const qs = new URLSearchParams()
    if (desde) qs.set('from', desde)
    if (hasta) qs.set('to', hasta)
    fetch(`/api/${tenant}/evergreen/trafico-web?${qs}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(body?.error ?? 'No se pudo cargar el tráfico')
        setData(body as Respuesta)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setData(null)
        setError(e instanceof Error ? e.message : 'No se pudo cargar el tráfico')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [tenant, desde, hasta])

  const a = data?.actual
  const p = data?.anterior
  const comparar = data ? `vs ${data.periodo.prevFrom} – ${data.periodo.prevTo}` : undefined

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <Globe2 className="h-5 w-5 text-brand-400" /> Tráfico web
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Analítica propia sin cookies de terceros: visitantes, sesiones, fuentes, páginas y conversión. La fuente de
            cada persona es la de su primera visita del periodo; los bots se excluyen y se cuentan aparte.
          </p>
        </div>
        {data && (
          <p className="text-xs text-muted-foreground">
            Periodo: {data.periodo.from} → {data.periodo.to}
          </p>
        )}
      </div>

      <PeriodFilterBar
        preset={preset}
        onPresetChange={setPreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        onClear={() => {
          setPreset(DEFAULT_PERIOD)
          setCustomFrom('')
          setCustomTo('')
        }}
        hasActiveFilters={preset !== DEFAULT_PERIOD}
      />

      {todoElPeriodo && (
        <p className="text-xs text-muted-foreground">
          «Todo el periodo» muestra los últimos 12 meses ({desde} – {hasta}).
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-400">
          {error}
        </div>
      )}
      {data?.truncated && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-400">
          Hay más eventos de los que se pueden leer de una vez: las cifras pueden quedarse cortas. Acota el periodo.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <KPICard
          title="Visitantes únicos"
          value={a ? formatNumber(a.visitantes) : '—'}
          icon={Users}
          loading={loading}
          compareLabel={comparar}
          {...deltaProps(a?.visitantes ?? null, p?.visitantes ?? null)}
        />
        <KPICard
          title="Sesiones"
          value={a ? formatNumber(a.sesiones) : '—'}
          icon={Activity}
          loading={loading}
          compareLabel={comparar}
          {...deltaProps(a?.sesiones ?? null, p?.sesiones ?? null)}
        />
        <KPICard
          title="Páginas vistas"
          value={a ? formatNumber(a.paginasVistas) : '—'}
          icon={FileText}
          loading={loading}
          compareLabel={comparar}
          {...deltaProps(a?.paginasVistas ?? null, p?.paginasVistas ?? null)}
        />
        <KPICard
          title="Páginas por sesión"
          value={a?.paginasPorSesion == null ? '—' : formatNumber(a.paginasPorSesion, { maximumFractionDigits: 2 })}
          icon={MousePointerClick}
          loading={loading}
          description="Media de páginas vistas dentro de cada sesión"
          {...deltaProps(a?.paginasPorSesion ?? null, p?.paginasPorSesion ?? null)}
        />
        <KPICard
          title="Rebote"
          value={a?.tasaRebote == null ? '—' : formatPercent(a.tasaRebote, 1)}
          icon={LogOut}
          loading={loading}
          description="Sesiones con una sola página vista"
          {...deltaProps(a?.tasaRebote ?? null, p?.tasaRebote ?? null, true)}
        />
        <KPICard
          title="Conversión a lead"
          value={a?.conversion == null ? '—' : formatPercent(a.conversion, 1)}
          icon={Target}
          loading={loading}
          description="Leads / visitantes únicos del periodo"
          {...deltaProps(a?.conversion ?? null, p?.conversion ?? null)}
        />
      </div>

      {!loading && !error && a && a.visitantes === 0 ? (
        <div className="dashboard-card p-5">
          <p className="py-8 text-center text-sm text-muted-foreground">
            Sin visitas registradas en este periodo. Si acabas de instalar el script de tracking, espera a las primeras
            visitas.
          </p>
        </div>
      ) : (
        <>
          <div className="dashboard-card overflow-x-auto p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
              <FileText className="h-4 w-4 text-brand-400" aria-hidden /> Páginas más visitadas
            </h3>
            {(a?.topPaginas?.length ?? 0) === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {loading ? 'Cargando…' : 'Sin páginas todavía.'}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="table-truncate-col py-2 pr-3 font-medium">Página</th>
                    <th className="py-2 pr-3 text-right font-medium">Visitantes</th>
                    <th className="py-2 pr-3 text-right font-medium">% del total</th>
                    <th className="hidden py-2 pr-3 text-right font-medium sm-table-cell">Leads</th>
                    <th className="hidden py-2 text-right font-medium sm-table-cell">Formularios</th>
                  </tr>
                </thead>
                <tbody>
                  {a?.topPaginas.map((fila) => (
                    <tr key={fila.clave} className="border-b border-border/50 last:border-0">
                      <td className="table-truncate-col py-2.5 pr-3 text-foreground">
                        <span className="block truncate" title={fila.clave}>
                          {fila.clave}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                        {formatNumber(fila.visitantes)}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                        {formatPercent(fila.porcentaje, 0)}
                      </td>
                      <td className="hidden py-2.5 pr-3 text-right tabular-nums text-foreground sm-table-cell">
                        {formatNumber(fila.leads)}
                      </td>
                      <td className="hidden py-2.5 text-right tabular-nums text-foreground sm-table-cell">
                        {formatNumber(fila.formularios)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <TopLista
              titulo="Fuentes de tráfico"
              icono={Globe2}
              filas={a?.topFuentes ?? []}
              vacio={loading ? 'Cargando…' : 'Sin fuentes todavía.'}
            />
            <TopLista
              titulo="Dispositivos"
              icono={MonitorSmartphone}
              filas={a?.topDispositivos ?? []}
              vacio={loading ? 'Cargando…' : 'Sin datos de dispositivo todavía (solo eventos nuevos).'}
            />
            <TopLista
              titulo="Países"
              icono={Globe2}
              filas={a?.topPaises ?? []}
              vacio={loading ? 'Cargando…' : 'Sin datos de país todavía (solo eventos nuevos).'}
            />
          </div>
        </>
      )}
      {!loading && !error && a && a.bots > 0 && (
        <p className="text-xs text-muted-foreground">
          {formatNumber(a.bots)}{' '}
          {a.bots === 1 ? 'visitante detectado como bot excluido' : 'visitantes detectados como bots excluidos'} de las
          cifras.
        </p>
      )}
    </div>
  )
}
