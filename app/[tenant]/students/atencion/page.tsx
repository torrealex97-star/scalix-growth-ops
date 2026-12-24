'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  GraduationCap,
  ListChecks,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
} from 'lucide-react'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useTenant } from '@/lib/tenant-context'
import {
  asuntoReactivacion,
  CANALES_REACTIVACION,
  construirMensajeReactivacion,
  ETIQUETAS_CANAL,
  ETIQUETAS_RESULTADO,
  HITOS_EXITO,
  PLANTILLAS_REACTIVACION,
  RESULTADOS_REACTIVACION,
  type CanalReactivacion,
  type ClaveHito,
  type ClavePlantilla,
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

const ESTADO_CLASE: Record<EstadoSeguimiento, string> = {
  en_riesgo: 'border-red-500/30 bg-red-500/10 text-red-300',
  al_dia: 'border-brand-500/30 bg-brand-500/10 text-brand-300',
  exito: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
}

const PRIORIDAD_CLASE: Record<string, string> = {
  urgente: 'border-red-500/40 bg-red-500/15 text-red-300',
  alta: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  media: 'border-brand-500/30 bg-brand-500/10 text-brand-300',
}

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-primary bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  return (partes[0][0] + (partes[1]?.[0] ?? '')).toUpperCase()
}

function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '—'
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short' }).format(new Date(t))
}

function telefonoWhatsapp(telefono: string | null): string | null {
  if (!telefono) return null
  const digitos = telefono.replace(/\D/g, '')
  return digitos.length >= 8 ? digitos : null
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
  const [creandoTarea, setCreandoTarea] = useState<string | null>(null)

  const [contactoAlumno, setContactoAlumno] = useState<AlumnoAtencion | null>(null)
  const [canal, setCanal] = useState<CanalReactivacion>('email')
  const [plantilla, setPlantilla] = useState<ClavePlantilla>('primer_contacto')
  const [resultado, setResultado] = useState<ResultadoReactivacion>('enviado')
  const [notas, setNotas] = useState('')
  const [guardandoContacto, setGuardandoContacto] = useState(false)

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

  const abrirContacto = (alumno: AlumnoAtencion) => {
    setContactoAlumno(alumno)
    setCanal(alumno.alumno.email ? 'email' : alumno.alumno.telefono ? 'whatsapp' : 'email')
    setPlantilla(alumno.sugerencia?.plantilla ?? 'primer_contacto')
    setResultado('enviado')
    setNotas('')
  }

  const mensajePreview = useMemo(() => {
    if (!contactoAlumno) return ''
    return construirMensajeReactivacion(plantilla, {
      nombre: contactoAlumno.alumno.nombre,
      formacion: contactoAlumno.programa,
    })
  }, [contactoAlumno, plantilla])

  const asuntoPreview = useMemo(
    () => (contactoAlumno ? asuntoReactivacion(plantilla, contactoAlumno.programa) : ''),
    [contactoAlumno, plantilla]
  )

  const guardarContacto = async () => {
    if (!contactoAlumno) return
    setGuardandoContacto(true)
    try {
      const res = await fetch(
        `${base.replace(/\/attention$/, '')}/formations/${contactoAlumno.formation_id}/outreach`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel: canal, templateKey: plantilla, outcome: resultado, notes: notas }),
        }
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo registrar el contacto')
      toast.success('Contacto registrado')
      setContactoAlumno(null)
      await recargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardandoContacto(false)
    }
  }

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
      toast.success(json?.ya_existia ? 'Ya había una tarea abierta para este alumno' : 'Tarea creada en Tareas')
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-400"
        >
          <span>No se pudo cargar la bandeja. No se muestran conteos a cero como si no hubiera alumnos.</span>
          <button type="button" onClick={() => setReintento((k) => k + 1)} className={CLASE_BOTON}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  const resumen = datos?.resumen

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/${tenant}/students`}
            className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Volver a Alumnos
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <ListChecks className="h-6 w-6 text-brand-400" aria-hidden="true" /> Atención
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quién avanza, quién se estancó y a quién escribir hoy. Un hueco se muestra como «sin datos», nunca como
            cero.
          </p>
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
        <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
          No se pudo actualizar la bandeja: {errorCarga}. Se muestran los últimos datos cargados.
        </div>
      )}

      {datos && !datos.muestra_completa && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400">
          Muestra parcial: una lectura alcanzó el máximo de páginas. Los conteos pueden ser menores que la realidad.
        </div>
      )}

      {resumen && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Necesitan atención</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-red-300">{resumen.en_riesgo}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Urgentes</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-amber-300">{resumen.urgentes}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Al día</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{resumen.al_dia}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">En éxito</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">{resumen.exito}</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder="Buscar alumno, formación o paso..."
          className="w-full sm:w-72"
          ariaLabel="Buscar alumnos en atención"
        />
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1">
          {(
            [
              ['todos', 'Todos'],
              ['en_riesgo', 'En riesgo'],
              ['al_dia', 'Al día'],
              ['exito', 'Éxito'],
            ] as [Filtro, string][]
          ).map(([valor, etiqueta]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setFiltro(valor)}
              aria-pressed={filtro === valor}
              className={`min-h-11 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9 ${
                filtro === valor ? 'bg-brand-600 text-white' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
      </div>

      {alumnos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
          <GraduationCap className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-foreground">Aún no hay alumnos con formación</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Crea la ficha de formación de cada alumno y el journey empezará a medir señales reales.
          </p>
          <Link href={`/${tenant}/students/formaciones`} className={`${CLASE_BOTON} mt-4`}>
            Ir a Formaciones y hubs
          </Link>
        </div>
      ) : filtrados.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
          Ningún alumno coincide con la búsqueda o el filtro.
        </div>
      ) : (
        <div className="space-y-4">
          {filtrados.map((alumno) => {
            const eval_ = alumno.evaluacion
            const enRiesgo = eval_.estado === 'en_riesgo'
            const tareaAbierta: TareaAtencion | undefined = alumno.tareas_abiertas[0]
            return (
              <article key={alumno.formation_id} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold text-foreground"
                      aria-hidden="true"
                    >
                      {iniciales(alumno.alumno.nombre)}
                    </div>
                    <div className="min-w-0">
                      <h2 className="break-words text-base font-semibold text-foreground">{alumno.alumno.nombre}</h2>
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">
                        {[alumno.programa, alumno.edicion, alumno.cohorte].filter(Boolean).join(' · ')}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium ${ESTADO_CLASE[eval_.estado]}`}
                        >
                          {ESTADO_ETIQUETA[eval_.estado]}
                        </span>
                        {enRiesgo && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium ${PRIORIDAD_CLASE[eval_.prioridad] ?? PRIORIDAD_CLASE.media}`}
                          >
                            {eval_.prioridad === 'urgente'
                              ? 'Urgente'
                              : eval_.prioridad === 'alta'
                                ? 'Prioridad alta'
                                : 'Prioridad media'}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-2xs text-muted-foreground">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {alumno.paso?.name ?? 'Sin paso asignado'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {tareaAbierta ? (
                      <Link href={`/${tenant}/tasks`} className={CLASE_BOTON}>
                        <ListChecks className="h-3.5 w-3.5" aria-hidden="true" /> Tarea abierta
                      </Link>
                    ) : enRiesgo ? (
                      <button
                        type="button"
                        onClick={() => void crearTarea(alumno)}
                        disabled={creandoTarea === alumno.formation_id}
                        className={CLASE_BOTON_PRIMARIO}
                      >
                        {creandoTarea === alumno.formation_id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Crear tarea
                      </button>
                    ) : null}
                    <button type="button" onClick={() => abrirContacto(alumno)} className={CLASE_BOTON}>
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Registrar contacto
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <h3 className="text-xs font-semibold text-foreground">Señales</h3>
                  <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {eval_.senales.map((senal) => (
                      <li
                        key={senal.clave}
                        className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                          senal.estado === 'alerta'
                            ? 'border-red-500/30 bg-red-500/5'
                            : senal.estado === 'ok'
                              ? 'border-emerald-500/20 bg-emerald-500/5'
                              : 'border-dashed border-border bg-muted/20'
                        }`}
                      >
                        {senal.estado === 'alerta' ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                        ) : senal.estado === 'ok' ? (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <span
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border border-dashed border-muted-foreground/60"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-foreground">
                            {senal.etiqueta}
                            {senal.estado === 'sin_datos' && (
                              <span className="ml-1.5 rounded border border-border px-1 py-0.5 text-3xs font-normal text-muted-foreground">
                                Sin datos
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 break-words text-muted-foreground">{senal.detalle}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">Journey 0 → éxito</h3>
                    <span className="text-2xs text-muted-foreground">
                      {eval_.hitosCompletados} de {HITOS_EXITO.length} hitos
                    </span>
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {eval_.hitos.map((hito) => {
                      const manual = !hito.automatico
                      const ocupado = accionHito === `${alumno.formation_id}:${hito.clave}`
                      return (
                        <li key={hito.clave}>
                          {manual ? (
                            <button
                              type="button"
                              onClick={() => void alternarHito(alumno, hito.clave as HitoManual, hito.completado)}
                              disabled={ocupado}
                              title={hito.completado ? 'Pulsa para desmarcar' : hito.descripcion}
                              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 sm:min-h-9 ${
                                hito.completado
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                  : 'border-border bg-muted/20 text-muted-foreground hover:border-brand-500/60 hover:text-foreground'
                              }`}
                            >
                              {ocupado ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : hito.completado ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <span className="h-3.5 w-3.5 rounded-full border border-current" aria-hidden="true" />
                              )}
                              {hito.etiqueta}
                              {hito.completado && <span className="sr-only"> (completado; pulsa para desmarcar)</span>}
                            </button>
                          ) : (
                            <span
                              title={hito.descripcion}
                              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium sm:min-h-9 ${
                                hito.completado
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                  : 'border-dashed border-border bg-muted/20 text-muted-foreground'
                              }`}
                            >
                              {hito.completado ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <span className="h-3.5 w-3.5 rounded-full border border-current" aria-hidden="true" />
                              )}
                              {hito.etiqueta}
                              <span className="sr-only">{hito.completado ? ' (completado)' : ' (pendiente)'}</span>
                            </span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>

                <div className="mt-4 rounded-lg border border-border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-foreground">Reactivación</h3>
                    <span className="text-2xs text-muted-foreground">{alumno.secuencia.motivo}</span>
                  </div>
                  {alumno.sugerencia ? (
                    <div className="mt-2 space-y-2">
                      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                        Plantilla sugerida · {alumno.sugerencia.etiqueta}
                      </p>
                      <p className="break-words rounded-md border border-border bg-card p-3 text-xs leading-relaxed text-foreground">
                        {alumno.sugerencia.mensaje}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                        {alumno.alumno.email ? (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" aria-hidden="true" /> {alumno.alumno.email}
                          </span>
                        ) : (
                          <span>Sin email en la ficha</span>
                        )}
                        {alumno.alumno.telefono ? (
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="h-3 w-3" aria-hidden="true" /> {alumno.alumno.telefono}
                          </span>
                        ) : (
                          <span>Sin teléfono en la ficha</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      No hay plantilla automática ahora mismo. Puedes registrar un contacto manual si lo necesitas.
                    </p>
                  )}
                  {alumno.ultimos_contactos.length > 0 && (
                    <ul className="mt-3 space-y-1 border-t border-border pt-2">
                      {alumno.ultimos_contactos.map((c) => (
                        <li key={c.id} className="break-words text-2xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {ETIQUETAS_RESULTADO[c.outcome as ResultadoReactivacion] ?? c.outcome}
                          </span>{' '}
                          · {ETIQUETAS_CANAL[c.channel as CanalReactivacion] ?? c.channel} ·{' '}
                          {fechaCorta(c.contacted_at)}
                          {c.notes ? ` · ${c.notes}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      <Dialog open={!!contactoAlumno} onOpenChange={(open) => !open && !guardandoContacto && setContactoAlumno(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar contacto de reactivación</DialogTitle>
          </DialogHeader>
          {contactoAlumno && (
            <div className="space-y-4">
              <div className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{contactoAlumno.alumno.nombre}</span> ·{' '}
                {contactoAlumno.programa}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reactivacion-plantilla" className="block text-xs font-medium text-foreground">
                  Plantilla
                </label>
                <select
                  id="reactivacion-plantilla"
                  value={plantilla}
                  onChange={(e) => setPlantilla(e.target.value as ClavePlantilla)}
                  className={CLASE_INPUT}
                >
                  {PLANTILLAS_REACTIVACION.map((p) => (
                    <option key={p.clave} value={p.clave}>
                      {p.etiqueta}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reactivacion-canal" className="block text-xs font-medium text-foreground">
                  Canal
                </label>
                <select
                  id="reactivacion-canal"
                  value={canal}
                  onChange={(e) => setCanal(e.target.value as CanalReactivacion)}
                  className={CLASE_INPUT}
                >
                  {CANALES_REACTIVACION.map((c) => (
                    <option key={c} value={c}>
                      {ETIQUETAS_CANAL[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">Mensaje que se enviará</p>
                <p className="break-words rounded-md border border-border bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
                  {mensajePreview}
                </p>
                <p className="text-2xs text-muted-foreground">
                  No se envía desde aquí: se abre tu correo o WhatsApp con el texto listo y después registras el
                  resultado.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {canal === 'email' ? (
                  contactoAlumno.alumno.email ? (
                    <a
                      href={`mailto:${contactoAlumno.alumno.email}?subject=${encodeURIComponent(asuntoPreview)}&body=${encodeURIComponent(mensajePreview)}`}
                      className={CLASE_BOTON}
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Abrir correo
                    </a>
                  ) : (
                    <span className="text-2xs text-amber-400">El contacto no tiene email en la ficha.</span>
                  )
                ) : telefonoWhatsapp(contactoAlumno.alumno.telefono) ? (
                  <a
                    href={`https://wa.me/${telefonoWhatsapp(contactoAlumno.alumno.telefono)}?text=${encodeURIComponent(mensajePreview)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={CLASE_BOTON}
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Abrir WhatsApp
                  </a>
                ) : (
                  <span className="text-2xs text-amber-400">El contacto no tiene un teléfono válido en la ficha.</span>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reactivacion-resultado" className="block text-xs font-medium text-foreground">
                  Resultado
                </label>
                <select
                  id="reactivacion-resultado"
                  value={resultado}
                  onChange={(e) => setResultado(e.target.value as ResultadoReactivacion)}
                  className={CLASE_INPUT}
                >
                  {RESULTADOS_REACTIVACION.map((r) => (
                    <option key={r} value={r}>
                      {ETIQUETAS_RESULTADO[r]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reactivacion-notas" className="block text-xs font-medium text-foreground">
                  Notas (opcional)
                </label>
                <Textarea
                  id="reactivacion-notas"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Qué dijo, cuándo volver a escribir..."
                  className="text-base sm:text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setContactoAlumno(null)}
                  disabled={guardandoContacto}
                  className={CLASE_BOTON}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void guardarContacto()}
                  disabled={guardandoContacto}
                  className={CLASE_BOTON_PRIMARIO}
                >
                  {guardandoContacto && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  Guardar contacto
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
