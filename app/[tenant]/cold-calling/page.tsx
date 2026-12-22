'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { ESTADO_EVIDENCIA_LABEL } from '@/lib/cold-calling/evidencia-reglas'
import {
  CLASE_TONO,
  textoTramos,
  type Estado,
  type Lead,
  type ManagerResponse,
  type StatsCaller,
} from '@/components/cold-calling/tipos'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

// Móvil: botones de 44 px y campos de 16 px (iOS no hace zoom al enfocar).
const BOTON_TACTIL = 'min-h-11 sm:min-h-0'

// PANEL DEL EQUIPO DE COLD CALLING.
//
// Lo que necesita quien reparte y supervisa: cómo va cada cold caller, qué leads se están quedando
// fríos, qué ha pasado últimamente y cuánto dinero hay en juego. Solo lectura salvo cuatro acciones:
// repartir una tanda, reasignar un lead con motivo, recalcular comisiones y atribuir una venta
// al lanzamiento activo con motivo (CC-4).
//
// Se refresca al volver a la pestaña y con el botón, nunca con un temporizador: el panel no cambia
// solo y un sondeo continuo no cabe en el plan gratuito de la base de datos.

export default function ColdCallingPanelPage() {
  return (
    <Suspense fallback={<Esqueleto />}>
      <Panel />
    </Suspense>
  )
}

function Esqueleto() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando el panel de cold calling">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

const Kpi = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="dashboard-card p-4">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</p>
    {hint && <p className="mt-0.5 text-2xs text-muted-foreground">{hint}</p>}
  </div>
)

function Panel() {
  const tenant = useTenant()
  const router = useRouter()
  const sp = useSearchParams()
  const launchParam = sp.get('launch')
  const base = `/api/${tenant}/evergreen/cold-calling/manager`

  const [data, setData] = useState<ManagerResponse | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [accion, setAccion] = useState<string | null>(null)
  const [reasignar, setReasignar] = useState<{ lead: Lead; caller: string } | null>(null)
  const [motivoAtribucion, setMotivoAtribucion] = useState('')
  const abort = useRef<AbortController | null>(null)

  const cargar = useCallback(
    async (silencioso = false) => {
      abort.current?.abort()
      const ac = new AbortController()
      abort.current = ac
      if (!silencioso) setCargando(true)
      setError(null)
      try {
        const p = new URLSearchParams()
        if (launchParam) p.set('launch', launchParam)
        const r = await fetch(p.size ? `${base}?${p}` : base, { signal: ac.signal })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudo cargar el panel')
        setData(j as ManagerResponse)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'Error de conexión')
      } finally {
        if (abort.current === ac) setCargando(false)
      }
    },
    [base, launchParam]
  )

  useEffect(() => {
    void cargar()
    return () => abort.current?.abort()
  }, [cargar])

  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible' && !reasignar) void cargar(true)
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [cargar, reasignar])

  const estadoPorId = new Map<string, Estado>((data?.estados ?? []).map((e) => [e.id, e]))
  const activo = (data?.lanzamientos ?? []).find((l) => l.abierto) ?? null

  const mandar = async (cuerpo: Record<string, unknown>, clave: string) => {
    setAccion(clave)
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(j.error || 'No se pudo completar la acción')
        return null
      }
      return j as Record<string, unknown>
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error de conexión')
      return null
    } finally {
      setAccion(null)
    }
  }

  const repartir = async (caller: StatsCaller) => {
    // El lanzamiento que se está viendo: sin él el servidor reparte del lanzamiento por defecto, que puede ser otro.
    const j = await mandar(
      { accion: 'repartir', callerId: caller.callerId, launch: data?.launch?.id },
      `repartir:${caller.callerId}`
    )
    if (!j) return
    const n = typeof j.asignados === 'number' ? j.asignados : 0
    if (n > 0) toast.success(`${formatNumber(n)} leads para ${caller.nombre}`)
    else toast.info('No quedan leads por repartir en este lanzamiento')
    await cargar(true)
  }

  const sincronizar = async () => {
    const j = await mandar({ accion: 'sincronizar' }, 'sincronizar')
    if (!j) return
    toast.success('Comisiones recalculadas')
    await cargar(true)
  }

  const verCaptura = async (id: string) => {
    const j = await mandar({ accion: 'captura_url', id }, `cap-url:${id}`)
    const url = typeof j?.url === 'string' ? j.url : null
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const revisarCaptura = async (id: string, decision: 'aprobada' | 'rechazada') => {
    const j = await mandar({ accion: 'captura_revisar', id, decision }, `cap:${id}`)
    if (!j) return
    toast.success(decision === 'aprobada' ? 'Captura aprobada' : 'Captura rechazada')
    await cargar(true)
  }

  const descartarCaptura = async (id: string) => {
    const j = await mandar({ accion: 'captura_descartar', id }, `cap-desc:${id}`)
    if (!j) return
    toast.success('Captura pendiente quitada')
    await cargar(true)
  }

  const atribuirVenta = async (saleId: string) => {
    if (!activo) return
    const motivo = motivoAtribucion.trim()
    if (!motivo) {
      toast.info('Escribe el motivo antes de atribuir la venta')
      return
    }
    const j = await mandar({ accion: 'atribuir_venta', saleId, launchId: activo.id, motivo }, `atribuir:${saleId}`)
    if (!j) return
    toast.success(`Venta atribuida a ${activo.label}`)
    setMotivoAtribucion('')
    await cargar(true)
  }

  // Sin datos previos, el error ocupa la pantalla. Con datos ya cargados, un fallo de recarga (cambio de pestaña, red
  // inestable, tras repartir) se muestra como aviso y NO borra el panel.
  if (error && !data) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-red-500">{error}</p>
        <Button variant="outline" size="sm" className={BOTON_TACTIL} onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    )
  }

  if (cargando && !data) return <Esqueleto />

  if (!data) return null

  const { lanzamientos, launch, ajustes, stats, totales, atencion, actividad, ventas, dinero, hayTramos } = data
  const ventasAtribuibles = (ventas ?? []).filter((v) => activo && (v.attributedLaunchId ?? v.launchId) !== activo.id)

  return (
    <div className="space-y-6">
      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400"
          role="alert"
        >
          <span>No se pudo actualizar el panel: {error}. Lo que ves puede no ser lo último.</span>
          <Button variant="outline" size="sm" className={BOTON_TACTIL} onClick={() => void cargar(true)}>
            Reintentar
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Panel de cold calling</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Actividad del equipo, leads que se enfrían y comisiones del lanzamiento.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lanzamientos.length > 1 && (
            <select
              value={launch?.id ?? ''}
              onChange={(e) => router.replace(`/${tenant}/cold-calling?launch=${e.target.value}`)}
              aria-label="Lanzamiento"
              className="min-h-11 rounded-md border border-border bg-card px-2 py-1.5 text-base text-foreground sm:min-h-0 sm:text-sm"
            >
              {lanzamientos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label} · {l.fecha}
                  {l.abierto ? '' : ` (${l.estado})`}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            size="sm"
            className={BOTON_TACTIL}
            onClick={() => void cargar(true)}
            disabled={cargando}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Actualizar
          </Button>
        </div>
      </div>

      {!launch ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No hay ningún lanzamiento abierto. Cuando abras uno en{' '}
          <Link href={`/${tenant}/lanzamiento`} className="text-brand-400 hover:underline">
            Lanzamientos
          </Link>
          , desde aquí podrás repartir sus leads.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Leads repartidos" value={formatNumber(totales?.asignados ?? 0)} hint={launch.label} />
            <Kpi label="Por llamar" value={formatNumber(totales?.porLlamar ?? 0)} hint="sin tocar todavía" />
            <Kpi label="Confirmados" value={formatNumber(totales?.confirmados ?? 0)} />
            <Kpi label="Ventas" value={formatNumber(totales?.ventas ?? 0)} hint="atribuidas a cold calling" />
          </div>

          {totales?.truncado && (
            <p className="text-xs text-amber-500">
              El lanzamiento tiene más leads de los que se leen de una vez: los totales son un mínimo.
            </p>
          )}

          <section className="dashboard-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Comisiones del lanzamiento</h2>
              {hayTramos ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className={BOTON_TACTIL}
                  onClick={() => void sincronizar()}
                  disabled={accion === 'sincronizar'}
                >
                  {accion === 'sincronizar' ? 'Recalculando…' : 'Sincronizar comisiones'}
                </Button>
              ) : null}
            </div>
            {hayTramos && dinero ? (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Firme</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{formatCurrency(dinero.firme)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">En ventana</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {formatCurrency(dinero.enVentana)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Ventas</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">{formatNumber(dinero.ventas)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Sin importe</p>
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {formatNumber(dinero.sinImporte)}
                    </p>
                  </div>
                </div>
                <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
                  {textoTramos(ajustes.tramos, (n) => formatCurrency(n)).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                {dinero.sinImporte > 0 && (
                  <p className="mt-2 text-xs text-amber-500">
                    Hay ventas sin importe leído: no se les puede asignar comisión todavía.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Sin tramos configurados, las ventas de cold calling no generan comisión. Los tramos los cambia quien
                administra la subcuenta o un director.
              </p>
            )}
          </section>

          <section className="dashboard-card p-5">
            <h2 className="text-sm font-semibold text-foreground">Equipo</h2>
            {(stats ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No hay cold callers activas en esta subcuenta.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-2 font-medium">Cold caller</th>
                      <th className="px-2 py-2 text-right font-medium">Asignados</th>
                      <th className="px-2 py-2 text-right font-medium">Por llamar</th>
                      <th className="px-2 py-2 text-right font-medium">Llamados</th>
                      <th className="px-2 py-2 text-right font-medium">Contactados</th>
                      <th className="px-2 py-2 text-right font-medium">Confirmados</th>
                      <th className="px-2 py-2 text-right font-medium">Ventas</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {(stats ?? []).map((s) => (
                      <tr key={s.callerId} className="border-b border-border/60 last:border-0">
                        <td className="px-2 py-2 text-foreground">
                          {s.nombre}
                          {!s.activa && <span className="ml-2 text-2xs text-muted-foreground">inactiva</span>}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.asignados)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.porLlamar)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.llamados)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.contactados)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.confirmados)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(s.ventas)}</td>
                        <td className="px-2 py-2 text-right">
                          {launch.abierto && s.activa && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className={BOTON_TACTIL}
                              disabled={accion !== null}
                              onClick={() => void repartir(s)}
                            >
                              {accion === `repartir:${s.callerId}`
                                ? 'Repartiendo…'
                                : `Repartir ${formatNumber(ajustes.tanda)}`}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!launch.abierto && (
              <p className="mt-2 text-xs text-muted-foreground">
                Este lanzamiento está cerrado: se consulta, pero no se reparten leads.
              </p>
            )}
          </section>

          <section className="dashboard-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Necesitan atención</h2>
              <p className="text-2xs text-muted-foreground">
                Recordatorios vencidos o sin moverse en {data.diasInactivo ?? 7} días
              </p>
            </div>
            {(atencion ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Nada pendiente: ningún lead se ha quedado frío.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-2 font-medium">Lead</th>
                      <th className="px-2 py-2 font-medium">Cold caller</th>
                      <th className="px-2 py-2 font-medium">Motivo</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {(atencion ?? []).map((a) => (
                      <tr key={a.id} className="border-b border-border/60 last:border-0">
                        <td className="px-2 py-2 text-foreground">
                          {a.nombre}
                          {a.phone && <span className="ml-2 text-xs text-muted-foreground">{a.phone}</span>}
                        </td>
                        <td className="px-2 py-2 text-muted-foreground">{a.caller}</td>
                        <td className="px-2 py-2">
                          <span className="text-xs text-amber-600 dark:text-amber-400">
                            {a.motivo === 'recordatorio_vencido'
                              ? 'Recordatorio vencido'
                              : `Sin actividad ${data.diasInactivo ?? 7} días`}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className={BOTON_TACTIL}
                            onClick={() => setReasignar({ lead: a, caller: a.caller })}
                          >
                            Reasignar
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="dashboard-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">Capturas de llamada</h2>
              <p className="text-2xs text-muted-foreground">Se revisan a mano, sin IA</p>
            </div>
            {(data.evidencias ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No hay capturas de llamada en este lanzamiento.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-2 font-medium">Lead</th>
                      <th className="px-2 py-2 font-medium">Cold caller</th>
                      <th className="px-2 py-2 font-medium">Captura</th>
                      <th className="px-2 py-2 font-medium">Estado</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {(data.evidencias ?? []).map((ev) => (
                      <tr key={ev.id} className="border-b border-border/60 last:border-0">
                        <td className="px-2 py-2 text-foreground">{ev.lead}</td>
                        <td className="px-2 py-2 text-muted-foreground">{ev.caller}</td>
                        <td className="px-2 py-2">
                          <span className="block max-w-[220px] truncate text-foreground">{ev.fileName}</span>
                          <span className="text-2xs text-muted-foreground">{formatDateTime(ev.createdAt)}</span>
                        </td>
                        <td className="px-2 py-2">
                          <span
                            className={cn(
                              'rounded border px-1.5 py-0.5 text-2xs',
                              CLASE_TONO[
                                ev.status === 'pendiente'
                                  ? 'aviso'
                                  : ev.status === 'subida'
                                    ? 'info'
                                    : ev.status === 'aprobada'
                                      ? 'bien'
                                      : 'mal'
                              ]
                            )}
                          >
                            {ESTADO_EVIDENCIA_LABEL[ev.status]}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {ev.status !== 'pendiente' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className={BOTON_TACTIL}
                                disabled={accion === `cap-url:${ev.id}`}
                                onClick={() => void verCaptura(ev.id)}
                              >
                                Ver
                              </Button>
                            )}
                            {ev.status === 'pendiente' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className={BOTON_TACTIL}
                                disabled={accion !== null}
                                onClick={() => void descartarCaptura(ev.id)}
                              >
                                Quitar
                              </Button>
                            )}
                            {ev.status === 'subida' && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={BOTON_TACTIL}
                                  disabled={accion !== null}
                                  onClick={() => void revisarCaptura(ev.id, 'aprobada')}
                                >
                                  Aprobar
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className={BOTON_TACTIL}
                                  disabled={accion !== null}
                                  onClick={() => void revisarCaptura(ev.id, 'rechazada')}
                                >
                                  Rechazar
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="dashboard-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Últimos movimientos</h2>
              {(actividad ?? []).length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Todavía no hay actividad en este lanzamiento.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {(actividad ?? []).map((x) => {
                    const est = x.status ? estadoPorId.get(x.status) : undefined
                    return (
                      <li key={x.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                        <span className="tabular-nums text-muted-foreground">{formatDateTime(x.cuando)}</span>
                        <span className="text-foreground">{x.lead}</span>
                        <span className="text-muted-foreground">· {x.caller}</span>
                        {est && (
                          <span className={cn('rounded border px-1.5 py-0.5 text-2xs', CLASE_TONO[est.tono])}>
                            {est.label}
                          </span>
                        )}
                        {x.porOtraPersona && <span className="text-2xs text-muted-foreground">por {x.actor}</span>}
                        {x.nota && <span className="w-full text-xs text-muted-foreground">{x.nota}</span>}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="dashboard-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Ventas del lanzamiento</h2>
              {activo && ventasAtribuibles.length > 0 && (
                <div className="mt-3 space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
                  <label className="block text-xs text-muted-foreground" htmlFor="motivo-atribucion-venta">
                    Motivo de la reatribución (obligatorio para mover una venta)
                    <input
                      id="motivo-atribucion-venta"
                      type="text"
                      value={motivoAtribucion}
                      onChange={(e) => setMotivoAtribucion(e.target.value)}
                      maxLength={2000}
                      placeholder="Ej.: la venta vino del seguimiento de la campaña actual"
                      className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:text-sm"
                    />
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Se atribuye a {activo.label}. Solo cambia el informe del lanzamiento: la fecha, el importe y la
                    comisión no cambian.
                  </p>
                </div>
              )}
              {(ventas ?? []).length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Ninguna venta atribuida a este lanzamiento.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border/60">
                  {(ventas ?? []).map((v) => {
                    const reatribuible = activo && (v.attributedLaunchId ?? v.launchId) !== activo.id
                    const reatribuida = v.attributedLaunchId && v.attributedLaunchId !== v.launchId
                    return (
                      <li key={v.saleId} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="text-sm font-medium text-foreground">{v.lead}</p>
                          <p className="text-sm font-semibold tabular-nums text-foreground">
                            {formatCurrency(v.importe)}
                          </p>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {v.caller} · {formatDateTime(v.fecha)}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {reatribuible && activo && (
                            <Button
                              variant="outline"
                              size="sm"
                              className={BOTON_TACTIL}
                              disabled={accion !== null || !motivoAtribucion.trim()}
                              title={motivoAtribucion.trim() ? '' : 'Escribe antes el motivo'}
                              onClick={() => void atribuirVenta(v.saleId)}
                            >
                              {accion === `atribuir:${v.saleId}` ? 'Atribuyendo…' : `Atribuir a ${activo.label}`}
                            </Button>
                          )}
                          {reatribuida && (
                            <span className="text-2xs text-muted-foreground">Atribuida a este lanzamiento</span>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {reasignar && (
        <ReasignarLead
          base={base}
          callers={data.callers}
          lead={reasignar.lead}
          caller={reasignar.caller}
          onClose={() => setReasignar(null)}
          onHecho={() => {
            setReasignar(null)
            void cargar(true)
          }}
        />
      )}
    </div>
  )
}

function ReasignarLead({
  base,
  callers,
  lead,
  caller,
  onClose,
  onHecho,
}: {
  base: string
  callers: { id: string; nombre: string; activa: boolean }[]
  lead: Lead
  caller: string
  onClose: () => void
  onHecho: () => void
}) {
  const [callerId, setCallerId] = useState(callers[0]?.id ?? '')
  const [motivo, setMotivo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const enviar = async () => {
    if (!callerId) {
      setError('Elige a quién se lo pasas')
      return
    }
    if (!motivo.trim()) {
      setError('Escribe por qué se reasigna: queda en la actividad del lead')
      return
    }
    setGuardando(true)
    setError('')
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'reasignar', id: lead.id, callerId, motivo }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        setError(j.error || 'No se pudo reasignar')
        return
      }
      toast.success('Lead reasignado')
      onHecho()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Reasignar lead"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Reasignar {lead.nombre}</h2>
            <p className="mt-0.5 text-2xs text-muted-foreground">Ahora lo lleva {caller}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center px-2 text-xs text-muted-foreground hover:text-foreground sm:min-h-0"
          >
            Cerrar
          </button>
        </div>
        <label htmlFor="cc-reasignar-caller" className="mt-3 block text-xs text-muted-foreground">
          Nueva cold caller
        </label>
        <select
          id="cc-reasignar-caller"
          value={callerId}
          onChange={(e) => setCallerId(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-md border border-border bg-background px-2 py-1.5 text-base text-foreground sm:min-h-0 sm:text-sm"
        >
          {callers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
              {c.activa ? '' : ' (inactiva)'}
            </option>
          ))}
        </select>
        <label htmlFor="cc-reasignar-motivo" className="mt-3 block text-xs text-muted-foreground">
          Motivo
        </label>
        <textarea
          id="cc-reasignar-motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={3}
          placeholder="No la ha llamado en una semana, está de baja…"
          className="mt-1 min-h-11 w-full rounded-md border border-border bg-background px-2 py-1.5 text-base text-foreground sm:min-h-0 sm:text-sm"
        />
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" className={BOTON_TACTIL} onClick={onClose} disabled={guardando}>
            Cancelar
          </Button>
          <Button size="sm" className={BOTON_TACTIL} onClick={() => void enviar()} disabled={guardando}>
            {guardando ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            Reasignar
          </Button>
        </div>
      </div>
    </div>
  )
}
