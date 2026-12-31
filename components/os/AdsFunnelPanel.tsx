'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Bar, BarChart, ResponsiveContainer } from 'recharts'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTenant } from '@/lib/tenant-context'
import type { EtapaContactos } from '@/lib/ads/etapas-contactos'
import { COLOR, DosPaneles, EjeX, EjeY, Globo, Leyenda, Rejilla } from './grafica'
import { KPICard } from './DashboardKPICard'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import type { Campaign } from '@/lib/types/database'
import { computeAdFunnel, div, pctSinAtribuir, perCampaign } from '@/lib/ads/funnel'
import { pasoFlojoAds } from '@/lib/funnels/paso-flojo'
import type { CobradoAtribuido } from '@/lib/hooks/useCobradoAtribuido'

const fmtNum = (n: number) => formatNumber(n)
const fmtEur = (n: number | null) => (n === null ? '—' : formatCurrency(n))
const fmtPct = (n: number | null) => formatPercent(n, 1)
const fmtX = (n: number | null) =>
  n === null ? '—' : `${formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`

// Nombre corto de campaña para los ejes de los gráficos.
const short = (name: string) => (name.length > 11 ? `${name.slice(0, 10)}…` : name)

// El eje lleva el nombre recortado; el globo, el completo.
const nombreCampana = (corto: string, punto: unknown) => (punto as { name?: string } | undefined)?.name ?? corto

type AlertState = 'ok' | 'warn' | 'bad' | null

// Color de texto según si el KPI cumple el objetivo
// configurado (Settings → Campañas → Objetivos). Sin objetivo fijado, `alert` es null y el
// número se queda en el color normal — nunca inventamos un umbral por defecto, porque "sin
// objetivo" y "objetivo cumplido" no son lo mismo.
const alertText: Record<'ok' | 'warn' | 'bad', string> = {
  ok: 'text-emerald-400',
  warn: 'text-amber-400',
  bad: 'text-red-400',
}

// Los mismos KPI canónicos, en tarjetas que se adaptan al ancho disponible.
const TONO = { ok: 'ok', warn: 'aviso', bad: 'mal' } as const

type HeroStat = { label: string; value: string; hint?: string; alert?: AlertState }

function HeroRow({ stats }: { stats: HeroStat[] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {stats.map((s) => (
        <KPICard
          key={s.label}
          title={s.label}
          value={s.value}
          description={s.hint}
          tone={s.alert ? TONO[s.alert] : undefined}
        />
      ))}
    </div>
  )
}

// Una etapa del funnel: cantidad + coste por unidad + conversión respecto a la etapa anterior
// (drop-off implícito: 100% - conversión). Fila de texto, no card — el funnel se lee de arriba
// abajo como un embudo real, no como cifras sueltas.
// `value` es el número CRUDO de la etapa: `count` ya viene formateado para leer, pero para dibujar
// la barra hace falta el número. Sin él esto eran siete filas de texto — una lista de KPIs haciendo
// de embudo, donde la caída entre etapas había que deducirla leyendo cifras.
type FunnelStage = {
  label: string
  count: string
  value: number | null
  cost?: string
  conversion?: string
  alert?: AlertState
  /** Abre la lista de contactos que componen la etapa. */
  onClick?: () => void
}

function FunnelList({ stages }: { stages: FunnelStage[] }) {
  // La cima es el 100 %. Suelo del 6 % para que una etapa con poco volumen siga siendo visible.
  const cima = stages.find((s) => s.value != null && s.value > 0)?.value ?? 0
  const ancho = (v: number | null) => (v == null || !cima ? 100 : Math.max(6, (v / cima) * 100))
  return (
    <div className="funnel-chart divide-border/60 divide-y">
      {stages.map((s, i) => {
        const Fila = s.onClick ? 'button' : 'div'
        return (
          <Fila
            key={s.label}
            {...(s.onClick
              ? {
                  type: 'button' as const,
                  onClick: s.onClick,
                  'aria-label': `Ver los contactos de ${s.label}`,
                  title: `Ver los contactos de ${s.label}`,
                }
              : {})}
            className={`relative flex w-full items-center gap-3 px-3 py-3 text-left text-sm ${
              s.onClick ? 'cursor-pointer transition-colors hover:bg-muted/40' : ''
            }`}
          >
            {/* La barra vive DETRÁS de la fila: el ancho codifica el volumen, así que la reducción
              entre etapas se ve de un vistazo, y las cifras siguen alineadas y legibles. */}
            <span
              className="funnel-bar bg-brand-500/20 pointer-events-none absolute inset-y-1 left-0 rounded-md"
              style={{ width: `${ancho(s.value)}%`, ['--fila' as string]: String(i) }}
              aria-hidden
            />
            <span className="text-muted-foreground relative w-5 text-xs tabular-nums">{i + 1}</span>
            <span className="text-foreground relative flex-1">{s.label}</span>
            {s.conversion && (
              <span className="text-muted-foreground relative w-24 text-right text-xs tabular-nums">
                {s.conversion}
              </span>
            )}
            {s.cost && (
              <span
                className={`relative w-20 text-right text-xs tabular-nums ${s.alert ? alertText[s.alert] : 'text-muted-foreground'}`}
              >
                {s.cost}
              </span>
            )}
            <span className="text-foreground relative w-20 text-right font-semibold tabular-nums">{s.count}</span>
          </Fila>
        )
      })}
    </div>
  )
}

const chartBox = 'dashboard-card p-5'

export type CampaignTargets = {
  target_roas: number | null
  target_cac: number | null
  target_cpl: number | null
}

// bad si se aleja del objetivo por más de un 20%, warn si lo incumple pero por poco.
function targetAlert(value: number | null, target: number | null, direction: 'min' | 'max'): AlertState {
  if (value === null || target === null || target <= 0) return null
  const ok = direction === 'min' ? value >= target : value <= target
  if (ok) return 'ok'
  const deviation = direction === 'min' ? (target - value) / target : (value - target) / target
  return deviation > 0.2 ? 'bad' : 'warn'
}

export function AdsFunnelPanel({
  campaigns,
  targets,
  cobrado,
  gastoSinCampana = null,
}: {
  campaigns: Campaign[]
  targets?: CampaignTargets | null
  cobrado: CobradoAtribuido
  /** Gasto del periodo sin campaña del catálogo; null si no se pudo medir (p. ej. «Todo el periodo»). */
  gastoSinCampana?: { spendSinCampana: number; spendTotal: number } | null
}) {
  const tenant = useTenant()
  const f = useMemo(() => computeAdFunnel(campaigns), [campaigns])
  // Solo las campañas de Meta tienen personas del CRM cruzadas por UTM: las manuales no.
  const metaIds = useMemo(() => campaigns.filter((c) => c.provider === 'meta').map((c) => c.id), [campaigns])
  const [etapaAbierta, setEtapaAbierta] = useState<EtapaContactos | null>(null)
  const [contactos, setContactos] = useState<
    Array<{
      contactId: string
      nombre: string
      email: string | null
      telefono: string | null
      fecha: string | null
      detalle: string
    }>
  >([])
  const [totalEtapa, setTotalEtapa] = useState(0)
  const [truncado, setTruncado] = useState(false)
  const [cargandoEtapa, setCargandoEtapa] = useState(false)
  const [errorEtapa, setErrorEtapa] = useState<string | null>(null)

  useEffect(() => {
    if (!etapaAbierta) return
    if (metaIds.length === 0) {
      setContactos([])
      setTotalEtapa(0)
      setTruncado(false)
      return
    }
    const ac = new AbortController()
    setCargandoEtapa(true)
    setErrorEtapa(null)
    setContactos([])
    const q = new URLSearchParams({ etapa: etapaAbierta, campaigns: metaIds.join(',') })
    fetch(`/api/${tenant}/evergreen/meta/campaign-contacts?${q}`, { signal: ac.signal })
      .then(async (r) => {
        const j = (await r.json()) as { rows?: typeof contactos; total?: number; truncated?: boolean; error?: string }
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
        setContactos(j.rows ?? [])
        setTotalEtapa(j.total ?? 0)
        setTruncado(j.truncated === true)
      })
      .catch((e: unknown) => {
        if (!ac.signal.aborted) setErrorEtapa(e instanceof Error ? e.message : 'No se pudo leer la lista')
      })
      .finally(() => {
        if (!ac.signal.aborted) setCargandoEtapa(false)
      })
    return () => ac.abort()
  }, [etapaAbierta, metaIds, tenant])
  const abrirEtapa = (etapa: EtapaContactos, valor: number | null) => {
    if (!hayMeta || !valor) return
    setEtapaAbierta(etapa)
  }
  // Misma regla que la pantalla Funnels: señala el paso que está por debajo de su mínimo sano
  // (página cargada ≥ 80 % de los clics, cierre ≥ 25 % de las asistencias) con muestra suficiente.
  const flojo = useMemo(() => pasoFlojoAds(f).flojo, [f])
  // Diferencia de unidad: el CRM cuenta contactos únicos y Meta reporta sus propios leads. Se declara
  // en pantalla cuando no cuadran; nunca se esconde ni se promedia una cifra con la otra.
  const hayMeta = campaigns.some((c) => c.provider === 'meta')
  const noCuadranLeads = hayMeta && f.leads !== f.leadsMeta
  // Solo campañas con algo de dato para los gráficos (evita ruido de vacías).
  const points = useMemo(
    () =>
      perCampaign(campaigns)
        .filter((p) => p.leads > 0 || p.agendas > 0)
        .map((p) => ({ ...p, short: short(p.name) })),
    [campaigns]
  )

  const cplAlert = targetAlert(f.cpl, targets?.target_cpl ?? null, 'max')
  // Inversión / cierres (filas de venta). NO es el CAC: el CAC canónico es gasto / clientes únicos
  // del canal y vive en Unit Economics (docs/METRICS.md §6). El objetivo de BD `target_cac` se
  // aplica a esta cifra, así que en pantalla se nombra por lo que mide.
  const costeCierreAlert = targetAlert(f.cpa, targets?.target_cac ?? null, 'max')
  // El cobro se atribuye a campañas de Meta: las manuales no entran en ninguno de los dos lados.
  const inversionMeta = campaigns.reduce((a, c) => a + (c.provider === 'meta' ? c.adspend || 0 : 0), 0)
  // Ámbito Ads: solo lo atribuido a las campañas de Meta, sobre la inversión en anuncios. El objetivo
  // se compara con lo cobrado; lo facturado se enseña al lado (docs/METRICS.md §8).
  const roas = cobrado.importe === null ? null : div(cobrado.importe, inversionMeta)
  const roasFacturado = cobrado.facturado === null ? null : div(cobrado.facturado, inversionMeta)
  const roasAlert = targetAlert(roas, targets?.target_roas ?? null, 'min')
  // Cobertura de atribución: se declara junto al ROAS y al CAC para distinguir falta de atribución
  // de mal rendimiento. Sin muestra (o sin periodo activo) queda «—», nunca un 0 inventado.
  const pctGastoSinCampana = gastoSinCampana
    ? pctSinAtribuir(gastoSinCampana.spendSinCampana, gastoSinCampana.spendTotal)
    : null
  // Sobre TODAS las ventas del periodo (con cita o sin ella), no solo sobre la cohorte de agendas.
  const pctVentasSinCampana =
    cobrado.coverage && cobrado.coverage.salesPeriodo != null && cobrado.coverage.salesPeriodoSinCampana != null
      ? pctSinAtribuir(cobrado.coverage.salesPeriodoSinCampana, cobrado.coverage.salesPeriodo)
      : null

  const heroStats: HeroStat[] = [
    { label: 'Inversión', value: fmtEur(f.inversion) },
    { label: 'Leads', value: fmtNum(f.leads) },
    {
      label: 'Coste por lead',
      value: fmtEur(f.cpl),
      alert: cplAlert,
      hint: targets?.target_cpl ? `Objetivo: ≤ ${fmtEur(targets.target_cpl)}` : undefined,
    },
    {
      label: 'ROAS',
      value: fmtX(roas),
      alert: roasAlert,
      hint:
        cobrado.estado === 'error'
          ? 'No se pudo leer lo cobrado ni lo facturado. Recarga la página.'
          : cobrado.estado === 'cargando'
            ? 'Calculando lo cobrado y lo facturado…'
            : `Cobrado: ${fmtEur(cobrado.importe)} (${fmtX(roas)}) · Facturado: ${fmtEur(cobrado.facturado)} (${fmtX(roasFacturado)}). Ambos sobre la inversión en anuncios.${
                targets?.target_roas ? ` Objetivo (con lo cobrado): ≥ ${fmtX(targets.target_roas)}` : ''
              }`,
    },
    {
      label: 'Coste por cierre',
      value: fmtEur(f.cpa),
      alert: costeCierreAlert,
      hint: targets?.target_cac
        ? `Objetivo: ≤ ${fmtEur(targets.target_cac)}. Inversión / cierres; el CAC por cliente único está en Unit Economics.`
        : 'Inversión / cierres. No es el CAC: el CAC por cliente único está en Unit Economics.',
    },
    {
      label: '% gasto sin campaña',
      value: fmtPct(pctGastoSinCampana),
      hint: gastoSinCampana
        ? `${fmtEur(gastoSinCampana.spendSinCampana)} de ${fmtEur(gastoSinCampana.spendTotal)} de inversión del periodo sin campaña en el catálogo`
        : 'Sin muestra: se calcula con un periodo activo',
    },
    {
      label: '% ventas sin UTM o campaña',
      value: fmtPct(pctVentasSinCampana),
      hint:
        cobrado.coverage && cobrado.coverage.salesPeriodo != null && cobrado.coverage.salesPeriodoSinCampana != null
          ? `${fmtNum(cobrado.coverage.salesPeriodoSinCampana)} de ${fmtNum(cobrado.coverage.salesPeriodo)} ventas del periodo sin campaña atribuida`
          : 'Sin muestra en este periodo',
    },
  ]

  const funnelStages: FunnelStage[] = [
    { label: 'Impresiones', count: fmtNum(f.impresiones), value: f.impresiones, cost: fmtEur(f.cpm) + '/mil' },
    {
      label: 'Clics en el enlace',
      count: fmtNum(f.linkClicks),
      value: f.linkClicks,
      cost: fmtEur(f.cpc),
      conversion: fmtPct(f.ctr),
    },
    {
      label: 'Visitas a la página',
      count: fmtNum(f.visitas),
      value: f.visitas,
      cost: fmtEur(f.costeVisita),
      conversion: fmtPct(f.pctCarga),
    },
    {
      label: 'Leads',
      count: fmtNum(f.leads),
      value: f.leads,
      cost: fmtEur(f.cpl),
      conversion: fmtPct(f.pctRegistro),
      alert: cplAlert,
    },
    {
      label: 'Agendas',
      count: fmtNum(f.agendas),
      value: f.agendas,
      cost: fmtEur(f.costeAgenda),
      conversion: fmtPct(f.pctConversionVSL),
      onClick: () => abrirEtapa('agendas', f.agendas),
    },
    {
      label: 'Asistencias',
      count: fmtNum(f.llamadas),
      value: f.llamadas,
      conversion: fmtPct(f.pctShowUp),
      onClick: () => abrirEtapa('asistencias', f.llamadas),
    },
    {
      label: 'Cierres',
      count: fmtNum(f.cierres),
      value: f.cierres,
      cost: fmtEur(f.cpa),
      conversion: fmtPct(f.pctCierre),
      alert: costeCierreAlert,
      onClick: () => abrirEtapa('cierres', f.cierres),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Embudo de Ads</h2>
        <span className="text-2xs text-muted-foreground">
          Leads, agendas, asistencias y cierres: contactos únicos del CRM cruzados por UTM del contacto
        </span>
      </div>

      {noCuadranLeads && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          Los leads no cuadran: el CRM tiene {fmtNum(f.leads)} contactos únicos y Meta reporta {fmtNum(f.leadsMeta)}{' '}
          (diferencia de {fmtNum(Math.abs(f.leads - f.leadsMeta))}). El embudo usa los del CRM; si la brecha es grande,
          revisa los UTM.
        </div>
      )}

      {flojo && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          {flojo.paso === 'visitas' ? (
            <>
              <span className="font-semibold">
                Mira primero la página: de cada 100 clics, {Math.round(100 - flojo.tasa)} no llegan a verla.
              </span>{' '}
              {fmtPct(flojo.tasa)} de los clics cargan la página; el mínimo sano es {fmtPct(flojo.minimo)}. Son{' '}
              {fmtNum(flojo.perdidos)} clics que se pierden.
            </>
          ) : (
            <>
              <span className="font-semibold">
                Mira primero la llamada: compran {Math.round(flojo.tasa)} de cada 100 que asisten.
              </span>{' '}
              El mínimo sano es {fmtPct(flojo.minimo)}. Son {fmtNum(flojo.perdidos)} asistencias sin compra.
            </>
          )}
        </div>
      )}

      <HeroRow stats={heroStats} />

      <div className="dashboard-ads-funnel dashboard-card p-5 overflow-x-auto">
        <div className="flex items-center justify-between text-xs text-muted-foreground mb-1 px-3">
          <span className="flex-1" />
          <span className="w-36 text-right">% pasan de la anterior</span>
          <span className="w-20 text-right">Coste/ud.</span>
          <span className="w-20 text-right">Cantidad</span>
        </div>
        <FunnelList stages={funnelStages} />
        {f.seguidores > 0 && (
          <div className="flex items-center gap-3 pt-2.5 mt-1 border-t border-border/60 text-sm text-muted-foreground">
            <span className="w-5" />
            <span className="flex-1">Seguidores conseguidos</span>
            <span className="text-xs w-24 text-right" />
            <span className="text-xs w-20 text-right tabular-nums">{fmtEur(f.costeSeguidor)}</span>
            <span className="font-medium text-foreground w-20 text-right tabular-nums">{fmtNum(f.seguidores)}</span>
          </div>
        )}
      </div>

      <Dialog open={etapaAbierta !== null} onOpenChange={(open) => !open && setEtapaAbierta(null)}>
        <DialogContent className="max-h-[80vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {etapaAbierta === 'agendas' ? 'Agendas' : etapaAbierta === 'asistencias' ? 'Asistencias' : 'Cierres'} ·{' '}
              {fmtNum(totalEtapa || contactos.length)} contactos
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Personas del CRM atribuidas a las campañas seleccionadas por UTM, las mismas que suman la etapa.
          </p>
          {cargandoEtapa ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Cargando contactos…</p>
          ) : errorEtapa ? (
            <p role="alert" className="py-6 text-sm text-red-400">
              No se pudo leer la lista: {errorEtapa}
            </p>
          ) : contactos.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Ningún contacto en esta etapa.</p>
          ) : (
            <ul className="divide-border/60 divide-y">
              {contactos.map((c, i) => (
                <li
                  key={`${c.contactId}-${i}`}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/${tenant}/crm/contactos/${c.contactId}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {c.nombre}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {[c.email, c.telefono].filter(Boolean).join(' · ') || 'Sin email ni teléfono'}
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="text-muted-foreground tabular-nums">{c.fecha ? c.fecha.slice(0, 10) : '—'}</p>
                    <p className="text-foreground">{c.detalle}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {truncado && (
            <p className="text-xs text-muted-foreground">
              Se muestran {fmtNum(contactos.length)} de {fmtNum(totalEtapa)}. Acota las campañas para ver el resto.
            </p>
          )}
        </DialogContent>
      </Dialog>

      {points.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className={chartBox}>
            <h3 className="mb-4 text-sm font-semibold text-foreground">Leads y coste por lead, por campaña</h3>
            <DosPaneles
              datos={points}
              eje="short"
              categorias
              etiqueta={nombreCampana}
              volumen={{ clave: 'leads', nombre: 'Leads', formato: fmtNum }}
              coste={{ clave: 'cpl', nombre: 'Coste por lead', formato: fmtEur }}
            />
          </div>

          <div className={chartBox}>
            <h3 className="mb-4 text-sm font-semibold text-foreground">Agendas y coste por agenda, por campaña</h3>
            <DosPaneles
              datos={points}
              eje="short"
              categorias
              etiqueta={nombreCampana}
              volumen={{ clave: 'agendas', nombre: 'Agendas', formato: fmtNum }}
              coste={{ clave: 'costeAgenda', nombre: 'Coste por agenda', formato: fmtEur }}
            />
          </div>

          <div className={`${chartBox} xl:col-span-2`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Visita → lead y lead → agenda, por campaña</h3>
              <Leyenda
                items={[
                  { nombre: '% visita → lead', color: COLOR.marca },
                  { nombre: '% lead → agenda', color: COLOR.segunda },
                ]}
              />
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={points} barGap={2} margin={{ top: 5, right: 8, bottom: 0, left: 0 }}>
                  <Rejilla />
                  <EjeX dataKey="short" />
                  <EjeY tickFormatter={(v) => `${v}%`} />
                  <Globo barras formato={fmtPct} etiqueta={nombreCampana} />
                  <Bar
                    dataKey="pctRegistro"
                    name="% visita → lead"
                    fill={COLOR.marca}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={20}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="pctConversionVSL"
                    name="% lead → agenda"
                    fill={COLOR.segunda}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={20}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
