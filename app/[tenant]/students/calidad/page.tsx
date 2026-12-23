'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, Award, ChevronDown, ChevronUp, ClipboardCheck, Plus, RefreshCw } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useTenant } from '@/lib/tenant-context'
import {
  CHECKS_CALIDAD,
  ETIQUETAS_SESION,
  TIPOS_SESION,
  type ClaseCalidadResumen,
  type ClaveCheckCalidad,
  type ResumenCalidad,
  type TipoSesion,
} from '@/lib/students/calidad'

type FormacionOpcion = { id: string; program_name: string }

type RespuestaCalidad = {
  ok: true
  resumen: ResumenCalidad
  formaciones: FormacionOpcion[]
  truncada: boolean
}

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

function fechaCorta(fecha: string | null | undefined): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return '—'
  const d = new Date(`${fecha}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

const bruto = (n: number | null): string => (n === null ? 'Sin datos' : n.toFixed(2))
const tendencia = (n: number | null): string => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}`)

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="dashboard-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-2xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function NuevaClaseDialog({
  tenant,
  formaciones,
  abierto,
  onClose,
  onCreada,
}: {
  tenant: string
  formaciones: FormacionOpcion[]
  abierto: boolean
  onClose: () => void
  onCreada: () => void
}) {
  const [formationId, setFormationId] = useState('')
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<TipoSesion>('directa')
  const [module, setModule] = useState('')
  const [teacher, setTeacher] = useState('')
  const [heldAt, setHeldAt] = useState(() => new Date().toISOString().slice(0, 10))
  const [url, setUrl] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const guardar = async () => {
    setError('')
    if (!formationId) {
      setError('Elige una formación.')
      return
    }
    if (!title.trim()) {
      setError('El título de la clase es obligatorio.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formationId,
          title: title.trim(),
          kind,
          module: module.trim() || null,
          teacher: teacher.trim() || null,
          heldAt,
          url: url.trim() || null,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la clase.')
        return
      }
      toast.success('Clase registrada')
      setTitle('')
      setModule('')
      setTeacher('')
      setUrl('')
      onCreada()
      onClose()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nueva clase</DialogTitle>
        </DialogHeader>
        {formaciones.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Primero crea una formación en Formaciones y hubs para poder registrar sus clases.
          </p>
        ) : (
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Formación</span>
              <select
                value={formationId}
                onChange={(e) => setFormationId(e.target.value)}
                className={`${CLASE_INPUT} mt-1`}
              >
                <option value="">Elige formación</option>
                {formaciones.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.program_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Título</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
                placeholder="Clase 1: Introducción"
                className={`${CLASE_INPUT} mt-1`}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Tipo</span>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as TipoSesion)}
                  className={`${CLASE_INPUT} mt-1`}
                >
                  {TIPOS_SESION.map((k) => (
                    <option key={k} value={k}>
                      {ETIQUETAS_SESION[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Fecha</span>
                <input
                  type="date"
                  value={heldAt}
                  onChange={(e) => setHeldAt(e.target.value)}
                  className={`${CLASE_INPUT} mt-1`}
                />
              </label>
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Módulo (opcional)</span>
                <input
                  value={module}
                  onChange={(e) => setModule(e.target.value)}
                  maxLength={120}
                  className={`${CLASE_INPUT} mt-1`}
                />
              </label>
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Profesor (opcional)</span>
                <input
                  value={teacher}
                  onChange={(e) => setTeacher(e.target.value)}
                  maxLength={120}
                  className={`${CLASE_INPUT} mt-1`}
                />
              </label>
            </div>
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Enlace de la clase (opcional, https)</span>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                maxLength={600}
                placeholder="https://"
                className={`${CLASE_INPUT} mt-1`}
              />
            </label>
            <p className="text-2xs text-muted-foreground">
              Solo se guarda el enlace (Zoom, Meet, Skool, Whop o grabación). El vídeo no se aloja aquí.
            </p>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={guardar}
                disabled={guardando}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-brand-600 bg-brand-600 px-4 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
              >
                {guardando ? 'Guardando…' : 'Registrar clase'}
              </button>
              <button type="button" onClick={onClose} className={CLASE_BOTON}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ChecklistDialog({
  tenant,
  clase,
  onClose,
  onGuardada,
}: {
  tenant: string
  clase: ClaseCalidadResumen | null
  onClose: () => void
  onGuardada: () => void
}) {
  const [checks, setChecks] = useState<Record<ClaveCheckCalidad, boolean>>({
    audio: false,
    imagen: false,
    orden: false,
    claridad: false,
    materiales: false,
  })
  const [notes, setNotes] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!clase) return
    const c = clase.checklist
    setChecks({
      audio: c ? c.fallos.every((f) => f.clave !== 'audio') : false,
      imagen: c ? c.fallos.every((f) => f.clave !== 'imagen') : false,
      orden: c ? c.fallos.every((f) => f.clave !== 'orden') : false,
      claridad: c ? c.fallos.every((f) => f.clave !== 'claridad') : false,
      materiales: c ? c.fallos.every((f) => f.clave !== 'materiales') : false,
    })
    setNotes(c?.notes ?? '')
    setError('')
  }, [clase])

  const guardar = async () => {
    if (!clase) return
    setError('')
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/sessions/${clase.id}/quality`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checks, notes: notes.trim() || null }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la checklist.')
        return
      }
      toast.success('Checklist guardada')
      onGuardada()
      onClose()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog open={Boolean(clase)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Checklist de calidad</DialogTitle>
        </DialogHeader>
        {clase && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{clase.title}</p>
            <p className="text-2xs text-muted-foreground">
              {clase.program_name} · {fechaCorta(clase.held_at)}
            </p>
            <fieldset className="space-y-2">
              <legend className="text-xs text-muted-foreground">Marca lo que cumple la clase</legend>
              {CHECKS_CALIDAD.map(({ clave, etiqueta }) => (
                <label key={clave} className="flex min-h-11 items-center gap-3 text-sm text-foreground sm:min-h-9">
                  <input
                    type="checkbox"
                    checked={checks[clave]}
                    onChange={(e) => setChecks((c) => ({ ...c, [clave]: e.target.checked }))}
                    className="h-4 w-4 accent-brand-600"
                  />
                  {etiqueta}
                </label>
              ))}
            </fieldset>
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Notas (opcional)</span>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                rows={3}
                className="mt-1"
              />
            </label>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={guardar}
                disabled={guardando}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-brand-600 bg-brand-600 px-4 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
              >
                {guardando ? 'Guardando…' : 'Guardar checklist'}
              </button>
              <button type="button" onClick={onClose} className={CLASE_BOTON}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function SkeletonCalidad() {
  return (
    <div className="space-y-4" aria-label="Cargando calidad de clases">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-48 rounded-xl" />
    </div>
  )
}

export default function CalidadPage() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/students/sessions`

  const [datos, setDatos] = useState<RespuestaCalidad | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [reintento, setReintento] = useState(0)
  const [nuevaAbierta, setNuevaAbierta] = useState(false)
  const [checklistClase, setChecklistClase] = useState<ClaseCalidadResumen | null>(null)
  const [comentariosAbiertos, setComentariosAbiertos] = useState(false)

  const cargar = useCallback(
    async (signal?: AbortSignal, silencioso = false) => {
      if (!silencioso) setCargando(true)
      setErrorCarga(null)
      try {
        const res = await fetch(base, { signal, cache: 'no-store' })
        const j = await res.json().catch(() => ({}))
        if (signal?.aborted) return
        if (!res.ok) {
          setErrorCarga(j.error || 'No se pudo cargar la calidad de clases')
          return
        }
        setDatos(j as RespuestaCalidad)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setErrorCarga('No se pudo cargar la calidad de clases')
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [base]
  )

  useEffect(() => {
    const ctl = new AbortController()
    void cargar(ctl.signal)
    return () => ctl.abort()
  }, [cargar, reintento])

  const r = datos?.resumen
  const hayValoraciones = Boolean(r && r.valoraciones > 0)
  const comentarios = useMemo(
    () =>
      (r?.clases ?? []).flatMap((c) =>
        c.comentarios.map((m) => ({ clase: c.title, formacion: c.program_name, fecha: m.created_at, ...m }))
      ),
    [r]
  )

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href={`/${tenant}/students`}
            className="inline-flex min-h-11 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground sm:min-h-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Alumnos
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-foreground">
            <Award className="h-6 w-6 text-brand-400" /> Calidad de clases
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Clases grabadas y en directo, valoración de alumnos y checklist del equipo. Sin respuestas se muestra «sin
            datos», nunca un cero.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setReintento((n) => n + 1)} className={CLASE_BOTON}>
            <RefreshCw className="h-3.5 w-3.5" /> Actualizar
          </button>
          <button
            type="button"
            onClick={() => setNuevaAbierta(true)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-brand-600 bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:min-h-9"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva clase
          </button>
        </div>
      </div>

      {errorCarga && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <span className="text-foreground">{errorCarga}</span>
          <button type="button" onClick={() => setReintento((n) => n + 1)} className="text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      )}

      {cargando && !datos && <SkeletonCalidad />}

      {r && (
        <>
          {datos?.truncada && (
            <p className="text-2xs text-muted-foreground">
              Hay más datos de los que se pueden cargar de una vez: las medias pueden estar incompletas.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Kpi label="Clases" value={String(r.sesiones)} hint={`${r.con_checklist} con checklist`} />
            <Kpi label="Valoraciones" value={String(r.valoraciones)} hint="notas de clase recibidas" />
            <Kpi
              label="Media de clases"
              value={hayValoraciones ? bruto(r.media_clases) : 'Sin datos'}
              hint={hayValoraciones ? `${r.valoraciones} valoraciones` : 'sin valoraciones todavía'}
            />
            <Kpi
              label="Media de profesores"
              value={r.media_profesores === null ? 'Sin datos' : bruto(r.media_profesores)}
              hint={r.media_profesores === null ? 'sin notas de profesor' : 'solo nota del profesor'}
            />
            <Kpi
              label="Avisos"
              value={String(r.alertas.length)}
              hint={r.alertas.length === 0 ? 'sin alertas' : 'clases o profesores a revisar'}
            />
          </div>

          <section className="dashboard-card p-5">
            <h2 className="text-sm font-semibold text-foreground">Necesitan revisión</h2>
            {r.alertas.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {hayValoraciones
                  ? 'Sin alertas de calidad ahora mismo.'
                  : 'Sin datos de valoración todavía. Cuando los alumnos valoren sus clases aparecerán aquí las medias bajas o las caídas.'}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {r.alertas.map((a, i) => (
                  <li
                    key={`${a.tipo}-${i}`}
                    className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-foreground">{a.titulo}</p>
                      <p className="text-xs text-muted-foreground">{a.detalle}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="overflow-x-auto rounded-xl border border-border">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">Clases</h2>
              <p className="mt-0.5 text-2xs text-muted-foreground">
                Medias con su muestra visible. «Sin datos» significa que ningún alumno ha valorado esa clase.
              </p>
            </div>
            {r.clases.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                Aún no hay clases registradas. Crea una con «Nueva clase» para empezar a medir su calidad.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Fecha</th>
                    <th className="px-4 py-2 font-medium">Clase</th>
                    <th className="px-4 py-2 text-right font-medium">Media clase</th>
                    <th className="px-4 py-2 text-right font-medium">Profesor</th>
                    <th className="px-4 py-2 text-right font-medium">Checklist</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {r.clases.map((c) => (
                    <tr key={c.id} className="border-b border-border/60 align-top last:border-0">
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{fechaCorta(c.held_at)}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{c.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {[ETIQUETAS_SESION[c.kind], c.module, c.teacher, c.program_name].filter(Boolean).join(' · ')}
                        </p>
                        {c.alertas.length > 0 && (
                          <p className="mt-1 text-2xs text-amber-400">{c.alertas.map((a) => a.titulo).join(' · ')}</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        <span
                          className={
                            c.media_clase !== null && c.media_clase < 4 ? 'font-medium text-red-400' : 'text-foreground'
                          }
                        >
                          {bruto(c.media_clase)}
                        </span>
                        {c.respuestas > 0 && (
                          <span className="block text-2xs text-muted-foreground">({c.respuestas})</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        <span
                          className={
                            c.media_profesor !== null && c.media_profesor < 4
                              ? 'font-medium text-red-400'
                              : 'text-foreground'
                          }
                        >
                          {c.teacher ? bruto(c.media_profesor) : '—'}
                        </span>
                        {c.teacher && c.muestras_profesor > 0 && (
                          <span className="block text-2xs text-muted-foreground">({c.muestras_profesor})</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {c.checklist ? (
                          <>
                            <span className={c.checklist.fallos.length > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                              {c.checklist.porcentaje} %
                            </span>
                            {c.checklist.fallos.length > 0 && (
                              <span className="block text-2xs text-muted-foreground">
                                falla: {c.checklist.fallos.map((f) => f.etiqueta).join(', ')}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground">Sin revisar</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setChecklistClase(c)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:border-brand-500/60 sm:min-h-9"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {c.checklist ? 'Editar checklist' : 'Checklist'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="overflow-x-auto dashboard-card">
              <h2 className="px-5 pt-4 text-sm font-semibold text-foreground">Profesores</h2>
              {r.profesores.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">
                  Sin datos de valoración de profesores todavía.
                </p>
              ) : (
                <table className="mt-2 w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-5 py-2 font-medium">Profesor</th>
                      <th className="px-5 py-2 text-right font-medium">Muestra</th>
                      <th className="px-5 py-2 text-right font-medium">Media</th>
                      <th className="px-5 py-2 text-right font-medium">Tendencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.profesores.map((p) => (
                      <tr key={p.nombre} className="border-b border-border/60 last:border-0">
                        <td className="px-5 py-2.5">
                          <span className="text-foreground">{p.nombre}</span>
                          {p.alerta && (
                            <span className="ml-2 text-2xs text-amber-400">
                              {p.alerta === 'baja' ? 'media baja' : 'a la baja'}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums text-muted-foreground">{p.respuestas}</td>
                        <td
                          className={`px-5 py-2.5 text-right font-medium tabular-nums ${p.media !== null && p.media < 4 ? 'text-red-400' : 'text-foreground'}`}
                        >
                          {bruto(p.media)}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums text-muted-foreground">
                          {tendencia(p.tendencia)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="px-5 pb-3 pt-2 text-2xs text-muted-foreground">
                Tendencia: media de las últimas 4 semanas frente a las 4 anteriores (— si no hay muestra en las dos).
              </p>
            </section>

            <section className="overflow-x-auto dashboard-card">
              <h2 className="px-5 pt-4 text-sm font-semibold text-foreground">Formaciones</h2>
              {r.formaciones.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">
                  Sin datos de valoración por formación todavía.
                </p>
              ) : (
                <table className="mt-2 w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-5 py-2 font-medium">Formación</th>
                      <th className="px-5 py-2 text-right font-medium">Muestra</th>
                      <th className="px-5 py-2 text-right font-medium">Media clases</th>
                      <th className="px-5 py-2 text-right font-medium">Tendencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.formaciones.map((f) => (
                      <tr key={f.nombre} className="border-b border-border/60 last:border-0">
                        <td className="px-5 py-2.5 text-foreground">{f.nombre}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums text-muted-foreground">{f.respuestas}</td>
                        <td
                          className={`px-5 py-2.5 text-right font-medium tabular-nums ${f.media !== null && f.media < 4 ? 'text-red-400' : 'text-foreground'}`}
                        >
                          {bruto(f.media)}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums text-muted-foreground">
                          {tendencia(f.tendencia)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          {comentarios.length > 0 && (
            <section className="dashboard-card p-5">
              <button
                type="button"
                onClick={() => setComentariosAbiertos((v) => !v)}
                className="flex items-center gap-2 text-sm font-semibold text-foreground"
                aria-expanded={comentariosAbiertos}
              >
                Comentarios de alumnos ({comentarios.length})
                {comentariosAbiertos ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {comentariosAbiertos && (
                <ul className="mt-3 space-y-3">
                  {comentarios.map((c, i) => (
                    <li key={i} className="rounded-lg bg-muted/50 p-3 text-sm">
                      <p className="mb-1 text-xs text-muted-foreground">
                        {c.clase} · {c.formacion} · {c.rating}/5 · {c.fecha.slice(0, 10)}
                      </p>
                      <p className="whitespace-pre-wrap text-foreground">{c.comment}</p>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-2xs text-muted-foreground">
                El NPS y el feedback de formularios siguen en{' '}
                <Link href={`/${tenant}/students/feedback`} className="text-brand-400 hover:underline">
                  Feedback de alumnos
                </Link>
                .
              </p>
            </section>
          )}
        </>
      )}

      <NuevaClaseDialog
        tenant={tenant}
        formaciones={datos?.formaciones ?? []}
        abierto={nuevaAbierta}
        onClose={() => setNuevaAbierta(false)}
        onCreada={() => void cargar(undefined, true)}
      />
      <ChecklistDialog
        tenant={tenant}
        clase={checklistClase}
        onClose={() => setChecklistClase(null)}
        onGuardada={() => void cargar(undefined, true)}
      />
    </div>
  )
}
