'use client'

import { businessToday } from '@/lib/dates/business'
import { useEffect, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { COLOR, DosPaneles, EjeX, EjeY, Globo, Leyenda, Rejilla, puntoActivo } from './grafica'
import { CalendarDays, RefreshCw, Download } from 'lucide-react'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { downloadCSV } from '@/lib/filters/period'
import type { DailyFunnelRow } from '@/lib/ads/funnel'
import { sumDailyRows } from '@/lib/ads/funnel'
import { useTenant } from '@/lib/tenant-context'

const fmtNum = (n: number) => formatNumber(n)
const fmtEur = (n: number | null) => (n === null ? '—' : formatCurrency(n))
const fmtPct = (n: number | null) => formatPercent(n, 1)

// YYYY-MM-DD → DD/MM (etiqueta corta para los ejes y la tabla).
const shortDate = (d: string) => (d.length >= 10 ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : d)
// Fecha local → YYYY-MM-DD

const chartBox = 'dashboard-card p-5'

// Columnas de la tabla en el orden EXACTO pedido por el equipo de ads.
const COLS: { key: keyof DailyFunnelRow; label: string; fmt: (r: DailyFunnelRow) => string; hint?: string }[] = [
  { key: 'inversion', label: 'Inversión', fmt: (r) => fmtEur(r.inversion) },
  { key: 'cpm', label: 'CPM', fmt: (r) => fmtEur(r.cpm) },
  { key: 'impresiones', label: 'Impresiones', fmt: (r) => fmtNum(r.impresiones) },
  { key: 'alcance', label: 'Alcance', fmt: (r) => fmtNum(r.alcance) },
  { key: 'clicsSalientes', label: 'Clics salientes', fmt: (r) => fmtNum(r.clicsSalientes) },
  { key: 'ctr', label: 'CTR', fmt: (r) => fmtPct(r.ctr) },
  { key: 'cpc', label: 'CPC', fmt: (r) => fmtEur(r.cpc) },
  { key: 'visitas', label: 'Visitas a la página', fmt: (r) => fmtNum(r.visitas) },
  { key: 'pctCarga', label: '% clic → visita', fmt: (r) => fmtPct(r.pctCarga), hint: 'Visitas / clics salientes' },
  { key: 'costeVisita', label: 'Coste por visita', fmt: (r) => fmtEur(r.costeVisita) },
  {
    key: 'registros',
    label: 'Registros',
    fmt: (r) => fmtNum(r.registros),
    hint: 'Contactos únicos del CRM cruzados por UTM (misma unidad que el embudo de Ads)',
  },
  { key: 'costeRegistro', label: 'Coste por registro', fmt: (r) => fmtEur(r.costeRegistro) },
  { key: 'tasaRegistro', label: '% visita → lead', fmt: (r) => fmtPct(r.tasaRegistro), hint: 'Registros / visitas' },
  { key: 'agendas', label: 'Agendas', fmt: (r) => fmtNum(r.agendas) },
  { key: 'costeAgenda', label: 'Coste por agenda', fmt: (r) => fmtEur(r.costeAgenda) },
  {
    key: 'tasaConversionVSL',
    label: '% lead → agenda',
    fmt: (r) => fmtPct(r.tasaConversionVSL),
    hint: 'Agendas / registros',
  },
]

// from/to en formato YYYY-MM-DD (del filtro de periodo de la página). Si no hay periodo activo,
// el panel usa por defecto los últimos 30 días.
export function DailyMetricsPanel({ from, to }: { from?: string | null; to?: string | null }) {
  const tenant = useTenant()
  const [rows, setRows] = useState<DailyFunnelRow[]>([])
  const [loading, setLoading] = useState(true)
  const [campaign, setCampaign] = useState('')
  const [campaignInput, setCampaignInput] = useState('')
  const [paidOnly, setPaidOnly] = useState(true)

  // Rango efectivo: el de la página si hay periodo, si no los últimos 30 días.
  const [defFrom, defTo] = useMemo(() => {
    const now = new Date()
    const past = new Date()
    past.setDate(now.getDate() - 29)
    return [businessToday(past), businessToday(now)]
  }, [])
  const effFrom = from || defFrom
  const effTo = to || defTo

  useEffect(() => {
    let active = true
    setLoading(true)
    const params = new URLSearchParams({ from: effFrom, to: effTo, paidOnly: paidOnly ? '1' : '0' })
    if (campaign) params.set('campaign', campaign)
    ;(async () => {
      try {
        const res = await fetch(`/api/${tenant}/evergreen/meta/daily-funnel?${params.toString()}`)
        const json = await res.json()
        if (active) setRows(res.ok ? (json.rows ?? []) : [])
      } catch {
        if (active) setRows([])
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [effFrom, effTo, campaign, paidOnly, tenant])

  const total = useMemo(() => (rows.length ? sumDailyRows(rows) : null), [rows])
  const chartData = useMemo(() => rows.map((r) => ({ ...r, short: shortDate(r.date) })), [rows])
  // Diferencia de unidad: el CRM cuenta contactos únicos y Meta declara sus propios registros.
  // Se declara en pantalla cuando no cuadran; nunca se esconde ni se promedia una cifra con la otra.
  const noCuadranRegistros = !!total && total.registros !== total.registrosMeta

  const exportCSV = () => {
    const headers = ['Fecha', ...COLS.map((c) => c.label)]
    const body = rows.map((r) => [r.date, ...COLS.map((c) => c.fmt(r).replace('—', ''))])
    downloadCSV(`resumen-diario-ads_${effFrom}_a_${effTo}.csv`, headers, body)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-brand-400" /> Resumen diario de métricas
          </h2>
          <p className="text-2xs text-muted-foreground mt-0.5">
            Del {effFrom} al {effTo} · {paidOnly ? 'agendas de tráfico pago' : 'todas las agendas'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setCampaign(campaignInput.trim())
            }}
            className="flex items-center gap-1"
          >
            <input
              value={campaignInput}
              onChange={(e) => setCampaignInput(e.target.value)}
              placeholder="Contiene campaña (p. ej. VSL)"
              className="text-sm rounded-lg border border-border bg-muted px-3 py-1.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand-500 w-52"
            />
            <button
              type="submit"
              className="p-1.5 rounded-md bg-muted text-foreground hover:bg-muted"
              title="Filtrar"
              aria-label="Filtrar"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </form>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={paidOnly}
              onChange={(e) => setPaidOnly(e.target.checked)}
              className="accent-brand-500"
            />
            Solo tráfico pago
          </label>
          <button
            onClick={exportCSV}
            disabled={!rows.length}
            className="flex items-center gap-1 px-2 py-1.5 rounded-md text-xs bg-muted text-foreground hover:bg-muted disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {noCuadranRegistros && total && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          Los registros no cuadran: el CRM tiene {fmtNum(total.registros)} contactos únicos y Meta reporta{' '}
          {fmtNum(total.registrosMeta)} (diferencia de {fmtNum(Math.abs(total.registros - total.registrosMeta))}). El
          resumen diario usa los del CRM; si la brecha es grande, revisa los UTM.
        </div>
      )}

      {/* Gráficos diarios */}
      {chartData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* % visita → lead vs % lead → agenda (diario) */}
          <div className={chartBox}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Visita → lead y lead → agenda, por día</h3>
              <Leyenda
                items={[
                  { nombre: '% visita → lead', color: COLOR.marca },
                  { nombre: '% lead → agenda', color: COLOR.segunda },
                ]}
              />
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 8, bottom: 0, left: 0 }}>
                  <Rejilla />
                  <EjeX dataKey="short" interval="preserveStartEnd" />
                  <EjeY tickFormatter={(v) => `${v}%`} />
                  <Globo formato={fmtPct} />

                  <Line
                    dataKey="tasaRegistro"
                    name="% visita → lead"
                    stroke={COLOR.marca}
                    activeDot={puntoActivo(COLOR.marca)}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                  <Line
                    dataKey="tasaConversionVSL"
                    name="% lead → agenda"
                    stroke={COLOR.segunda}
                    activeDot={puntoActivo(COLOR.segunda)}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className={chartBox}>
            <h3 className="mb-4 text-sm font-semibold text-foreground">
              Agendas de tráfico de pago y su coste, por día
            </h3>
            <DosPaneles
              datos={chartData}
              eje="short"
              volumen={{ clave: 'agendas', nombre: 'Agendas', formato: fmtNum }}
              coste={{ clave: 'costeAgenda', nombre: 'Coste por agenda', formato: fmtEur }}
            />
          </div>
        </div>
      )}

      {/* Tabla por fecha */}
      <div className="dashboard-card overflow-x-auto max-h-[480px]">
        {loading ? (
          <Skeleton className="h-48" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-10 text-center">
            Sin datos diarios en este rango. Sincroniza el gasto diario de Meta para rellenar la tabla.
          </p>
        ) : (
          <table className="w-full text-sm whitespace-nowrap">
            <thead className="sticky top-0 z-10 bg-card">
              <tr className="border-b border-border text-left text-muted-foreground text-2xs uppercase">
                <th className="px-3 py-2.5 sticky left-0 bg-card/50">Fecha</th>
                {COLS.map((c) => (
                  <th key={c.label} className="px-3 py-2.5 text-right" title={c.hint}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date} className="border-b border-border/60 hover:bg-muted/30">
                  <td className="px-3 py-2 text-foreground sticky left-0 bg-card/50">{r.date}</td>
                  {COLS.map((c) => (
                    <td key={c.label} className="px-3 py-2 text-right text-foreground">
                      {c.fmt(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {total && (
              <tfoot>
                <tr className="border-t-2 border-border text-foreground font-semibold bg-card/60">
                  <td className="px-3 py-2.5 sticky left-0 bg-card/60">Total</td>
                  {COLS.map((c) => (
                    <td key={c.label} className="px-3 py-2.5 text-right">
                      {c.fmt(total)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
    </div>
  )
}
