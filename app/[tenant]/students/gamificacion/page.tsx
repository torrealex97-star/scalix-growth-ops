'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, Award, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useTenant } from '@/lib/tenant-context'
import {
  CLAVES_HITO_PUNTOS,
  ETIQUETAS_HITO_PUNTOS,
  PUNTOS_HITO_DEFECTO,
  type ClaveHitoPuntos,
  type InsigniaGanada,
} from '@/lib/students/gamificacion'

type Config = {
  activa: boolean
  ranking_activo: boolean
  puntos_hito: Record<ClaveHitoPuntos, number>
  puntos_racha: number
  racha_minima: number
}

type Mision = {
  id: string
  title: string
  description: string | null
  points: number
  active: boolean
  created_at: string
}

type Alumno = {
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  puntos: number
  racha_actual: number
  racha_maxima: number
  insignias: InsigniaGanada[]
  misiones_completadas: string[]
  alias_ranking: string | null
}

type RespuestaGamificacion = {
  ok: true
  config: Config
  misiones: Mision[]
  alumnos: Alumno[]
  truncada: boolean
}

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

const numero = (v: string, min: number, max: number): number => {
  const n = Math.trunc(Number(v))
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

function MisionDialog({
  tenant,
  abierto,
  mision,
  onClose,
  onGuardada,
}: {
  tenant: string
  abierto: boolean
  mision: Mision | null
  onClose: () => void
  onGuardada: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [points, setPoints] = useState(10)
  const [active, setActive] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!abierto) return
    setTitle(mision?.title ?? '')
    setDescription(mision?.description ?? '')
    setPoints(mision?.points ?? 10)
    setActive(mision?.active ?? true)
    setError('')
  }, [abierto, mision])

  const guardar = async () => {
    setError('')
    if (!title.trim()) {
      setError('El título de la misión es obligatorio.')
      return
    }
    setGuardando(true)
    try {
      const url = mision
        ? `/api/${tenant}/evergreen/students/gamification/missions/${mision.id}`
        : `/api/${tenant}/evergreen/students/gamification/missions`
      const res = await fetch(url, {
        method: mision ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          points,
          active,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la misión.')
        return
      }
      toast.success(mision ? 'Misión actualizada' : 'Misión creada')
      onGuardada()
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
          <DialogTitle>{mision ? 'Editar misión' : 'Nueva misión'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Título</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="Ej.: Comparte tu primer avance"
              className={`${CLASE_INPUT} mt-1`}
            />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Descripción (opcional)</span>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Qué tiene que hacer el alumno para completarla"
              className="mt-1 text-base sm:text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Puntos (1-1000)</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={points}
                onChange={(e) => setPoints(numero(e.target.value, 1, 1000))}
                className={`${CLASE_INPUT} mt-1 tabular-nums`}
              />
            </label>
            <label className="flex min-h-11 items-end gap-2 text-sm text-foreground sm:min-h-9">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              Misión activa
            </label>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className={CLASE_BOTON} disabled={guardando}>
              Cancelar
            </button>
            <button type="button" onClick={guardar} className={CLASE_BOTON_PRIMARIO} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default function GamificacionPage() {
  const tenant = useTenant()
  const [datos, setDatos] = useState<RespuestaGamificacion | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [guardandoConfig, setGuardandoConfig] = useState(false)
  const [dialogo, setDialogo] = useState<{ abierto: boolean; mision: Mision | null }>({
    abierto: false,
    mision: null,
  })
  const [ocupado, setOcupado] = useState<string | null>(null)

  const recargar = useCallback(() => setRecarga((n) => n + 1), [])

  useEffect(() => {
    let cancelado = false
    setCargando(true)
    setError('')
    fetch(`/api/${tenant}/evergreen/students/gamification`)
      .then(async (res) => {
        const j = await res.json().catch(() => ({}))
        if (cancelado) return
        if (!res.ok || !j.ok) {
          setError(j.error || 'No se pudo cargar la gamificación.')
          return
        }
        setDatos(j as RespuestaGamificacion)
        setConfig((j as RespuestaGamificacion).config)
      })
      .catch(() => {
        if (!cancelado) setError('Error de conexión. Inténtalo de nuevo.')
      })
      .finally(() => {
        if (!cancelado) setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [tenant, recarga])

  const guardarConfig = async () => {
    if (!config) return
    setGuardandoConfig(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/gamification`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la configuración.')
        return
      }
      toast.success('Configuración guardada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardandoConfig(false)
    }
  }

  const borrarMision = async (mision: Mision) => {
    if (!window.confirm(`¿Borrar la misión «${mision.title}»? Se retirarán sus puntos.`)) return
    setOcupado(`mision:${mision.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/gamification/missions/${mision.id}`, {
        method: 'DELETE',
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo borrar la misión.')
        return
      }
      toast.success('Misión borrada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const alternarCompletada = async (alumno: Alumno, mision: Mision, completada: boolean) => {
    const clave = `comp:${alumno.formation_id}:${mision.id}`
    setOcupado(clave)
    try {
      const res = completada
        ? await fetch(
            `/api/${tenant}/evergreen/students/gamification/completions?missionId=${encodeURIComponent(
              mision.id
            )}&formationId=${encodeURIComponent(alumno.formation_id)}`,
            { method: 'DELETE' }
          )
        : await fetch(`/api/${tenant}/evergreen/students/gamification/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ missionId: mision.id, formationId: alumno.formation_id }),
          })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo actualizar la misión del alumno.')
        return
      }
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const misionesActivas = (datos?.misiones ?? []).filter((m) => m.active)

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href={`/${tenant}/students`}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground sm:min-h-9 sm:min-w-9"
            aria-label="Volver a Alumnos"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground">
              <Award className="h-5 w-5 text-brand-400" /> Gamificación
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Puntos por hitos, rachas, insignias y misiones. El ranking es opcional y solo con alias.
            </p>
          </div>
        </div>
        <button type="button" onClick={recargar} className={CLASE_BOTON} disabled={cargando}>
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} /> Actualizar
        </button>
      </div>

      {cargando && !datos ? (
        <div className="space-y-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : error ? (
        <div className="dashboard-card flex flex-col items-start gap-3 p-6" role="alert">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-amber-400" /> {error}
          </p>
          <button type="button" onClick={recargar} className={CLASE_BOTON}>
            <RefreshCw className="h-3.5 w-3.5" /> Reintentar
          </button>
        </div>
      ) : datos && config ? (
        <>
          {datos.truncada && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
              Hay más alumnos de los que se muestran en esta vista.
            </p>
          )}
          {!config.activa && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              La gamificación está desactivada: el hub del alumno no muestra puntos ni misiones.
            </p>
          )}

          <section className="dashboard-card p-5" aria-labelledby="cfg-gamif">
            <h2 id="cfg-gamif" className="text-sm font-semibold text-foreground">
              Configuración de la subcuenta
            </h2>
            <div className="mt-4 flex flex-wrap gap-4">
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
                <input
                  type="checkbox"
                  checked={config.activa}
                  onChange={(e) => setConfig({ ...config, activa: e.target.checked })}
                  className="h-4 w-4 accent-brand-600"
                />
                Gamificación activa
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
                <input
                  type="checkbox"
                  checked={config.ranking_activo}
                  onChange={(e) => setConfig({ ...config, ranking_activo: e.target.checked })}
                  className="h-4 w-4 accent-brand-600"
                />
                Ranking por cohorte (opt-in con alias)
              </label>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CLAVES_HITO_PUNTOS.map((clave) => (
                <label key={clave} className="block text-sm">
                  <span className="text-xs text-muted-foreground">{ETIQUETAS_HITO_PUNTOS[clave]}</span>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={config.puntos_hito[clave] ?? PUNTOS_HITO_DEFECTO[clave]}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        puntos_hito: {
                          ...config.puntos_hito,
                          [clave]: numero(e.target.value, 0, 1000),
                        },
                      })
                    }
                    className={`${CLASE_INPUT} mt-1 tabular-nums`}
                  />
                </label>
              ))}
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Puntos por día de racha (0-1000)</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={config.puntos_racha}
                  onChange={(e) => setConfig({ ...config, puntos_racha: numero(e.target.value, 0, 1000) })}
                  className={`${CLASE_INPUT} mt-1 tabular-nums`}
                />
              </label>
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Racha mínima para insignia (1-365 días)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={config.racha_minima}
                  onChange={(e) => setConfig({ ...config, racha_minima: numero(e.target.value, 1, 365) })}
                  className={`${CLASE_INPUT} mt-1 tabular-nums`}
                />
              </label>
            </div>
            <div className="mt-4">
              <button type="button" onClick={guardarConfig} disabled={guardandoConfig} className={CLASE_BOTON_PRIMARIO}>
                {guardandoConfig ? 'Guardando…' : 'Guardar configuración'}
              </button>
            </div>
          </section>

          <section className="dashboard-card p-5" aria-labelledby="misiones-gamif">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="misiones-gamif" className="text-sm font-semibold text-foreground">
                Misiones
              </h2>
              <button
                type="button"
                onClick={() => setDialogo({ abierto: true, mision: null })}
                className={CLASE_BOTON_PRIMARIO}
              >
                <Plus className="h-3.5 w-3.5" /> Nueva misión
              </button>
            </div>
            {datos.misiones.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Aún no hay misiones configuradas.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {datos.misiones.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {m.title}
                        {!m.active && (
                          <span className="ml-2 rounded-full border border-border bg-muted px-2 py-0.5 text-2xs text-muted-foreground">
                            Inactiva
                          </span>
                        )}
                      </p>
                      {m.description && <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>}
                      <p className="mt-1 text-xs tabular-nums text-brand-400">+{m.points} puntos</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDialogo({ abierto: true, mision: m })}
                        className={CLASE_BOTON}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => borrarMision(m)}
                        disabled={ocupado === `mision:${m.id}`}
                        className={`${CLASE_BOTON} text-red-400`}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Borrar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dashboard-card p-5" aria-labelledby="alumnos-gamif">
            <h2 id="alumnos-gamif" className="text-sm font-semibold text-foreground">
              Progreso de alumnos
            </h2>
            {datos.alumnos.length > 0 && misionesActivas.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                Toca una misión para marcarla como hecha o deshacerla. Sus puntos se suman o restan al momento.
              </p>
            )}
            {datos.alumnos.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Sin datos: aún no hay alumnos con formación y hub.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {datos.alumnos.map((a) => {
                  const ganadas = a.insignias.filter((i) => i.ganada)
                  return (
                    <li key={a.formation_id} className="rounded-lg border border-border bg-card p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">{a.alumno}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {a.programa}
                            {a.cohorte ? ` · ${a.cohorte}` : ''}
                            {a.alias_ranking ? ` · ranking como “${a.alias_ranking}”` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-muted-foreground">
                          <span className="text-sm font-semibold text-foreground">{a.puntos} pts</span>
                          <span>
                            Racha {a.racha_actual} {a.racha_actual === 1 ? 'día' : 'días'} · máx. {a.racha_maxima}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {ganadas.length === 0 ? (
                          <span className="text-2xs text-muted-foreground">Sin insignias todavía</span>
                        ) : (
                          ganadas.map((i) => (
                            <span
                              key={i.id}
                              title={i.descripcion}
                              className="rounded-full border border-brand-500/40 bg-brand-500/10 px-2 py-0.5 text-2xs text-brand-300"
                            >
                              {i.nombre}
                            </span>
                          ))
                        )}
                      </div>
                      {misionesActivas.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {misionesActivas.map((m) => {
                            const completada = a.misiones_completadas.includes(m.id)
                            const ocupadoClave = `comp:${a.formation_id}:${m.id}`
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => alternarCompletada(a, m, completada)}
                                disabled={ocupado === ocupadoClave}
                                aria-pressed={completada}
                                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors sm:min-h-8 ${
                                  completada
                                    ? 'border-brand-500/50 bg-brand-500/15 text-brand-200'
                                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                {m.title} · +{m.points}
                                {completada ? ' · hecha' : ''}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}

      <MisionDialog
        tenant={tenant}
        abierto={dialogo.abierto}
        mision={dialogo.mision}
        onClose={() => setDialogo({ abierto: false, mision: null })}
        onGuardada={recargar}
      />
    </div>
  )
}
