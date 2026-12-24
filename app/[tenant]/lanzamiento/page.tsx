'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, CalendarPlus, Info, Plug, RefreshCw, Rocket } from 'lucide-react'
import { toast } from 'sonner'
import { AsistenteActivacion } from '@/components/lanzamiento/AsistenteActivacion'
import { Estado, MenuFila, Persona, Tabla } from '@/components/cobros/tabla'
import {
  CalendarioLanzamientos,
  type AccionCalendario,
  type Dialogo,
} from '@/components/lanzamiento/CalendarioLanzamientos'
import { ConexionGhl } from '@/components/lanzamiento/ConexionGhl'
import { FichaLead } from '@/components/lanzamiento/FichaLead'
import { FilasLeads } from '@/components/lanzamiento/FilasLeads'
import { GraficaApuntados } from '@/components/lanzamiento/GraficaApuntados'
import { NavLanzamiento } from '@/components/lanzamiento/NavLanzamiento'
import { TablaLeads } from '@/components/lanzamiento/TablaLeads'
import {
  diaEvento,
  tonoBuenos,
  tonoNota,
  type ConexionResponse,
  type LeadDetalle,
  type PanelResponse,
} from '@/components/lanzamiento/tipos'
import {
  Aviso,
  BarraPct,
  EmbudoCinta,
  Plegado,
  Tarjeta,
  parteDe,
  type EtapaCinta,
} from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { activacionCompleta, pasosActivacion, type PasoActivacion } from '@/lib/launch/conexion'
import { useTenant } from '@/lib/tenant-context'
import { formatDateTime, formatNumber, formatPercent } from '@/lib/utils'

// PANEL DE LANZAMIENTOS.
//
// El calendario vive en `launches` (por subcuenta) y el lanzamiento ABIERTO decide a qué lanzamiento
// se apuntan los leads nuevos del webhook de GHL. Esta pantalla hace tres cosas, en este orden:
//   1. Guía la activación (programar → abrir → conectar GHL → probar) con el estado real de cada paso.
//   2. Enseña los datos del lanzamiento que se está viendo: el abierto o uno pasado (`?launch=`).
//   3. Da las direcciones del webhook para GHL sin salir de aquí (plegado «Conexión con GHL»).
//
// ESTADOS, pintados distinto a propósito: cargando (esqueleto), no se pudo leer (error con
// Reintentar), sin lanzamiento (hueco, no cero) y datos. Un error de una ACCIÓN no es un error de
// carga: sale como aviso y deja el panel donde estaba — antes compartían estado y un 403 al pulsar
// un botón borraba el calendario y las métricas.

function verConexion() {
  const caja = document.getElementById('conexion') as HTMLDetailsElement | null
  if (!caja) return
  caja.open = true
  caja.scrollIntoView({ behavior: 'smooth' })
}

export default function LanzamientoPage() {
  return (
    <Suspense fallback={<Esqueleto />}>
      <Panel />
    </Suspense>
  )
}

function Esqueleto() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Cargando lanzamientos">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

function Panel() {
  const tenant = useTenant()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const launchParam = sp.get('launch')
  const todos = sp.get('tab') === 'leads'

  const [data, setData] = useState<PanelResponse | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [ejecutando, setEjecutando] = useState(false)
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const [lead, setLead] = useState<LeadDetalle | null>(null)
  const [conexion, setConexion] = useState<ConexionResponse | null>(null)
  const [cargandoConexion, setCargandoConexion] = useState(true)
  const [errorConexion, setErrorConexion] = useState<string | null>(null)
  const abortPanel = useRef<AbortController | null>(null)
  const abortConexion = useRef<AbortController | null>(null)
  const base = `/api/${tenant}/evergreen/lanzamiento`

  const irA = useCallback(
    (cambios: Record<string, string | null>) => {
      const next = new URLSearchParams(sp.toString())
      for (const [k, v] of Object.entries(cambios)) {
        if (v === null) next.delete(k)
        else next.set(k, v)
      }
      const qs = next.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [router, pathname, sp]
  )

  const cargar = useCallback(async () => {
    abortPanel.current?.abort()
    const ac = new AbortController()
    abortPanel.current = ac
    setCargando(true)
    setErrorCarga(null)
    try {
      const r = await fetch(launchParam ? `${base}?launch=${encodeURIComponent(launchParam)}` : base, {
        signal: ac.signal,
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo cargar el lanzamiento')
      setData(j as PanelResponse)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      // Se conserva lo último que se leyó bien: un fallo al recargar no vacía la pantalla.
      setErrorCarga(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      if (abortPanel.current === ac) setCargando(false)
    }
  }, [base, launchParam])

  const cargarConexion = useCallback(async () => {
    abortConexion.current?.abort()
    const ac = new AbortController()
    abortConexion.current = ac
    setCargandoConexion(true)
    setErrorConexion(null)
    try {
      const r = await fetch(`${base}/conexion`, { signal: ac.signal })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo leer la conexión')
      setConexion(j as ConexionResponse)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      setErrorConexion(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      if (abortConexion.current === ac) setCargandoConexion(false)
    }
  }, [base])

  useEffect(() => {
    void cargar()
    return () => abortPanel.current?.abort()
  }, [cargar])

  useEffect(() => {
    void cargarConexion()
    return () => abortConexion.current?.abort()
  }, [cargarConexion])

  const recargar = () => {
    void cargar()
    void cargarConexion()
  }

  const accion = async (a: AccionCalendario): Promise<boolean> => {
    setEjecutando(true)
    try {
      const r = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(a),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(j.error || 'No se pudo ejecutar la acción')
        return false
      }
      if (a.accion === 'abrir') {
        const movidos = Number(j.movidos ?? 0)
        toast.success(
          `${j.nuevo?.label ?? 'Lanzamiento'} abierto.` +
            (movidos > 0 ? ` ${formatNumber(movidos)} apuntados movidos desde el anterior.` : '')
        )
        // Tras abrir se enseña el nuevo activo, no el que se estuviera consultando.
        if (launchParam) irA({ launch: null })
      } else if (a.accion === 'programar')
        toast.success('Fecha programada. Ábrelo cuando quieras empezar a recibir leads.')
      else if (a.accion === 'cerrar') toast.success('Lanzamiento cerrado')
      else if (a.accion === 'borrar') toast.success('Fecha borrada del calendario')
      else toast.success('Guardado')
      await cargar()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error de conexión')
      return false
    } finally {
      setEjecutando(false)
    }
  }

  const pasos = useMemo(
    () =>
      data
        ? pasosActivacion({
            calendario: data.calendario,
            activo: data.activo,
            secretoConfigurado: conexion ? conexion.secretoConfigurado : null,
            ultimoEvento: conexion?.ultimoEvento ?? null,
            leads: data.activo && data.visto?.id === data.activo.id ? (data.metricas?.leads ?? 0) : 0,
          })
        : [],
    [data, conexion]
  )
  // Mientras la conexión aún no ha respondido no se sabe si falta el paso 3: no se enseña el
  // asistente a medias (parpadearía de "falta" a "hecho").
  const asistenteListo = Boolean(data) && (Boolean(conexion) || Boolean(errorConexion))
  const completo = asistenteListo && Boolean(conexion) && activacionCompleta(pasos)

  const accionDePaso = (p: PasoActivacion) => {
    if (p.id === 'programar' || p.id === 'abrir') {
      if (!data?.puedeEditar) return <p className="text-xs text-muted-foreground">{data?.motivoSoloLectura}</p>
      return (
        <Button size="sm" onClick={() => setDialogo({ tipo: p.id === 'programar' ? 'programar' : 'abrir' })}>
          {p.id === 'programar' ? <CalendarPlus className="mr-1.5 h-4 w-4" /> : <Rocket className="mr-1.5 h-4 w-4" />}
          {p.id === 'programar' ? 'Programar fecha' : 'Abrir lanzamiento'}
        </Button>
      )
    }
    return (
      <Button size="sm" variant={p.id === 'conectar' ? 'default' : 'outline'} onClick={verConexion}>
        <Plug className="mr-1.5 h-4 w-4" />
        {p.id === 'conectar' ? 'Ver direcciones y secreto' : 'Cómo probar'}
      </Button>
    )
  }

  const { activo, visto, siguiente, metricas } = data ?? {}
  const viendoPasado = Boolean(visto && visto.id !== activo?.id)
  const anuncios = data?.anuncios ?? []
  const recientes = data?.recientes ?? []
  const etapas: EtapaCinta[] = metricas
    ? [
        { nombre: 'Apuntados', valor: metricas.leads, detalle: 'en total' },
        {
          nombre: 'Confirmaron',
          valor: metricas.confirmados,
          detalle: parteDe(metricas.confirmados, metricas.leads, 'de apuntados'),
        },
        ...(metricas.agendaron === null
          ? []
          : [
              {
                nombre: 'Agendaron',
                valor: metricas.agendaron,
                detalle: parteDe(metricas.agendaron, metricas.leads, 'de apuntados'),
              },
            ]),
        ...(metricas.compraron === null
          ? []
          : [
              {
                nombre: 'Compraron',
                valor: metricas.compraron,
                // Se puede comprar sin agendar: solo se divide entre agendas cuando caben dentro.
                detalle:
                  metricas.agendaron !== null && metricas.compraron <= metricas.agendaron
                    ? parteDe(metricas.compraron, metricas.agendaron, 'de agendas')
                    : parteDe(metricas.compraron, metricas.leads, 'de apuntados'),
              },
            ]),
      ]
    : []
  const sinCruzar = [metricas?.agendaron === null && 'agendas', metricas?.compraron === null && 'ventas'].filter(
    Boolean
  )
  const conexionResumen = errorConexion
    ? 'No se pudo comprobar'
    : !conexion
      ? 'Comprobando…'
      : conexion.secretoConfigurado === false
        ? 'Falta el secreto'
        : conexion.ultimoEvento
          ? `Último registro ${formatDateTime(conexion.ultimoEvento)}`
          : 'Aún no ha llegado ningún registro'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground">Lanzamientos</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Se está apuntando gente buena para el próximo evento?</p>
        </div>
        <div className="flex items-center gap-2">
          <MenuFila
            etiqueta="Más acciones"
            className="h-9 w-9 border border-border bg-card"
            acciones={[
              !!data?.puedeEditar &&
                !!siguiente && { texto: `Abrir ${siguiente.label}`, onClick: () => setDialogo({ tipo: 'abrir' }) },
              !!data?.puedeEditar &&
                !!visto && { texto: `Editar ${visto.label}`, onClick: () => setDialogo({ tipo: 'editar', l: visto }) },
              !!data?.puedeEditar &&
                visto?.estado === 'abierto' && {
                  texto: `Cerrar ${visto.label}`,
                  onClick: () => setDialogo({ tipo: 'cerrar', l: visto }),
                },
              { texto: 'Recargar', disabled: cargando, onClick: recargar },
            ]}
          />
          {data?.puedeEditar && (
            <Button onClick={() => setDialogo({ tipo: 'programar' })}>
              <CalendarPlus className="mr-1.5 h-4 w-4" /> Programar fecha
            </Button>
          )}
        </div>
      </div>

      <NavLanzamiento tenant={tenant} />

      {errorCarga && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            {data ? 'No se pudo actualizar; ves los últimos datos leídos' : 'No se pueden mostrar los datos'}:{' '}
            {errorCarga}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void cargar()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reintentar
          </Button>
        </div>
      )}

      {!data && cargando && <Esqueleto />}

      {data && (
        <>
          {/* Con los cuatro pasos hechos ya no guía a nadie: el estado de GHL se lee abajo, en su línea. */}
          {asistenteListo && !completo && (
            <AsistenteActivacion pasos={pasos} completo={completo} accionDe={accionDePaso} />
          )}

          <CalendarioLanzamientos
            calendario={data.calendario}
            activo={data.activo}
            siguiente={data.siguiente}
            visto={data.visto}
            puedeEditar={data.puedeEditar}
            motivoSoloLectura={data.motivoSoloLectura}
            ejecutando={ejecutando}
            onAccion={accion}
            onVer={(id) => irA({ launch: id === data.activo?.id ? null : id })}
            dialogo={dialogo}
            onDialogo={setDialogo}
          />

          {viendoPasado && activo && (
            <p className="text-sm text-muted-foreground">
              Estás viendo un lanzamiento anterior.{' '}
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => irA({ launch: null })}>
                Volver al abierto
              </Button>
            </p>
          )}

          {data.activoPasado && activo && (
            <Aviso titulo={`El evento de ${activo.label} ya pasó y sigue abierto`}>
              Fue el {diaEvento(activo.fecha)}. Los leads nuevos se siguen apuntando a él: abre el siguiente o ciérralo.
            </Aviso>
          )}

          {!visto && (
            <p className="flex items-start gap-2 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              Aún no se ha abierto ningún lanzamiento, así que no hay datos que enseñar.
            </p>
          )}

          {visto && metricas && !metricas.muestraCompleta && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Apuntados y confirmados son el total real. La nota, los días y los anuncios se calculan sobre los{' '}
                {formatNumber(metricas.filasLeidas)} leads más recientes de {formatNumber(metricas.leads)}, y por eso no
                se cruzan agendas ni ventas.
              </span>
            </p>
          )}

          {visto && metricas?.leads === 0 && (
            <div className="rounded-lg border border-dashed border-border p-8 text-center">
              <p className="font-medium text-foreground">Todavía no ha entrado ningún lead</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Los leads entran solos cuando GHL llama al webhook. Si ya lo has configurado, haz un registro de prueba.
              </p>
              <Button size="sm" className="mt-3" onClick={verConexion}>
                <Plug className="mr-1.5 h-4 w-4" /> Ver conexión con GHL
              </Button>
            </div>
          )}

          {visto && metricas && metricas.leads > 0 && (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Tarjeta
                  titulo="Quién se va apuntando"
                  nota={`por día, los últimos ${data.dias?.length ?? 0} con datos`}
                >
                  <GraficaApuntados dias={data.dias ?? []} />
                </Tarjeta>
                <Tarjeta titulo="De apuntado a venta" nota="hasta hoy">
                  <EmbudoCinta etapas={etapas} />
                  <p className="mt-3 text-xs text-muted-foreground">
                    {sinCruzar.length > 0 && `No se han podido cruzar las ${sinCruzar.join(' ni las ')}. `}
                    Falta saber quién entró al directo: hoy ese dato no llega a la app.
                  </p>
                </Tarjeta>
              </div>

              {anuncios.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  Aún no se pueden comparar anuncios: hacen falta 3 leads de un mismo anuncio y que GHL mande su nombre
                  en <code className="rounded bg-muted px-1 text-foreground">utm_content</code>.
                </p>
              ) : (
                <Tabla
                  columnas={['Anuncio', 'Leads', 'Nota media', 'Buenos leads', 'Confirmaron', 'Agendaron', 'Compraron']}
                >
                  {anuncios.map((a) => (
                    <tr key={a.anuncio} className="border-b border-border/50 last:border-0">
                      <td className="max-w-[20rem] p-3">
                        <Persona
                          href={null}
                          nombre={a.anuncio}
                          detalle={
                            [
                              a.variantes > 1 && `${a.variantes} variantes`,
                              a.muestraCorta ? 'pocas encuestas: nota orientativa' : a.porQue[0],
                            ]
                              .filter(Boolean)
                              .join(' · ') || undefined
                          }
                        />
                      </td>
                      <td className="p-3 tabular-nums">{formatNumber(a.totalLeads)}</td>
                      <td className="p-3">
                        {a.conEncuesta > 0 ? (
                          <Estado tono={a.muestraCorta ? 'gris' : tonoNota(a.avgQuality)}>
                            {formatNumber(a.avgQuality, { maximumFractionDigits: 1 })} / 10
                          </Estado>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="p-3">
                        {a.conEncuesta > 0 ? <BarraPct valor={a.pctBuenos} tono={tonoBuenos(a, anuncios)} /> : '—'}
                      </td>
                      <td className="p-3 tabular-nums">{formatNumber(a.confirmados)}</td>
                      <td className="p-3 tabular-nums">{a.citas === null ? '—' : formatNumber(a.citas)}</td>
                      <td className="p-3 tabular-nums">{a.ventas === null ? '—' : formatNumber(a.ventas)}</td>
                    </tr>
                  ))}
                </Tabla>
              )}

              {todos ? (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-foreground">Todos los apuntados</h2>
                    <Button variant="link" size="sm" className="h-auto p-0" onClick={() => irA({ tab: null })}>
                      Ver solo los últimos
                    </Button>
                  </div>
                  <TablaLeads
                    key={visto.id}
                    tenant={tenant}
                    launchId={visto.id}
                    anuncios={data.anunciosVistos ?? []}
                    puedeExportar={data.puedeEditar}
                  />
                </section>
              ) : (
                <div>
                  <FilasLeads leads={recientes} titulo="Últimos en apuntarse" onAbrir={setLead} />
                  <Button variant="link" size="sm" className="mt-1 h-auto p-1" onClick={() => irA({ tab: 'leads' })}>
                    Buscar entre los {formatNumber(metricas.leads)}
                  </Button>
                </div>
              )}

              {(data.piden?.length ?? 0) > 0 && (
                <Plegado
                  titulo="Qué esperan del evento"
                  resumen={data.piden
                    ?.slice(0, 3)
                    .map((x) => x.label)
                    .join(' · ')}
                >
                  <div className="px-5 pb-5">
                    <ul className="flex flex-wrap gap-2">
                      {data.piden?.map((x) => (
                        <li key={x.tema} className="rounded-full bg-muted px-3 py-1 text-sm text-foreground">
                          {x.label} <span className="text-muted-foreground">×{formatNumber(x.n)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Temas de la pregunta abierta de la encuesta, agrupados por palabras clave.
                    </p>
                  </div>
                </Plegado>
              )}
            </>
          )}

          {/* Las direcciones hacen falta también antes de abrir nada, para dejar GHL preparado. */}
          <Plegado
            id="conexion"
            titulo="Conexión con GHL"
            resumen={conexionResumen}
            abierto={sp.get('tab') === 'conexion'}
          >
            <div className="px-5 pb-5">
              <ConexionGhl
                tenant={tenant}
                conexion={conexion}
                cargando={cargandoConexion}
                error={errorConexion}
                onReintentar={() => void cargarConexion()}
              />
            </div>
          </Plegado>
        </>
      )}

      <FichaLead lead={lead} onCerrar={() => setLead(null)} />
    </div>
  )
}
