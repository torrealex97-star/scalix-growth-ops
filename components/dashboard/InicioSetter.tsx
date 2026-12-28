'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { QuePaso } from '@/components/analitica/EmbudoVentas'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  Persona,
  sinDecimales,
  Tabla,
  TONO,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import MiDia from '@/components/dashboard/MiDia'
import { EmpiezaAqui } from '@/components/formacion/EmpiezaAqui'
import { ConnectedFunnel } from '@/components/os/ConnectedFunnel'
import { DailyQuoteWidget } from '@/components/os/DailyQuoteWidget'
import { KaizenWidget } from '@/components/os/KaizenWidget'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { RESULTADO_LABELS, type Resultado } from '@/lib/agenda/marcado'
import { cuentaComoVenta, financialTrend, monthLabel, pctDelta, type SaleRow } from '@/lib/analytics'
import type { StripePaymentRow } from '@/lib/canonical/cash'
import { interpretarRespuestaFuturas, type FilaFutura } from '@/lib/commissions/future-response'
import type { FilaCanalEmbudo, FilaOrigenEmbudo } from '@/lib/conversaciones/embudo'
import {
  agendasDelPeriodo,
  comisionFutura,
  comisionPorEstado,
  dineroDelPeriodo,
  ESTADOS_AGENDA,
  filasDeAgendas,
  type CitaSetter,
  type CobroSetter,
  type ComisionSetter,
  type EstadoAgenda,
  type VentaSetter,
} from '@/lib/dashboard/setter'
import { businessToday } from '@/lib/dates/business'
import {
  DEFAULT_PERIOD,
  getPeriodRange,
  getPreviousPeriodRange,
  inPeriod,
  type PeriodPreset,
} from '@/lib/filters/period'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { medirResultado, type ResultadoAgendas } from '@/lib/metrics/resultado-agendas'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import { useTenant, useTenantId, type SesionTenant } from '@/lib/tenant-context'
import { tenantActiveUsers } from '@/lib/users'
import { formatNumber, formatPercent } from '@/lib/utils'

const SalesChart = dynamic(() => import('@/components/os/SalesChart').then((m) => ({ default: m.SalesChart })), {
  ssr: false,
  loading: () => <Skeleton className="h-80" />,
})

const uno = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null))
const fecha = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('es-ES', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Madrid',
      }).format(new Date(iso))
    : 'Sin fecha'

const TONO_ESTADO: Record<EstadoAgenda, Tono> = {
  cierre: 'verde',
  asistio: 'marca',
  no_show: 'rojo',
  cancelada: 'gris',
  sin_marcar: 'ambar',
  por_celebrar: 'gris',
}
const ORDEN: EstadoAgenda[] = ['por_celebrar', 'sin_marcar', 'asistio', 'cierre', 'no_show', 'cancelada']
const PLURAL: Record<EstadoAgenda, string> = {
  por_celebrar: 'Por celebrar',
  sin_marcar: 'Sin marcar',
  asistio: 'Asistieron sin compra',
  cierre: 'Cierres',
  no_show: 'No se presentaron',
  cancelada: 'Canceladas',
}
const POR_PAGINA = 20

type Comision = ComisionSetter & { created_at: string }
type Dinero = { ventas: VentaSetter[]; pagos: StripePaymentRow[]; comisiones: Comision[]; closers: Map<string, string> }
type Conversaciones = { porCanal: FilaCanalEmbudo[]; porOrigen: FilaOrigenEmbudo[]; parcial: boolean }

/** El inicio de la setter: lo de hoy, sus agendas, su dinero, las conversaciones y cada persona que ha agendado. */
export function InicioSetter({ sesion }: { sesion: SesionTenant }) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const { userId } = sesion
  const nombre = (sesion.user as { full_name?: string | null }).full_name?.split(' ')[0]

  const [preset, setPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const rango = useMemo(() => getPeriodRange(preset, desde, hasta), [preset, desde, hasta])

  const [citas, setCitas] = useState<CitaSetter[] | null>(null)
  const [dinero, setDinero] = useState<Dinero | null>(null)
  const [conv, setConv] = useState<Conversaciones | null>(null)
  const [fallo, setFallo] = useState({ citas: false, dinero: false, conv: false })
  // `undefined`: cargando. `null`: no se pudo leer; se dice, nunca se pinta 0.
  const [futuras, setFuturas] = useState<FilaFutura[] | null | undefined>(undefined)
  const [vuelta, setVuelta] = useState(0)
  const recargar = useCallback(() => setVuelta((n) => n + 1), [])

  useEffect(() => {
    if (!tenantId) return
    let vivo = true
    const sb = createClient()
    leerTodas(() => {
      let q = sb
        .from('appointments')
        .select('id, contact_id, status, appointment_datetime, result, notes, closer_id, contacts(full_name)')
        .eq('tenant_id', tenantId)
        .eq('setter_id', userId)
      if (rango.from) q = q.gte('appointment_datetime', rango.from.toISOString())
      if (rango.to) q = q.lte('appointment_datetime', rango.to.toISOString())
      return q.order('appointment_datetime', { ascending: false }).order('id')
    }).then(({ data, error }) => {
      if (!vivo) return
      setFallo((f) => ({ ...f, citas: !!error }))
      type Cruda = Omit<CitaSetter, 'contacto'> & { contacts: { full_name: string | null } | null }
      setCitas(
        error
          ? null
          : ((data ?? []) as unknown as Cruda[]).map((c) => ({ ...c, contacto: uno(c.contacts)?.full_name ?? null }))
      )
    })
    return () => {
      vivo = false
    }
  }, [tenantId, userId, rango, vuelta])

  useEffect(() => {
    if (!tenantId) return
    let vivo = true
    const sb = createClient()
    Promise.all([
      leerTodas(() =>
        sb
          .from('sales')
          .select(
            'id, contact_id, appointment_id, sale_date, gross_amount, status, reservation_completed_at, payment_plans(method), collections(id, payment_reference, gross_amount, status, collected_at)'
          )
          .eq('tenant_id', tenantId)
          .eq('setter_id', userId)
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('commissions')
          .select('commission_amount, direction, status, created_at, users!commissions_user_id_fkey(pays_commissions)')
          .eq('tenant_id', tenantId)
          .eq('user_id', userId)
          .order('id')
      ),
      // La base de datos solo le deja leer los pagos atribuidos a sus ventas.
      leerTodas(() =>
        sb
          .from('stripe_payments')
          .select(
            'payment_id, charge_id, amount, refunded_amount, refunded_at, currency, fx_rate_to_eur, status, paid_at'
          )
          .eq('tenant_id', tenantId)
          .order('id')
      ),
      tenantActiveUsers(sb, tenantId),
    ]).then(([v, c, p, equipo]) => {
      if (!vivo) return
      const error = !!v.error || !!c.error || !!p.error
      setFallo((f) => ({ ...f, dinero: error }))
      if (error) return setDinero(null)
      type VentaCruda = Omit<VentaSetter, 'cuenta' | 'cobros'> & {
        status: string
        reservation_completed_at: string | null
        payment_plans?: unknown
        collections: (Omit<CobroSetter, 'gross_amount'> & { gross_amount: number | string })[] | null
      }
      setDinero({
        ventas: ((v.data ?? []) as unknown as VentaCruda[]).map((s) => ({
          id: s.id,
          contact_id: s.contact_id,
          appointment_id: s.appointment_id,
          sale_date: s.sale_date,
          gross_amount: Number(s.gross_amount ?? 0),
          cuenta: cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s) } as never),
          cobros: (s.collections ?? []).map((x) => ({ ...x, gross_amount: Number(x.gross_amount ?? 0) })),
        })),
        pagos: (p.data ?? []) as unknown as StripePaymentRow[],
        comisiones: (
          (c.data ?? []) as unknown as (Comision & {
            users: { pays_commissions?: boolean } | { pays_commissions?: boolean }[] | null
          })[]
        ).filter((r) => uno(r.users)?.pays_commissions !== false),
        closers: new Map(equipo.map((u) => [u.id, u.full_name])),
      })
    })
    return () => {
      vivo = false
    }
  }, [tenantId, userId, vuelta])

  useEffect(() => {
    const ctrl = new AbortController()
    const q = new URLSearchParams({
      desde: businessToday(rango.from ?? new Date(Date.now() - 364 * 86_400_000)),
      hasta: businessToday(rango.to ?? new Date()),
    })
    setConv(null)
    fetch(`/api/${tenant}/evergreen/conversaciones/embudo?${q}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => {
        setConv(j as Conversaciones)
        setFallo((f) => ({ ...f, conv: false }))
      })
      .catch(() => !ctrl.signal.aborted && setFallo((f) => ({ ...f, conv: true })))
    return () => ctrl.abort()
  }, [tenant, rango, vuelta])

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`/api/${tenant}/evergreen/commissions/future`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        const r = interpretarRespuestaFuturas(j)
        setFuturas('rows' in r ? r.rows : null)
      })
      .catch(() => !ctrl.signal.aborted && setFuturas(null))
    return () => ctrl.abort()
  }, [tenant, vuelta])

  const agendas = useMemo(() => (citas ? agendasDelPeriodo(citas) : null), [citas])
  const filas = useMemo(() => (agendas && dinero ? filasDeAgendas(agendas, dinero.ventas) : null), [agendas, dinero])
  const resultado = useMemo(() => (agendas ? medirResultado(agendas) : null), [agendas])
  const cifras = useMemo(() => {
    if (!dinero) return null
    const { ventas, pagos } = dinero
    const ahora = dineroDelPeriodo(ventas, pagos, rango)
    const previo = getPreviousPeriodRange(rango)
    const delPeriodo = ventas.filter((v) => v.cuenta && inPeriod(v.sale_date, rango))
    const tendencia = financialTrend(
      delPeriodo.map((v) => ({ ...v, status: 'active' })) as unknown as SaleRow[],
      [],
      rango,
      ahora.serieCobrado
    )
    return {
      ahora,
      antes: previo.from ? dineroDelPeriodo(ventas, pagos, previo) : null,
      comision: comisionPorEstado(dinero.comisiones.filter((c) => inPeriod(c.created_at, rango))),
      futura: futuras ? comisionFutura(futuras, userId, new Set(delPeriodo.map((v) => v.id))) : futuras,
      tendencia,
    }
  }, [dinero, rango, futuras, userId])

  const reintentar = (
    <Button variant="outline" size="sm" onClick={recargar}>
      Reintentar
    </Button>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Hola de nuevo{nombre ? `, ${nombre}` : ''} 👋
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">Tus agendas, lo que pasó con ellas y lo que has ganado.</p>
      </div>
      <EmpiezaAqui />
      {tenantId && (
        <MiDia tenant={tenant} tenantId={tenantId} userId={userId} rol="setter" soloAgenda onMarcada={recargar} />
      )}

      <PeriodFilterBar
        enLinea
        preset={preset}
        onPresetChange={setPreset}
        customFrom={desde}
        customTo={hasta}
        onCustomFromChange={setDesde}
        onCustomToChange={setHasta}
        hasActiveFilters={preset !== DEFAULT_PERIOD}
        onClear={() => setPreset(DEFAULT_PERIOD)}
      />

      {fallo.citas || fallo.dinero ? (
        <Fallo accion={reintentar}>No se han podido cargar tus agendas y tu dinero.</Fallo>
      ) : !resultado || !cifras || !filas ? (
        <div className="space-y-6">
          <Skeleton className="h-28" />
          <Skeleton className="h-80" />
        </div>
      ) : (
        <>
          <TusAgendas resultado={resultado} cierres={cifras.ahora.cierres} />
          <TuDinero {...cifras} />
          <SalesChart
            className="h-96 sm:h-80"
            title={`Facturación y Cash Collected por ${cifras.tendencia.granularity}`}
            data={cifras.tendencia.points.map(({ date, amount }) => ({ date, amount }))}
            cashData={cifras.tendencia.points.map(({ date, cash }) => ({ date, cash }))}
          />
        </>
      )}

      {fallo.conv ? (
        <Fallo accion={reintentar}>No se han podido cargar las conversaciones.</Fallo>
      ) : conv ? (
        <DeDondeVienen {...conv} href={`/${tenant}/conversaciones`} />
      ) : (
        <Skeleton className="h-56" />
      )}

      {filas && dinero && <ListaAgendas filas={filas} closers={dinero.closers} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <DailyQuoteWidget />
        <KaizenWidget userId={userId} />
      </div>
    </div>
  )
}

function Fallo({ children, accion }: { children: string; accion: React.ReactNode }) {
  return (
    <div role="alert" className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
      {children}
      {accion}
    </div>
  )
}

/** El embudo de siempre, con las dos tasas y su base debajo, y al lado qué pasó con cada agenda. */
function TusAgendas({ resultado: r, cierres }: { resultado: ResultadoAgendas; cierres: number }) {
  const tasas = [
    {
      nombre: '% de asistencia',
      valor: r.pctAsistencia,
      base: `${formatNumber(r.asistidas)} de ${formatNumber(r.resueltas)} que vinieron o faltaron`,
    },
    {
      nombre: '% de cierre',
      // Más cierres que asistencias no es un 150 %: hay ventas de agendas anteriores o sin marcar.
      valor: r.asistidas > 0 && cierres <= r.asistidas ? (cierres / r.asistidas) * 100 : null,
      base: `${formatNumber(cierres)} de ${formatNumber(r.asistidas)} asistencias`,
    },
  ]
  return (
    <section className="dashboard-card grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" aria-labelledby="tus-agendas">
      <div className="min-w-0 p-5 sm:p-6">
        <h2 id="tus-agendas" className="mb-4 text-lg font-semibold text-foreground">
          Tus agendas
        </h2>
        <ConnectedFunnel
          compact
          activityOnly
          nota={null}
          stages={[
            { label: 'Agendas', value: r.agendas },
            { label: 'Asistencias', value: r.asistidas },
            { label: 'Cierres', value: cierres },
          ]}
        />
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-5">
          {tasas.map((t) => (
            <div key={t.nombre}>
              <dt className="text-sm text-muted-foreground">{t.nombre}</dt>
              <dd className="mt-0.5 text-3xl font-semibold tabular-nums text-foreground">
                {formatPercent(t.valor, 0)}
              </dd>
              <dd className="mt-1 text-xs text-muted-foreground">{t.base}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-t border-border p-5 sm:p-6 lg:border-l lg:border-t-0">
        <QuePaso resultado={r} />
      </div>
    </section>
  )
}

function Frente({ ahora, antes }: { ahora: number | null; antes: number | null | undefined }) {
  const d = ahora !== null && antes ? pctDelta(ahora, antes) : null
  if (d === null) return null
  return (
    <span className="text-xs text-muted-foreground">
      {d > 0 ? '+' : ''}
      {formatPercent(d, 0)} vs periodo anterior
    </span>
  )
}

type Periodo = ReturnType<typeof dineroDelPeriodo>

function TuDinero({
  ahora,
  antes,
  comision,
  futura,
}: {
  ahora: Periodo
  antes: Periodo | null
  comision: ReturnType<typeof comisionPorEstado>
  futura: ReturnType<typeof comisionFutura> | null | undefined
}) {
  const partes = [
    { nombre: 'Pagada', n: comision.pagada, color: TONO.verde },
    { nombre: 'Por pagar', n: comision.porPagar, color: TONO.marca },
    { nombre: 'Por aprobar', n: comision.porAprobar, color: TONO.tenue },
  ]
  const resto = [
    { nombre: 'Cierres', valor: formatNumber(ahora.cierres), ahora: ahora.cierres, antes: antes?.cierres },
    { nombre: 'Facturación', valor: sinDecimales(ahora.vendido), ahora: ahora.vendido, antes: antes?.vendido },
    {
      nombre: 'Cash Collected medio',
      valor: ahora.medio === null ? 'Sin dato' : sinDecimales(ahora.medio),
      ahora: ahora.medio,
      antes: antes?.medio,
    },
  ]
  return (
    <section className="dashboard-card grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" aria-label="Tu dinero">
      <div className="p-5 sm:p-6">
        <h2 className="text-sm text-muted-foreground">Cash Collected de tus ventas</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{sinDecimales(ahora.cobrado)}</p>
        <Frente ahora={ahora.cobrado} antes={antes?.cobrado} />
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-3">
          {resto.map((x) => (
            <div key={x.nombre}>
              <dt className="text-sm text-muted-foreground">{x.nombre}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{x.valor}</dd>
              <dd>
                <Frente ahora={x.ahora} antes={x.antes} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-t border-border p-5 sm:p-6 lg:border-l lg:border-t-0">
        <h2 className="text-sm text-muted-foreground">Tu comisión</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{sinDecimales(comision.total)}</p>
        <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
          {partes
            .filter((p) => p.n > 0)
            .map((p) => (
              <span key={p.nombre} style={{ flexGrow: p.n, flexBasis: 0, background: p.color }} />
            ))}
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          {partes.map((p) => (
            <div key={p.nombre} className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />
              <dt className="flex-1 text-muted-foreground">{p.nombre}</dt>
              <dd className="tabular-nums text-foreground">{sinDecimales(p.n)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 border-t border-border pt-4 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-medium text-foreground">Comisión futura</h3>
            <span className="font-semibold tabular-nums text-foreground">
              {futura === undefined ? '…' : futura === null ? 'No se pudo leer' : sinDecimales(futura.total)}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Cuando se cobren las cuotas que faltan de estas ventas.
          </p>
          {!!futura?.meses.length && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {futura.meses.map((m) => (
                <li key={m.mes}>
                  <span className="text-muted-foreground">{monthLabel(m.mes)}</span>{' '}
                  <span className="tabular-nums text-foreground">{sinDecimales(m.importe)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

const CANAL: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' }
const canalLegible = (c: string) => CANAL[c] ?? c.charAt(0).toUpperCase() + c.slice(1)
const ORIGEN: Record<string, string> = {
  apertura: 'Escribimos nosotros primero',
  privado: 'Nos escribieron por privado',
  comentario: 'Comentaron una publicación',
  seguidor: 'Nos empezaron a seguir',
}
const oRaya = (n: number | null) => (n === null ? 'Sin dato' : formatNumber(n))

function DeDondeVienen({ porCanal, porOrigen, parcial, href }: Conversaciones & { href: string }) {
  const canales = [...porCanal]
  for (const canal of ['instagram', 'tiktok'])
    if (!canales.some((c) => c.canal === canal))
      canales.push({
        canal,
        aperturas: 0,
        iniciadas: 0,
        leadEscribio: 0,
        atendidas: 0,
        continuaron: 0,
        cualificadas: 0,
        conEnlace: 0,
        agendadas: 0,
        ventas: 0,
      })
  const total = porCanal.reduce((s, c) => s + c.iniciadas, 0)
  const origenes = porOrigen.filter((o) => o.iniciadas > 0).sort((a, b) => b.iniciadas - a.iniciadas)
  return (
    <section className="dashboard-card" aria-labelledby="conversaciones">
      <div className="flex flex-wrap items-baseline justify-between gap-2 p-5 pb-0 sm:p-6 sm:pb-0">
        <div>
          <h2 id="conversaciones" className="text-lg font-semibold text-foreground">
            Conversaciones: {formatNumber(total)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Todas las de la cuenta: todavía no se asignan por persona.
            {parcial && ' Hay más de las que se leen de una vez; elige un periodo más corto.'}
          </p>
        </div>
        <Link href={href} className="text-sm font-medium text-brand-400 underline-offset-2 hover:underline">
          Abrir conversaciones
        </Link>
      </div>
      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="overflow-x-auto">
          <table data-fija className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 text-left font-medium">
                  Canal
                </th>
                {['Conversaciones', 'Aperturas', 'Contestaron', 'Con enlace', 'Agendaron'].map((t) => (
                  <th key={t} scope="col" className="px-2 py-2 text-right font-medium">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {canales.map((c) => (
                <tr key={c.canal} className="border-b border-border/50 last:border-0">
                  <th scope="row" className="py-3 pr-3 text-left font-medium text-foreground">
                    {canalLegible(c.canal)}
                  </th>
                  {[c.iniciadas, c.aperturas, c.leadEscribio, c.conEnlace, c.agendadas].map((n, i) => (
                    <td key={i} className="px-2 py-3 text-right tabular-nums">
                      {oRaya(n)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h3 className="text-sm font-medium text-foreground">Cómo empezaron</h3>
          {origenes.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Ninguna conversación empezó en este periodo.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {origenes.map((o) => (
                <li key={o.origen}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-foreground">{ORIGEN[o.origen] ?? o.origen}</span>
                    <span className="tabular-nums text-foreground">{formatNumber(o.iniciadas)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden>
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${(o.iniciadas / origenes[0].iniciadas) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

const COLUMNAS = ['Persona', 'Llamada', 'Resultado', 'Nota del closer', 'Cobrado']

function ListaAgendas({ filas, closers }: { filas: ReturnType<typeof filasDeAgendas>; closers: Map<string, string> }) {
  const ficha = useFicha()
  const [estado, setEstado] = useState<EstadoAgenda | 'todas'>('todas')
  const [vistas, setVistas] = useState(POR_PAGINA)
  const cuantas = (e: EstadoAgenda) => filas.filter((f) => f.estado === e).length
  const elegidas = estado === 'todas' ? filas : filas.filter((f) => f.estado === estado)
  return (
    <section className="space-y-3" aria-labelledby="lista-agendas">
      <h2 id="lista-agendas" className="text-lg font-semibold text-foreground">
        Quién ha agendado contigo
      </h2>
      <Chips
        etiqueta="Resultado"
        valor={estado}
        onCambio={(v) => {
          setEstado(v)
          setVistas(POR_PAGINA)
        }}
        opciones={[
          { key: 'todas' as const, label: 'Todas', n: filas.length },
          ...ORDEN.map((e) => ({ key: e, label: PLURAL[e], n: cuantas(e) })).filter((o) => o.n > 0),
        ]}
      />
      <Tabla columnas={COLUMNAS} minimo="min-w-[820px]">
        {elegidas.length === 0 ? (
          <FilaVacia columnas={COLUMNAS.length}>No tienes agendas en este periodo.</FilaVacia>
        ) : (
          elegidas.slice(0, vistas).map((f) => {
            const href = ficha(f.contact_id, 'appointments')
            const resultado = f.result && f.result !== 'no_show' ? RESULTADO_LABELS[f.result as Resultado] : null
            return (
              <FilaFicha key={f.id} href={href}>
                <td className="max-w-60 p-3">
                  <Persona href={href} nombre={f.contacto ?? 'Sin nombre'} />
                </td>
                <td className="whitespace-nowrap p-3">
                  <p>{fecha(f.appointment_datetime)}</p>
                  <p className="text-xs text-muted-foreground">
                    {f.closer_id ? `con ${closers.get(f.closer_id) ?? 'un closer de baja'}` : 'Sin closer'}
                  </p>
                </td>
                <td className="p-3">
                  <Estado tono={TONO_ESTADO[f.estado]}>{ESTADOS_AGENDA[f.estado]}</Estado>
                </td>
                <td className="max-w-80 p-3">
                  {resultado && f.estado !== 'cierre' && <p className="text-xs text-muted-foreground">{resultado}</p>}
                  <p className="line-clamp-2" title={f.notes ?? undefined}>
                    {f.notes?.trim() || (resultado ? '' : <span className="text-muted-foreground">—</span>)}
                  </p>
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {f.estado === 'cierre' ? (
                    <>
                      {sinDecimales(f.cobrado)}{' '}
                      <span className="text-muted-foreground">de {sinDecimales(f.vendido)}</span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </FilaFicha>
            )
          })
        )}
      </Tabla>
      {elegidas.length > vistas && (
        <Button variant="outline" onClick={() => setVistas((n) => n + POR_PAGINA * 2)}>
          Ver más ({formatNumber(elegidas.length - vistas)})
        </Button>
      )}
    </section>
  )
}
