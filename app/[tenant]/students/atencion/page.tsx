'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowLeft, Check, GraduationCap, Loader2, MessageCircle, RefreshCw } from 'lucide-react'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  TONO,
  Tabla,
  type Tono,
} from '@/components/cobros/tabla'
import { BarraFila } from '@/components/marketing/graficas'
import { formatNumber } from '@/lib/utils'
import { DialogoContacto } from '@/components/students/DialogoContacto'
import { useTenant } from '@/lib/tenant-context'
import {
  ETIQUETAS_CANAL,
  ETIQUETAS_RESULTADO,
  type CanalReactivacion,
  type ClaveHito,
  type EstadoSeguimiento,
  type HitoManual,
  type ResultadoReactivacion,
} from '@/lib/students/seguimiento'
import type { AlumnoAtencion, ResumenAtencion, TareaAtencion } from '@/lib/students/seguimiento-servidor'

type RespuestaAtencion = {
  ok: true
  alumnos: AlumnoAtencion[]
  resumen: ResumenAtencion
  muestra_completa: boolean
  generado_en: string
}

type Filtro = 'todos' | 'en_riesgo' | 'al_dia' | 'exito'

const ESTADO_ETIQUETA: Record<EstadoSeguimiento, string> = {
  en_riesgo: 'En riesgo',
  al_dia: 'Al día',
  exito: 'Éxito',
}

const ESTADO_TONO: Record<EstadoSeguimiento, Tono> = { en_riesgo: 'ambar', al_dia: 'gris', exito: 'verde' }

/** El estado y su urgencia en una sola etiqueta: rojo solo lo urgente. */
function estadoDe(e: AlumnoAtencion['evaluacion']): { texto: string; tono: Tono } {
  if (e.estado === 'en_riesgo' && e.prioridad === 'urgente') return { texto: 'Urgente', tono: 'rojo' }
  return { texto: ESTADO_ETIQUETA[e.estado], tono: ESTADO_TONO[e.estado] }
}

const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '—'
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(new Date(t))
}

/** Un tramo por hito, en orden: de un vistazo, por dónde va. */
function Camino({ hitos }: { hitos: AlumnoAtencion['evaluacion']['hitos'] }) {
  const n = hitos.filter((h) => h.completado).length
  return (
    <div role="img" aria-label={`${n} de ${hitos.length} hitos`} className="flex w-32 gap-1">
      {hitos.map((h) => (
        <span
          key={h.clave}
          className="h-1.5 flex-1 rounded-full"
          style={{ background: h.completado ? TONO.marca : 'hsl(var(--foreground) / 0.12)' }}
        />
      ))}
    </div>
  )
}

export default function AtencionPage() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/students/attention`

  const [datos, setDatos] = useState<RespuestaAtencion | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [reintento, setReintento] = useState(0)
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [accionHito, setAccionHito] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [creandoTarea, setCreandoTarea] = useState<string | null>(null)

  const [contactoAlumno, setContactoAlumno] = useState<AlumnoAtencion | null>(null)

  const cargar = useCallback(
    async (signal?: AbortSignal, silencioso = false) => {
      if (!silencioso) setCargando(true)
      setErrorCarga(null)
      try {
        const res = await fetch(base, { signal, cache: 'no-store' })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || 'No se pudo cargar la bandeja de atención')
        setDatos(json as RespuestaAtencion)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        if (!silencioso) setDatos(null)
        setErrorCarga((e as Error).message)
      } finally {
        if (!signal?.aborted && !silencioso) setCargando(false)
      }
    },
    [base]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar, reintento])

  const recargar = useCallback(async () => {
    await cargar(undefined, true)
  }, [cargar])

  const alumnos = useMemo(() => datos?.alumnos ?? [], [datos])
  // Qué se repite: si a medio grupo le pasa lo mismo, el problema no es de un alumno.
  const motivos = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of alumnos)
      for (const x of a.evaluacion.senales) if (x.estado === 'alerta') m.set(x.etiqueta, (m.get(x.etiqueta) ?? 0) + 1)
    return [...m].map(([etiqueta, n]) => ({ etiqueta, n })).sort((a, b) => b.n - a.n)
  }, [alumnos])
  const filtrados = useMemo(() => {
    const term = normalizeText(q.trim())
    return alumnos.filter((a) => {
      if (filtro !== 'todos' && a.evaluacion.estado !== filtro) return false
      if (!term) return true
      const texto = normalizeText(
        [a.alumno.nombre, a.alumno.email ?? '', a.programa, a.edicion ?? '', a.cohorte ?? '', a.paso?.name ?? ''].join(
          ' '
        )
      )
      return texto.includes(term)
    })
  }, [alumnos, filtro, q])

  const alternarHito = async (alumno: AlumnoAtencion, clave: ClaveHito, completado: boolean) => {
    const claveAccion = `${alumno.formation_id}:${clave}`
    setAccionHito(claveAccion)
    try {
      const url = `/api/${tenant}/evergreen/students/formations/${alumno.formation_id}/milestones`
      const res = await fetch(completado ? `${url}?milestone=${encodeURIComponent(clave)}` : url, {
        method: completado ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: completado ? undefined : JSON.stringify({ milestone: clave }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar el hito')
      toast.success(completado ? 'Hito desmarcado' : 'Hito marcado')
      await recargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAccionHito(null)
    }
  }

  const crearTarea = async (alumno: AlumnoAtencion) => {
    setCreandoTarea(alumno.formation_id)
    try {
      const res = await fetch(`${base}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formationId: alumno.formation_id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo crear la tarea')
      toast.success(json?.ya_existia ? 'Ya había una tarea abierta para este cliente' : 'Tarea creada en Tareas')
      await recargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setCreandoTarea(null)
    }
  }

  if (cargando) {
    return (
      <div className="p-4 sm:p-6 space-y-5">
        <Skeleton className="h-8 w-48 bg-muted" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl border border-border" />
          ))}
        </div>
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-56 rounded-xl border border-border" />
        ))}
      </div>
    )
  }

  if (errorCarga && !datos) {
    return (
      <div className="p-4 sm:p-6">
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4 text-sm"
        >
          <span>No se ha podido cargar la lista de clientes.</span>
          <button type="button" onClick={() => setReintento((k) => k + 1)} className={CLASE_BOTON}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  const resumen = datos?.resumen
  const partes: { texto: string; n: number; tono: Tono }[] = resumen
    ? [
        { texto: 'Urgente', n: resumen.urgentes, tono: 'rojo' },
        { texto: 'En riesgo', n: Math.max(0, resumen.en_riesgo - resumen.urgentes), tono: 'ambar' },
        { texto: 'Al día', n: resumen.al_dia, tono: 'tenue' },
        { texto: 'Éxito', n: resumen.exito, tono: 'verde' },
      ]
    : []

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/${tenant}/students`}
            className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Volver a Clientes
          </Link>
          <h1 className="text-2xl font-bold text-foreground">Atención</h1>
          <p className="mt-1 text-sm text-muted-foreground">A quién escribir hoy y por qué</p>
        </div>
        <button
          type="button"
          onClick={() => void cargar(undefined, true)}
          className={CLASE_BOTON}
          aria-label="Actualizar bandeja"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Actualizar
        </button>
      </div>

      {errorCarga && datos && (
        <div role="alert" className="rounded-lg border border-border p-3 text-sm">
          No se pudo actualizar la bandeja: {errorCarga}. Se muestran los últimos datos cargados.
        </div>
      )}

      {datos && !datos.muestra_completa && (
        <div role="status" className="rounded-lg border border-border p-3 text-sm">
          Hay demasiados clientes para leerlos todos de una vez: puede haber más de los que ves aquí.
        </div>
      )}

      {resumen && alumnos.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="dashboard-card min-w-0 p-5" aria-label="Cómo está el grupo">
            <h2 className="text-sm font-semibold">Necesitan que les escribas</h2>
            <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
              <span className="text-3xl font-bold tabular-nums tracking-tight">{formatNumber(resumen.en_riesgo)}</span>
              <span className="text-sm text-muted-foreground">
                de {formatNumber(alumnos.length)} alumnos
                {resumen.urgentes > 0 &&
                  ` · ${resumen.urgentes === 1 ? '1 es urgente' : `${formatNumber(resumen.urgentes)} son urgentes`}`}
              </span>
            </p>
            <div className="mt-4 flex h-2.5 gap-1 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
              {partes
                .filter((x) => x.n > 0)
                .map((x) => (
                  <span key={x.texto} style={{ width: `${(x.n / alumnos.length) * 100}%`, background: TONO[x.tono] }} />
                ))}
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              {partes.map((x) => (
                <div key={x.texto} className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: TONO[x.tono] }} aria-hidden />
                  <dt>{x.texto}</dt>
                  <dd className="ml-auto font-semibold tabular-nums">{formatNumber(x.n)}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="dashboard-card min-w-0 p-5" aria-label="Qué les pasa">
            <h2 className="text-sm font-semibold">Qué les pasa</h2>
            {motivos.length ? (
              <ul className="mt-5 space-y-3.5">
                {motivos.map((m) => (
                  <BarraFila key={m.etiqueta} etiqueta={m.etiqueta} pct={(m.n / alumnos.length) * 100}>
                    {m.n === 1 ? '1 cliente' : `${formatNumber(m.n)} clientes`}
                  </BarraFila>
                ))}
              </ul>
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">Ninguna alerta ahora mismo.</p>
            )}
          </section>
        </div>
      )}

      {alumnos.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox
            value={q}
            onChange={setQ}
            placeholder="Cliente, formación o paso…"
            className="w-full sm:w-72"
            ariaLabel="Buscar clientes en atención"
          />
          <Chips
            etiqueta="Estado"
            valor={filtro}
            onCambio={setFiltro}
            opciones={(['todos', 'en_riesgo', 'al_dia', 'exito'] as Filtro[]).map((key) => ({
              key,
              label: key === 'todos' ? 'Todos' : ESTADO_ETIQUETA[key],
              n: key === 'todos' ? alumnos.length : alumnos.filter((a) => a.evaluacion.estado === key).length,
            }))}
          />
        </div>
      )}

      {alumnos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
          <GraduationCap className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-foreground">Aún no hay clientes con formación</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Crea la formación de cada cliente y aquí verás quién se queda parado.
          </p>
          <Link href={`/${tenant}/students/formaciones`} className={`${CLASE_BOTON} mt-4`}>
            Ir a Formaciones y hubs
          </Link>
        </div>
      ) : (
        <Tabla columnas={['Cliente', 'Qué le pasa', 'Camino', 'Último contacto', '']} minimo="min-w-[820px]">
          {!filtrados.length && <FilaVacia columnas={5}>Ningún cliente coincide con la búsqueda.</FilaVacia>}
          {filtrados.map((alumno) => {
            const eval_ = alumno.evaluacion
            const enRiesgo = eval_.estado === 'en_riesgo'
            const tareaAbierta: TareaAtencion | undefined = alumno.tareas_abiertas[0]
            const estado = estadoDe(eval_)
            const alertas = eval_.senales.filter((x) => x.estado === 'alerta')
            const sinDato = eval_.senales.filter((x) => x.estado === 'sin_datos')
            const ultimo = alumno.ultimos_contactos[0]
            const expandido = abierto === alumno.formation_id
            const abrir = () => setAbierto(expandido ? null : alumno.formation_id)
            return (
              <Fragment key={alumno.formation_id}>
                <FilaFicha href={null} onAbrir={abrir} aria-expanded={expandido}>
                  <td className="max-w-64 p-3">
                    <Persona
                      href={null}
                      onAbrir={abrir}
                      nombre={alumno.alumno.nombre}
                      detalle={[alumno.programa, alumno.edicion, alumno.cohorte].filter(Boolean).join(' · ')}
                    />
                  </td>
                  <td className="max-w-72 p-3">
                    <Estado tono={estado.tono}>{estado.texto}</Estado>
                    {alertas.length > 0 && (
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {alertas.map((x) => x.detalle).join(' · ')}
                      </p>
                    )}
                  </td>
                  <td className="p-3">
                    <Camino hitos={eval_.hitos} />
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {eval_.hitos.find((h) => !h.completado)
                        ? `Le toca: ${eval_.hitos.find((h) => !h.completado)?.etiqueta.toLowerCase()}`
                        : 'Completo'}
                    </p>
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {ultimo ? (
                      <>
                        {fechaCorta(ultimo.contacted_at)}
                        <span className="block text-xs">
                          {ETIQUETAS_RESULTADO[ultimo.outcome as ResultadoReactivacion] ?? ultimo.outcome}
                        </span>
                      </>
                    ) : (
                      'Nunca'
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setContactoAlumno(alumno)}>
                        <MessageCircle /> Contactar
                      </Button>
                      <MenuFila
                        etiqueta={`Acciones de ${alumno.alumno.nombre}`}
                        acciones={[
                          tareaAbierta
                            ? { texto: 'Ver su tarea abierta', href: `/${tenant}/tasks` }
                            : enRiesgo && {
                                texto: 'Crear tarea',
                                onClick: () => void crearTarea(alumno),
                                disabled: creandoTarea === alumno.formation_id,
                              },
                          { texto: expandido ? 'Cerrar detalle' : 'Ver detalle', onClick: abrir },
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
                {expandido && (
                  <tr className="border-b border-border/50 bg-card/40">
                    <td colSpan={5} className="p-4">
                      <div className="grid gap-6 lg:grid-cols-2">
                        <div>
                          <h3 className="text-xs font-semibold">Su camino</h3>
                          <ul className="mt-2 flex flex-wrap gap-2">
                            {eval_.hitos.map((hito) => {
                              const manual = !hito.automatico
                              const ocupado = accionHito === `${alumno.formation_id}:${hito.clave}`
                              return (
                                <li key={hito.clave}>
                                  {manual ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void alternarHito(alumno, hito.clave as HitoManual, hito.completado)
                                      }
                                      disabled={ocupado}
                                      title={hito.completado ? 'Pulsa para desmarcar' : hito.descripcion}
                                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 sm:min-h-9 ${
                                        hito.completado
                                          ? 'border-brand-500/40 bg-brand-500/10 text-foreground'
                                          : 'border-border bg-muted/20 text-muted-foreground hover:border-brand-500/60 hover:text-foreground'
                                      }`}
                                    >
                                      {ocupado ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                      ) : hito.completado ? (
                                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      ) : (
                                        <span
                                          className="h-3.5 w-3.5 rounded-full border border-current"
                                          aria-hidden="true"
                                        />
                                      )}
                                      {hito.etiqueta}
                                      {hito.completado && (
                                        <span className="sr-only"> (completado; pulsa para desmarcar)</span>
                                      )}
                                    </button>
                                  ) : (
                                    <span
                                      title={hito.descripcion}
                                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium sm:min-h-9 ${
                                        hito.completado
                                          ? 'border-brand-500/40 bg-brand-500/10 text-foreground'
                                          : 'border-dashed border-border bg-muted/20 text-muted-foreground'
                                      }`}
                                    >
                                      {hito.completado ? (
                                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      ) : (
                                        <span
                                          className="h-3.5 w-3.5 rounded-full border border-current"
                                          aria-hidden="true"
                                        />
                                      )}
                                      {hito.etiqueta}
                                      <span className="sr-only">
                                        {hito.completado ? ' (completado)' : ' (pendiente)'}
                                      </span>
                                    </span>
                                  )}
                                </li>
                              )
                            })}
                          </ul>

                          <p className="mt-3 text-xs text-muted-foreground">
                            Paso actual: {alumno.paso?.name ?? 'sin asignar'}
                          </p>
                          <h3 className="mt-5 text-xs font-semibold">Qué sabemos</h3>
                          <ul className="mt-2 space-y-1.5 text-sm">
                            {eval_.senales
                              .filter((x) => x.estado !== 'sin_datos')
                              .map((x) => (
                                <li key={x.clave} className="flex items-baseline gap-2">
                                  <span
                                    className="h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full"
                                    style={{ background: x.estado === 'alerta' ? TONO.ambar : TONO.tenue }}
                                    aria-hidden
                                  />
                                  {x.detalle}
                                </li>
                              ))}
                          </ul>
                          {sinDato.length > 0 && (
                            <p className="mt-2 text-xs text-muted-foreground">
                              Todavía no lo sabemos:{' '}
                              {sinDato.map((x) => x.etiqueta.toLowerCase().replace(/^sin /, '')).join(', ')}.
                            </p>
                          )}
                        </div>
                        <div>
                          <h3 className="text-xs font-semibold">Qué escribirle</h3>
                          {alumno.sugerencia ? (
                            <p className="mt-2 break-words rounded-lg border border-border bg-card p-3 text-sm leading-relaxed">
                              {alumno.sugerencia.mensaje}
                            </p>
                          ) : (
                            <p className="mt-2 text-sm text-muted-foreground">Ahora no toca ningún mensaje.</p>
                          )}
                          <p className="mt-2 text-xs text-muted-foreground">
                            {[
                              alumno.secuencia.motivo,
                              alumno.alumno.email ?? 'Sin correo',
                              alumno.alumno.telefono ?? 'Sin teléfono',
                            ].join(' · ')}
                          </p>
                          {alumno.ultimos_contactos.length > 0 && (
                            <>
                              <h3 className="mt-5 text-xs font-semibold">Contactos anteriores</h3>
                              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                                {alumno.ultimos_contactos.map((c) => (
                                  <li key={c.id} className="break-words">
                                    <span className="text-foreground">{fechaCorta(c.contacted_at)}</span> ·{' '}
                                    {ETIQUETAS_CANAL[c.channel as CanalReactivacion] ?? c.channel} ·{' '}
                                    {ETIQUETAS_RESULTADO[c.outcome as ResultadoReactivacion] ?? c.outcome}
                                    {c.notes ? ` · ${c.notes}` : ''}
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </Tabla>
      )}

      {contactoAlumno && (
        <DialogoContacto
          key={contactoAlumno.formation_id}
          tenant={tenant}
          alumno={{
            formationId: contactoAlumno.formation_id,
            saleId: contactoAlumno.sale_id,
            nombre: contactoAlumno.alumno.nombre,
            email: contactoAlumno.alumno.email,
            telefono: contactoAlumno.alumno.telefono,
            programa: contactoAlumno.programa,
          }}
          plantillaInicial={contactoAlumno.sugerencia?.plantilla ?? 'primer_contacto'}
          onClose={() => setContactoAlumno(null)}
          onGuardado={() => {
            setContactoAlumno(null)
            void recargar()
          }}
        />
      )}
    </div>
  )
}
