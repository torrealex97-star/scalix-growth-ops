'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowLeft, ClipboardCheck, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Estado, FilaFicha, Persona, TONO, Tabla } from '@/components/cobros/tabla'
import { Aviso, BarraFila, Plegado, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { formatNumber } from '@/lib/utils'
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

const nota = (n: number | null) =>
  n === null ? null : formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Por debajo de 4 sobre 5 hay algo que mirar: es el mismo corte que usan los avisos. */
function Nota({ valor, n }: { valor: number | null; n: number }) {
  if (valor === null) return <span className="text-muted-foreground">Sin valorar</span>
  return (
    <span className="inline-flex items-baseline gap-2 whitespace-nowrap tabular-nums">
      {valor < 4 && (
        <span className="h-1.5 w-1.5 self-center rounded-full" style={{ background: TONO.ambar }} aria-hidden />
      )}
      <span className="font-medium text-foreground">{nota(valor)}</span>
      <span className="text-xs text-muted-foreground">{n === 1 ? '1 voto' : `${n} votos`}</span>
    </span>
  )
}

/** Notas de 1 a 5 en barras, de peor a mejor: lo que hay que mirar queda arriba. */
function Ranking({ filas, vacio }: { filas: ResumenCalidad['profesores']; vacio: string }) {
  const orden = [...filas].sort((a, b) => (a.media ?? 6) - (b.media ?? 6))
  if (!orden.length) return <p className="py-10 text-center text-sm text-muted-foreground">{vacio}</p>
  return (
    <ul className="mt-5 space-y-3.5">
      {orden.map((f) => (
        <BarraFila key={f.nombre} etiqueta={f.nombre} pct={((f.media ?? 0) / 5) * 100}>
          {f.media === null ? (
            'Sin valorar'
          ) : (
            <span title={f.respuestas === 1 ? '1 voto' : `${f.respuestas} votos`}>
              <span className="font-medium text-foreground">{nota(f.media)}</span>
              {f.tendencia !== null && Math.abs(f.tendencia) >= 0.1 && (
                <span className="ml-1.5 text-xs">
                  {f.tendencia > 0 ? '↑' : '↓'} {nota(Math.abs(f.tendencia))}
                </span>
              )}
            </span>
          )}
        </BarraFila>
      ))}
    </ul>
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
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-primary bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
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
          <DialogTitle>Repaso de la clase</DialogTitle>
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
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-primary bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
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
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-52 rounded-xl" />
        <Skeleton className="h-52 rounded-xl" />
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
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Clientes
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-foreground">Calidad de clases</h1>
          <p className="mt-1 text-sm text-muted-foreground">Qué clases gustan y cuáles hay que repasar</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setReintento((n) => n + 1)}>
            <RefreshCw /> Actualizar
          </Button>
          <Button onClick={() => setNuevaAbierta(true)}>
            <Plus /> Nueva clase
          </Button>
        </div>
      </div>

      {errorCarga && (
        <div role="alert">
          <Aviso
            titulo={r ? 'No se ha podido actualizar' : 'No se ha podido cargar la calidad de las clases'}
            accion={
              <Button variant="outline" onClick={() => setReintento((n) => n + 1)}>
                Reintentar
              </Button>
            }
          >
            {r ? 'Ves lo último que se cargó.' : errorCarga}
          </Aviso>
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
          {r.clases.length === 0 ? (
            <PrimerPaso
              titulo="Aún no hay clases registradas"
              accion={
                <Button onClick={() => setNuevaAbierta(true)}>
                  <Plus /> Nueva clase
                </Button>
              }
            >
              Registra una clase y tus clientes podrán valorarla desde su espacio. Aquí verás cuáles gustan y cuáles hay
              que repasar.
            </PrimerPaso>
          ) : (
            <>
              {r.alertas.length > 0 && (
                <Tarjeta titulo="Necesitan revisión">
                  <ul className="mt-3 divide-y divide-border">
                    {r.alertas.map((a, i) => (
                      <li key={`${a.tipo}-${i}`} className="flex items-baseline gap-3 py-2.5 text-sm">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ background: TONO.ambar }}
                          aria-hidden
                        />
                        <span>
                          <span className="font-medium">{a.titulo}</span>
                          <span className="text-muted-foreground"> · {a.detalle}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Tarjeta>
              )}

              {hayValoraciones ? (
                <div className="grid gap-4 lg:grid-cols-2">
                  <Tarjeta
                    titulo="Profesores"
                    nota={r.media_profesores === null ? undefined : `Media ${nota(r.media_profesores)} de 5`}
                  >
                    <Ranking filas={r.profesores} vacio="Nadie ha puntuado a los profesores todavía." />
                  </Tarjeta>
                  <Tarjeta
                    titulo="Formaciones"
                    nota={r.media_clases === null ? undefined : `Media ${nota(r.media_clases)} de 5`}
                  >
                    <Ranking filas={r.formaciones} vacio="Nadie ha puntuado las clases todavía." />
                  </Tarjeta>
                </div>
              ) : (
                <Aviso titulo="Ningún cliente ha puntuado todavía">
                  Las clases se valoran desde el espacio de cada cliente. Mientras tanto puedes repasarlas tú con la
                  checklist.
                </Aviso>
              )}

              <section className="space-y-3" aria-labelledby="clases">
                <h2 id="clases" className="text-sm font-semibold text-foreground">
                  Clases
                </h2>
                <Tabla columnas={['Clase', 'Fecha', 'Nota', 'Profesor', 'Repaso del equipo', '']}>
                  {r.clases.map((c) => (
                    <FilaFicha key={c.id} href={null} onAbrir={() => setChecklistClase(c)}>
                      <td className="max-w-80 p-3">
                        <Persona
                          href={null}
                          onAbrir={() => setChecklistClase(c)}
                          nombre={c.title}
                          detalle={[ETIQUETAS_SESION[c.kind], c.module, c.program_name].filter(Boolean).join(' · ')}
                        />
                      </td>
                      <td className="whitespace-nowrap p-3 text-muted-foreground">{fechaCorta(c.held_at)}</td>
                      <td className="p-3">
                        <Nota valor={c.media_clase} n={c.respuestas} />
                      </td>
                      <td className="p-3">
                        {c.teacher ? (
                          <>
                            <span className="block">{c.teacher}</span>
                            <Nota valor={c.media_profesor} n={c.muestras_profesor} />
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="max-w-56 p-3">
                        {!c.checklist ? (
                          <Estado tono="gris">Sin revisar</Estado>
                        ) : c.checklist.fallos.length ? (
                          <>
                            <Estado tono="ambar">Falla algo</Estado>
                            <span className="mt-1 block truncate text-xs text-muted-foreground">
                              No cumple: {c.checklist.fallos.map((f) => f.etiqueta.toLowerCase()).join(', ')}
                            </span>
                          </>
                        ) : (
                          <Estado tono="verde">Todo bien</Estado>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <Button size="sm" variant="outline" onClick={() => setChecklistClase(c)}>
                          <ClipboardCheck /> {c.checklist ? 'Editar repaso' : 'Repasar'}
                        </Button>
                      </td>
                    </FilaFicha>
                  ))}
                </Tabla>
              </section>
            </>
          )}

          {comentarios.length > 0 && (
            <Plegado titulo="Comentarios de clientes" resumen={formatNumber(comentarios.length)}>
              <ul className="divide-y divide-border">
                {comentarios.map((c, i) => (
                  <li key={i} className="px-4 py-3 text-sm">
                    <p className="whitespace-pre-wrap text-foreground">{c.comment}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {c.rating} de 5 · {c.clase} · {c.formacion} · {fechaCorta(c.fecha.slice(0, 10))}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
                Lo que responden en formularios está en{' '}
                <Link href={`/${tenant}/students/feedback`} className="text-brand-400 hover:underline">
                  Feedback de clientes
                </Link>
                .
              </p>
            </Plegado>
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
