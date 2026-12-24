'use client'

import { KPICard } from '@/components/os/DashboardKPICard'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { COLOR, EjeX, EjeY, Globo, Leyenda, Rejilla, puntoActivo } from '@/components/os/grafica'
import { Loader2 } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber, formatPercent } from '@/lib/utils'
import type { Analytics } from '@/lib/forms/analytics'

const BRAND = 'hsl(var(--brand-500))'
const BRAND_SOFT = 'hsl(var(--brand-500) / 0.35)'
const sel = 'rounded-md border border-border bg-card px-2 py-1.5 text-sm text-foreground'
const dur = (ms: number | null) =>
  ms === null
    ? '—'
    : ms < 60_000
      ? `${Math.round(ms / 1000)} s`
      : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="min-w-0 dashboard-card p-5">
    <h3 className="mb-4 text-sm font-semibold text-foreground">{title}</h3>
    {children}
  </section>
)
const Empty = () => <p className="py-6 text-center text-sm text-muted-foreground">Sin datos todavía</p>

function HBars({
  data,
  formato = formatNumber,
}: {
  data: { label: string; count: number }[]
  formato?: (n: number) => string
}) {
  const max = Math.max(1, ...data.map((d) => d.count))
  const total = data.reduce((a, d) => a + d.count, 0) || 1
  return (
    <ul className="space-y-2">
      {data.map((d) => (
        <li key={d.label} className="text-sm">
          <div className="mb-1 flex justify-between gap-3">
            <span className="truncate text-foreground">{d.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formato(d.count)} · {formatPercent((d.count / total) * 100, 0)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(d.count / max) * 100}%`, background: BRAND }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

const rate = (v: number | null) => (v === null ? '—' : formatPercent(v * 100, 0))

function FunnelTable({ a }: { a: Analytics }) {
  const rows = a.funnel
  const base = Math.max(a.entry.views, 1)
  if (a.entry.views === 0) return <Empty />
  const heat = (r: number | null) =>
    r === null ? 'text-muted-foreground' : r >= 0.4 ? 'text-red-400' : r >= 0.2 ? 'text-amber-400' : 'text-emerald-400'
  return (
    <div className="space-y-3">
      {a.biggestDrop && (
        <p className="text-sm text-muted-foreground">
          Mayor abandono: <span className="font-medium text-foreground">«{a.biggestDrop.title}»</span> — se van{' '}
          {formatNumber(a.biggestDrop.dropped)} personas ({rate(a.biggestDrop.dropRate)} de las que llegan a ese paso).
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Paso</th>
              <th className="py-2 pr-3 font-medium">Embudo</th>
              <th className="py-2 pr-3 text-right font-medium">Llegan</th>
              <th className="py-2 pr-3 text-right font-medium">Abandonan aquí</th>
              <th className="py-2 text-right font-medium">Tasa de abandono</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border/60">
              <td className="py-2.5 pr-3 text-foreground">Visitas → empiezan</td>
              <td className="py-2.5 pr-3">
                <div className="h-2.5 w-full min-w-[120px] overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: '100%', background: BRAND_SOFT }} />
                </div>
              </td>
              <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(a.entry.views)}</td>
              <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(a.entry.dropped)}</td>
              <td className={`py-2.5 text-right font-medium tabular-nums ${heat(a.entry.dropRate)}`}>
                {rate(a.entry.dropRate)}
              </td>
            </tr>
            {rows.map((f, i) => (
              <tr key={f.id} className="border-b border-border/60 last:border-0">
                <td className="max-w-[220px] py-2.5 pr-3">
                  <span className="mr-2 text-xs text-muted-foreground">{i + 1}</span>
                  <span className="text-foreground">{f.title}</span>
                </td>
                <td className="py-2.5 pr-3">
                  <div className="h-2.5 w-full min-w-[120px] overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.min(100, (f.reached / base) * 100)}%`, background: BRAND }}
                    />
                  </div>
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums">
                  {formatNumber(f.reached)}
                  <span className="ml-1 text-2xs text-muted-foreground">
                    {f.pctOfStarts === null ? '' : `${formatPercent(f.pctOfStarts * 100, 0)}`}
                  </span>
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{formatNumber(f.dropped)}</td>
                <td className={`py-2.5 text-right font-medium tabular-nums ${heat(f.dropRate)}`}>{rate(f.dropRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-muted-foreground">
        «Llegan» cuenta a quien ve esa pregunta (con saltos, solo quien pasa por ella). La tasa de abandono es abandonan
        ÷ llegan en ese paso; el % pequeño es sobre quienes empiezan.
      </p>
    </div>
  )
}

export default function AnaliticaPage() {
  const tenant = useTenant()
  const { id } = useParams<{ id: string }>()
  const [days, setDays] = useState('30')
  const [device, setDevice] = useState('')
  const [variant, setVariant] = useState('')
  const [data, setData] = useState<{ analytics: Analytics; truncated: boolean } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const ctl = new AbortController()
    setData(null)
    const p = new URLSearchParams({ days })
    if (device) p.set('device', device)
    if (variant) p.set('variant', variant)
    fetch(`/api/${tenant}/evergreen/forms/${id}/analytics?${p}`, { signal: ctl.signal })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudo calcular la analítica')
        setData(j)
        setError('')
      })
      .catch((e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ctl.abort()
  }, [tenant, id, days, device, variant])

  const a = data?.analytics
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <select className={sel} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Periodo">
          <option value="7">Últimos 7 días</option>
          <option value="30">Últimos 30 días</option>
          <option value="90">Últimos 90 días</option>
          <option value="365">Último año</option>
        </select>
        <select className={sel} value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Dispositivo">
          <option value="">Todos los dispositivos</option>
          <option value="mobile">Móvil</option>
          <option value="desktop">Escritorio</option>
        </select>
        <select className={sel} value={variant} onChange={(e) => setVariant(e.target.value)} aria-label="Variante">
          <option value="">Todas las variantes</option>
          <option value="A">Variante A</option>
          <option value="B">Variante B</option>
        </select>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}
      {!a && !error && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Calculando…
        </div>
      )}
      {a && (
        <>
          {data?.truncated && (
            <p className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-400">
              Hay muchos datos: se analizan los más recientes del periodo.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <KPICard title="Visitas" value={formatNumber(a.kpis.views)} />
            <KPICard
              title="Han empezado"
              value={formatNumber(a.kpis.starts)}
              description={a.kpis.startRate === null ? undefined : formatPercent(a.kpis.startRate * 100, 0)}
            />
            <KPICard
              title="Completadas"
              value={formatNumber(a.kpis.completions)}
              description={
                a.kpis.completionRate === null
                  ? undefined
                  : `${formatPercent(a.kpis.completionRate * 100, 0)} de visitas`
              }
            />
            <KPICard title="Abandonos" value={formatNumber(a.kpis.abandonments)} />
            <KPICard
              title="Tiempo medio"
              value={dur(a.kpis.avgCompletionMs)}
              description={`mediana ${dur(a.kpis.medianCompletionMs)}`}
            />
            {a.nps ? (
              <KPICard
                title="NPS"
                value={a.nps.score === null ? '—' : String(a.nps.score)}
                description={`${formatNumber(a.nps.responses)} respuestas`}
              />
            ) : a.rating ? (
              <KPICard
                title="Valoración media"
                value={(a.rating.average ?? 0).toFixed(1)}
                description={`${formatNumber(a.rating.responses)} respuestas`}
              />
            ) : (
              <KPICard
                title="Completan tras empezar"
                value={
                  a.kpis.completionRateOfStarts === null ? '—' : formatPercent(a.kpis.completionRateOfStarts * 100, 0)
                }
              />
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0 lg:col-span-2">
              <Card title="Embudo y abandono por paso">
                <FunnelTable a={a} />
              </Card>
            </div>
            <Card title="Visitas y respuestas por día">
              {a.daily.length === 0 ? (
                <Empty />
              ) : (
                <div>
                  <Leyenda
                    className="mb-3"
                    items={[
                      { nombre: 'Visitas', color: COLOR.marca },
                      { nombre: 'Completadas', color: COLOR.segunda },
                    ]}
                  />
                  <ResponsiveContainer width="100%" height={224}>
                    <LineChart data={a.daily} margin={{ top: 8, right: 8, left: -10 }}>
                      <Rejilla />
                      <EjeX dataKey="day" tickFormatter={(d: string) => d.slice(5).split('-').reverse().join('/')} />
                      <EjeY allowDecimals={false} />
                      <Globo etiqueta={(d) => d.split('-').reverse().join('/')} />
                      <Line
                        type="monotone"
                        dataKey="views"
                        name="Visitas"
                        stroke={COLOR.marca}
                        activeDot={puntoActivo(COLOR.marca)}
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="completions"
                        name="Completadas"
                        stroke={COLOR.segunda}
                        activeDot={puntoActivo(COLOR.segunda)}
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
            <Card title="Fuentes de tráfico">{a.sources.length ? <HBars data={a.sources} /> : <Empty />}</Card>
            <Card title="Dispositivos">
              {Object.keys(a.devices).length ? (
                <HBars
                  data={Object.entries(a.devices).map(([label, count]) => ({
                    label: label === 'mobile' ? 'Móvil' : label === 'desktop' ? 'Escritorio' : 'Desconocido',
                    count,
                  }))}
                />
              ) : (
                <Empty />
              )}
            </Card>
            {a.campaigns.length > 0 && (
              <Card title="Campañas (utm_campaign)">
                <HBars data={a.campaigns} />
              </Card>
            )}
            {a.timePerQuestion.length > 0 && (
              <Card title="Tiempo medio por pregunta">
                <HBars
                  formato={dur}
                  data={a.timePerQuestion.slice(0, 8).map((t) => ({ label: t.title, count: t.avgMs }))}
                />
              </Card>
            )}
            {a.variants.length > 0 && (
              <Card title="Test A/B">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-1 font-medium">Variante</th>
                      <th className="py-1 text-right font-medium">Visitas</th>
                      <th className="py-1 text-right font-medium">Completadas</th>
                      <th className="py-1 text-right font-medium">Conversión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.variants.map((v) => (
                      <tr key={v.variant} className="border-t border-border/60">
                        <td className="py-2">{v.variant}</td>
                        <td className="py-2 text-right tabular-nums">{formatNumber(v.views)}</td>
                        <td className="py-2 text-right tabular-nums">{formatNumber(v.completions)}</td>
                        <td className="py-2 text-right tabular-nums">
                          {v.rate === null ? '—' : formatPercent(v.rate * 100, 1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
            {Object.keys(a.score.temperatures).length > 0 && (
              <Card
                title={`Temperatura de los leads${a.score.average !== null ? ` · media ${Math.round(a.score.average)}` : ''}`}
              >
                <HBars data={Object.entries(a.score.temperatures).map(([label, count]) => ({ label, count }))} />
              </Card>
            )}
            {a.outcomes.length > 1 && (
              <Card title="Finales alcanzados">
                <HBars data={a.outcomes.map((o) => ({ label: o.id, count: o.count }))} />
              </Card>
            )}
          </div>

          <h2 className="text-sm font-semibold text-foreground">Resumen por pregunta</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {a.questions.map((q) => (
              <Card key={q.id} title={q.title}>
                <p className="-mt-3 mb-3 text-xs text-muted-foreground">{formatNumber(q.answered)} respuestas</p>
                {q.choices && (q.choices.length ? <HBars data={q.choices} /> : <Empty />)}
                {q.rating && (
                  <div>
                    <p className="text-2xl font-bold tabular-nums">
                      {q.rating.average === null ? '—' : q.rating.average.toFixed(2)}
                    </p>
                    <HBars
                      data={Object.entries(q.rating.distribution)
                        .sort((x, y) => Number(y[0]) - Number(x[0]))
                        .map(([label, count]) => ({ label: `${label}`, count }))}
                    />
                  </div>
                )}
                {q.nps && (
                  <div className="space-y-2">
                    <p className="text-2xl font-bold tabular-nums">{q.nps.score ?? '—'}</p>
                    <HBars
                      data={[
                        { label: 'Promotores (9-10)', count: q.nps.promoters },
                        { label: 'Pasivos (7-8)', count: q.nps.passives },
                        { label: 'Detractores (0-6)', count: q.nps.detractors },
                      ]}
                    />
                  </div>
                )}
                {q.texts &&
                  (q.texts.length ? (
                    <ul className="max-h-56 space-y-2 overflow-y-auto text-sm text-foreground">
                      {q.texts.map((t, i) => (
                        <li key={i} className="rounded-md bg-muted/50 p-2">
                          {t}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty />
                  ))}
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
