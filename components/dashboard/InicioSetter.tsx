'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { EmbudoVentas } from '@/components/analitica/EmbudoVentas'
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
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { RESULTADO_LABELS, type Resultado } from '@/lib/agenda/marcado'
import { cuentaComoVenta } from '@/lib/analytics'
import type { FilaCanalEmbudo, FilaOrigenEmbudo } from '@/lib/conversaciones/embudo'
import {
  agendasDelPeriodo,
  comisionPorEstado,
  ESTADOS_AGENDA,
  filasDeAgendas,
  type CitaSetter,
  type ComisionSetter,
  type EstadoAgenda,
  type VentaSetter,
} from '@/lib/dashboard/setter'
import { businessToday } from '@/lib/dates/business'
import { DEFAULT_PERIOD, getPeriodRange, inPeriod, type PeriodPreset } from '@/lib/filters/period'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { pasosEmbudo } from '@/lib/metrics/embudo-ventas'
import { medirResultado } from '@/lib/metrics/resultado-agendas'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import { useTenant, useTenantId, type SesionTenant } from '@/lib/tenant-context'
import { tenantActiveUsers } from '@/lib/users'
import { formatNumber } from '@/lib/utils'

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
type Dinero = { ventas: VentaSetter[]; comisiones: Comision[]; closers: Map<string, string> }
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
            'id, contact_id, appointment_id, sale_date, gross_amount, status, reservation_completed_at, payment_plans(method), collections(gross_amount, status, collected_at)'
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
      tenantActiveUsers(sb, tenantId),
    ]).then(([v, c, equipo]) => {
      if (!vivo) return
      const error = !!v.error || !!c.error
      setFallo((f) => ({ ...f, dinero: error }))
      if (error) return setDinero(null)
      type VentaCruda = Omit<VentaSetter, 'cuenta' | 'cobros'> & {
        status: string
        reservation_completed_at: string | null
        payment_plans?: unknown
        collections: { gross_amount: number | string; status: string; collected_at: string | null }[] | null
      }
      setDinero({
        ventas: ((v.data ?? []) as unknown as VentaCruda[]).map((s) => ({
          id: s.id,
          contact_id: s.contact_id,
          appointment_id: s.appointment_id,
          sale_date: s.sale_date,
          gross_amount: Number(s.gross_amount ?? 0),
          cuenta: cuentaComoVenta({ ...s, payment_plan_method: metodoDePlan(s) } as never),
          cobros: (s.collections ?? [])
            .filter((x) => x.status === 'collected')
            .map((x) => ({ gross_amount: Number(x.gross_amount ?? 0), collected_at: x.collected_at })),
        })),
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

  const agendas = useMemo(() => (citas ? agendasDelPeriodo(citas) : null), [citas])
  const filas = useMemo(() => (agendas && dinero ? filasDeAgendas(agendas, dinero.ventas) : null), [agendas, dinero])
  const resultado = useMemo(() => (agendas ? medirResultado(agendas) : null), [agendas])
  const cifras = useMemo(() => {
    if (!dinero) return null
    const ventas = dinero.ventas.filter((v) => v.cuenta && inPeriod(v.sale_date, rango))
    return {
      cierres: ventas.length,
      vendido: ventas.reduce((s, v) => s + v.gross_amount, 0),
      cobrado: dinero.ventas
        .flatMap((v) => v.cobros)
        .filter((c) => inPeriod(c.collected_at, rango))
        .reduce((s, c) => s + c.gross_amount, 0),
      comision: comisionPorEstado(dinero.comisiones.filter((c) => inPeriod(c.created_at, rango))),
    }
  }, [dinero, rango])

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
          <TuDinero {...cifras} />
          <EmbudoVentas
            titulo="Tus agendas"
            asistencia="Tu asistencia"
            pasos={pasosEmbudo({
              agendas: resultado.agendas,
              asistencias: resultado.asistidas,
              ofertas: 0,
              ventas: cifras.cierres,
              motivoOfertas: 'La oferta la marca el closer.',
            }).filter((p) => p.clave !== 'ofertas')}
            resultado={resultado}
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

function TuDinero({
  cobrado,
  vendido,
  cierres,
  comision,
}: {
  cobrado: number
  vendido: number
  cierres: number
  comision: ReturnType<typeof comisionPorEstado>
}) {
  const partes = [
    { nombre: 'Pagada', n: comision.pagada, color: TONO.verde },
    { nombre: 'Por pagar', n: comision.porPagar, color: TONO.marca },
    { nombre: 'Por aprobar', n: comision.porAprobar, color: TONO.tenue },
  ]
  return (
    <section className="dashboard-card grid sm:grid-cols-2" aria-label="Tu dinero">
      <div className="p-5 sm:p-6">
        <h2 className="text-sm text-muted-foreground">Cash Collected de tus agendas</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{sinDecimales(cobrado)}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {cierres === 0
            ? 'Sin cierres en este periodo.'
            : `${formatNumber(cierres)} ${cierres === 1 ? 'cierre' : 'cierres'} por ${sinDecimales(vendido)}.`}
        </p>
      </div>
      <div className="border-t border-border p-5 sm:border-l sm:border-t-0 sm:p-6">
        <h2 className="text-sm text-muted-foreground">Tu comisión</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{sinDecimales(comision.total)}</p>
        <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
          {partes
            .filter((p) => p.n > 0)
            .map((p) => (
              <span key={p.nombre} style={{ flexGrow: p.n, flexBasis: 0, background: p.color }} />
            ))}
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {partes.map((p) => (
            <div key={p.nombre} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />
              <dt className="text-muted-foreground">{p.nombre}</dt>
              <dd className="tabular-nums text-foreground">{sinDecimales(p.n)}</dd>
            </div>
          ))}
        </dl>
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
