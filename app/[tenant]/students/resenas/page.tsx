'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, Copy, ExternalLink, Gift, MessageSquare, RefreshCw, Star, Video } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import {
  ETIQUETAS_ESTADO_REFERIDO,
  ETIQUETAS_ESTADO_RESENA,
  ETIQUETAS_ESTADO_VIDEO,
  ETIQUETAS_MOMENTO_RECOMPENSA,
  MOMENTOS_RECOMPENSA,
  enlaceReferido,
  fechaCorta,
  resumenResenas,
  type MomentoRecompensa,
} from '@/lib/students/resenas'

type Config = {
  activa: boolean
  enlace_base: string | null
  recompensa_momento: MomentoRecompensa
  recompensa_descripcion: string | null
}

type Resena = {
  id: string
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  milestone: string
  status: string
  rating: number | null
  title: string | null
  body: string | null
  use_permission: boolean
  publish_landing: boolean
  requested_at: string
  submitted_at: string | null
  reviewed_at: string | null
}

type Video = {
  id: string
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  video_url: string
  use_permission: boolean
  publish_landing: boolean
  status: string
  submitted_at: string
  reviewed_at: string | null
}

type Referido = {
  id: string
  formation_id: string
  referidor: string
  code: string
  contact_id: string
  referido: string
  sale_id: string | null
  status: string
  reward_paid_at: string | null
  created_at: string
}

type Alumno = {
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  hub_token: string
  referral_code: string | null
  resena_estado: string | null
  video_estado: string | null
  referidos_registrados: number
  referidos_activos: number
  referidos_pagados: number
}

type Respuesta = {
  ok: true
  config: Config
  resenas: Resena[]
  videos: Video[]
  referidos: Referido[]
  alumnos: Alumno[]
  truncada: boolean
}

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

const COLOR_ESTADO: Record<string, string> = {
  solicitada: 'border-border bg-muted text-muted-foreground',
  recibida: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  aprobada: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  rechazada: 'border-red-500/40 bg-red-500/10 text-red-300',
  aprobado: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  rechazado: 'border-red-500/40 bg-red-500/10 text-red-300',
  recibido: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  registrado: 'border-border bg-muted text-muted-foreground',
  activo: 'border-brand-500/40 bg-brand-500/10 text-brand-300',
  pagado: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
}

function Etiqueta({ estado, texto }: { estado: string; texto?: string }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-2xs ${COLOR_ESTADO[estado] ?? 'border-border bg-muted text-muted-foreground'}`}
    >
      {texto ?? estado}
    </span>
  )
}

export default function ResenasPage() {
  const tenant = useTenant()
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [guardandoConfig, setGuardandoConfig] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [copiado, setCopiado] = useState<string | null>(null)

  const recargar = useCallback(() => setRecarga((n) => n + 1), [])

  useEffect(() => {
    let cancelado = false
    setCargando(true)
    setError('')
    fetch(`/api/${tenant}/evergreen/students/reviews`)
      .then(async (res) => {
        const j = await res.json().catch(() => ({}))
        if (cancelado) return
        if (!res.ok || !j.ok) {
          setError(j.error || 'No se pudo cargar reseñas y referidos.')
          return
        }
        setDatos(j as Respuesta)
        setConfig((j as Respuesta).config)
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

  const copiar = async (texto: string, clave: string) => {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(clave)
      setTimeout(() => setCopiado(null), 2000)
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto a mano.')
    }
  }

  const guardarConfig = async () => {
    if (!config) return
    setGuardandoConfig(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/referrals`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activa: config.activa,
          enlace_base: config.enlace_base && config.enlace_base.trim() ? config.enlace_base.trim() : null,
          recompensa_momento: config.recompensa_momento,
          recompensa_descripcion: config.recompensa_descripcion?.trim() || null,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la configuración.')
        return
      }
      toast.success('Configuración de referidos guardada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardandoConfig(false)
    }
  }

  const pedirResena = async (alumno: Alumno) => {
    setOcupado(`pedir:${alumno.formation_id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formationId: alumno.formation_id }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo pedir la reseña.')
        return
      }
      toast.success(j.ya_existia ? 'Ya existe una solicitud de reseña para este alumno' : 'Reseña solicitada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const moderarResena = async (r: Resena, status: 'aprobada' | 'rechazada', publishLanding?: boolean) => {
    setOcupado(`resena:${r.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          ...(publishLanding !== undefined ? { publishLanding } : {}),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la reseña.')
        return
      }
      toast.success('Reseña actualizada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const moderarVideo = async (v: Video, status: 'aprobado' | 'rechazado', publishLanding?: boolean) => {
    setOcupado(`video:${v.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews/videos/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          ...(publishLanding !== undefined ? { publishLanding } : {}),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar el vídeo.')
        return
      }
      toast.success('Vídeo actualizado')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const marcarRecompensa = async (ref: Referido, pagado: boolean) => {
    setOcupado(`ref:${ref.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/referrals/${ref.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pagado }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo actualizar el referido.')
        return
      }
      toast.success(pagado ? 'Recompensa marcada como pagada' : 'Recompensa revertida')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const resumen = resumenResenas(datos?.resenas ?? [])
  const pendientes = (datos?.resenas ?? []).filter((r) => r.status === 'solicitada')
  const respondidas = (datos?.resenas ?? []).filter((r) => r.status !== 'solicitada')
  const sinSolicitud = (datos?.alumnos ?? []).filter((a) => !a.resena_estado)
  const origen = typeof window !== 'undefined' ? window.location.origin : ''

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
              <MessageSquare className="h-5 w-5 text-brand-400" /> Reseñas y referidos
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Reseñas escritas, vídeos testimoniales y referidos del alumno. Reseña y vídeo se guardan por separado; el
              sistema de afiliados no se duplica.
            </p>
          </div>
        </div>
        <button type="button" onClick={recargar} className={CLASE_BOTON} disabled={cargando}>
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} /> Actualizar
        </button>
      </div>

      {cargando && !datos ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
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
              Hay más datos de los que se muestran en esta vista.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">Reseñas recibidas</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{resumen.recibidas}</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">Nota media</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                {resumen.media === null ? 'Sin datos' : resumen.media.toFixed(2)}
              </p>
              <p className="mt-0.5 text-2xs text-muted-foreground">Sin reseñas no hay media</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">Aprobadas</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{resumen.aprobadas}</p>
            </div>
            <div className="dashboard-card p-4">
              <p className="text-xs text-muted-foreground">Solicitudes pendientes</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{resumen.pendientes}</p>
            </div>
          </div>

          <section className="dashboard-card p-5" aria-labelledby="resenas-recibidas">
            <h2 id="resenas-recibidas" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Star className="h-4 w-4 text-brand-400" /> Reseñas escritas
            </h2>
            {respondidas.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Sin datos: aún ningún alumno ha enviado su reseña.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {respondidas.map((r) => (
                  <li key={r.id} className="rounded-lg border border-border bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {r.alumno}{' '}
                          <span className="font-normal text-muted-foreground">
                            · {r.programa}
                            {r.cohorte ? ` · ${r.cohorte}` : ''}
                          </span>
                        </p>
                        <p className="mt-0.5 text-2xs text-muted-foreground">
                          Solicitada {fechaCorta(r.requested_at)}
                          {r.submitted_at ? ` · Enviada ${fechaCorta(r.submitted_at)}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {r.rating !== null && (
                          <span className="text-xs tabular-nums text-brand-300">{r.rating} / 5</span>
                        )}
                        <Etiqueta
                          estado={r.status}
                          texto={ETIQUETAS_ESTADO_RESENA[r.status as keyof typeof ETIQUETAS_ESTADO_RESENA] ?? r.status}
                        />
                      </div>
                    </div>
                    {r.title && <p className="mt-2 text-sm font-medium text-foreground">{r.title}</p>}
                    {r.body && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{r.body}</p>}
                    <p className="mt-2 text-2xs text-muted-foreground">
                      {r.use_permission ? 'Con permiso de uso' : 'Sin permiso de uso'}
                      {r.publish_landing ? ' · Publicada en landing' : ''}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {r.status !== 'aprobada' && (
                        <button
                          type="button"
                          onClick={() => moderarResena(r, 'aprobada')}
                          disabled={ocupado === `resena:${r.id}`}
                          className={CLASE_BOTON_PRIMARIO}
                        >
                          Aprobar
                        </button>
                      )}
                      {r.status !== 'rechazada' && (
                        <button
                          type="button"
                          onClick={() => moderarResena(r, 'rechazada')}
                          disabled={ocupado === `resena:${r.id}`}
                          className={`${CLASE_BOTON} text-red-400`}
                        >
                          Rechazar
                        </button>
                      )}
                      {r.status === 'aprobada' && (
                        <label
                          className={`flex min-h-11 items-center gap-2 text-xs sm:min-h-9 ${
                            r.use_permission ? 'text-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={r.publish_landing}
                            disabled={!r.use_permission || ocupado === `resena:${r.id}`}
                            onChange={(e) => moderarResena(r, 'aprobada', e.target.checked)}
                            className="h-4 w-4 accent-brand-600"
                          />
                          Publicar en landing
                          {!r.use_permission && ' (falta permiso)'}
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dashboard-card p-5" aria-labelledby="resenas-pendientes">
            <h2 id="resenas-pendientes" className="text-sm font-semibold text-foreground">
              Solicitudes pendientes de respuesta
            </h2>
            {pendientes.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No hay solicitudes pendientes.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {pendientes.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-foreground">
                        {r.alumno} <span className="text-muted-foreground">· {r.programa}</span>
                      </p>
                      <p className="mt-0.5 text-2xs text-muted-foreground">
                        Solicitada {fechaCorta(r.requested_at)} (
                        {r.milestone === 'manual' ? 'pedida a mano' : 'automática al lograr el primer resultado'})
                      </p>
                    </div>
                    {(() => {
                      const a = datos.alumnos.find((x) => x.formation_id === r.formation_id)
                      if (!a) return null
                      const url = `${origen}/hub/${a.hub_token}`
                      return (
                        <button
                          type="button"
                          onClick={() => copiar(url, `hub:${r.formation_id}`)}
                          className={CLASE_BOTON}
                        >
                          <Copy className="h-3.5 w-3.5" />{' '}
                          {copiado === `hub:${r.formation_id}` ? 'Copiado' : 'Copiar enlace del hub'}
                        </button>
                      )
                    })()}
                  </li>
                ))}
              </ul>
            )}
            {sinSolicitud.length > 0 && (
              <div className="mt-5 border-t border-border pt-4">
                <h3 className="text-xs font-medium text-muted-foreground">Alumnos sin solicitud de reseña</h3>
                <ul className="mt-2 space-y-2">
                  {sinSolicitud.map((a) => (
                    <li
                      key={a.formation_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                    >
                      <p className="text-sm text-foreground">
                        {a.alumno} <span className="text-muted-foreground">· {a.programa}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => pedirResena(a)}
                        disabled={ocupado === `pedir:${a.formation_id}`}
                        className={CLASE_BOTON}
                      >
                        Pedir reseña
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="dashboard-card p-5" aria-labelledby="videos-testimonios">
            <h2 id="videos-testimonios" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Video className="h-4 w-4 text-brand-400" /> Vídeos testimoniales
            </h2>
            {datos.videos.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Sin datos: aún ningún alumno ha enviado su vídeo.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {datos.videos.map((v) => (
                  <li key={v.id} className="rounded-lg border border-border bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {v.alumno}{' '}
                          <span className="font-normal text-muted-foreground">
                            · {v.programa}
                            {v.cohorte ? ` · ${v.cohorte}` : ''}
                          </span>
                        </p>
                        <p className="mt-0.5 text-2xs text-muted-foreground">Enviado {fechaCorta(v.submitted_at)}</p>
                      </div>
                      <Etiqueta
                        estado={v.status}
                        texto={ETIQUETAS_ESTADO_VIDEO[v.status as keyof typeof ETIQUETAS_ESTADO_VIDEO] ?? v.status}
                      />
                    </div>
                    <a
                      href={v.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-brand-400 hover:underline"
                    >
                      Abrir vídeo <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <p className="mt-1 text-2xs text-muted-foreground">
                      {v.use_permission ? 'Con permiso de uso' : 'Sin permiso de uso'}
                      {v.publish_landing ? ' · Publicado en landing' : ''}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {v.status !== 'aprobado' && (
                        <button
                          type="button"
                          onClick={() => moderarVideo(v, 'aprobado')}
                          disabled={ocupado === `video:${v.id}`}
                          className={CLASE_BOTON_PRIMARIO}
                        >
                          Aprobar
                        </button>
                      )}
                      {v.status !== 'rechazado' && (
                        <button
                          type="button"
                          onClick={() => moderarVideo(v, 'rechazado')}
                          disabled={ocupado === `video:${v.id}`}
                          className={`${CLASE_BOTON} text-red-400`}
                        >
                          Rechazar
                        </button>
                      )}
                      {v.status === 'aprobado' && (
                        <label
                          className={`flex min-h-11 items-center gap-2 text-xs sm:min-h-9 ${
                            v.use_permission ? 'text-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={v.publish_landing}
                            disabled={!v.use_permission || ocupado === `video:${v.id}`}
                            onChange={(e) => moderarVideo(v, 'aprobado', e.target.checked)}
                            className="h-4 w-4 accent-brand-600"
                          />
                          Publicar en landing
                          {!v.use_permission && ' (falta permiso)'}
                        </label>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dashboard-card p-5" aria-labelledby="config-referidos">
            <h2 id="config-referidos" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Gift className="h-4 w-4 text-brand-400" /> Referidos del alumno
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              El código del alumno se resuelve con el mismo parámetro ?ref= que los colaboradores. Si un código es de un
              colaborador activo, gana el sistema de afiliados existente.
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
                <input
                  type="checkbox"
                  checked={config.activa}
                  onChange={(e) => setConfig({ ...config, activa: e.target.checked })}
                  className="h-4 w-4 accent-brand-600"
                />
                Referidos activos
              </label>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">URL base del enlace (https)</span>
                <input
                  value={config.enlace_base ?? ''}
                  onChange={(e) => setConfig({ ...config, enlace_base: e.target.value || null })}
                  placeholder="https://tu-formacion.example/formulario"
                  className={`${CLASE_INPUT} mt-1`}
                />
              </label>
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Momento de la recompensa</span>
                <select
                  value={config.recompensa_momento}
                  onChange={(e) => setConfig({ ...config, recompensa_momento: e.target.value as MomentoRecompensa })}
                  className={`${CLASE_INPUT} mt-1`}
                >
                  {MOMENTOS_RECOMPENSA.map((m) => (
                    <option key={m} value={m}>
                      {ETIQUETAS_MOMENTO_RECOMPENSA[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm lg:col-span-2">
                <span className="text-xs text-muted-foreground">Descripción de la recompensa (opcional)</span>
                <input
                  value={config.recompensa_descripcion ?? ''}
                  onChange={(e) => setConfig({ ...config, recompensa_descripcion: e.target.value || null })}
                  maxLength={300}
                  placeholder="Ej.: un mes gratis en la siguiente formación"
                  className={`${CLASE_INPUT} mt-1`}
                />
              </label>
            </div>
            <div className="mt-4">
              <button type="button" onClick={guardarConfig} disabled={guardandoConfig} className={CLASE_BOTON_PRIMARIO}>
                {guardandoConfig ? 'Guardando…' : 'Guardar configuración'}
              </button>
            </div>
          </section>

          <section className="dashboard-card p-5" aria-labelledby="lista-referidos">
            <h2 id="lista-referidos" className="text-sm font-semibold text-foreground">
              Seguimiento de referidos
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Registrado: llegó con el código del alumno. Activo: ya tiene venta. Pagado: recompensa entregada.
            </p>
            {datos.referidos.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Sin datos: aún no hay referidos registrados.</p>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Referidor</th>
                      <th className="px-3 py-2 font-medium">Referido</th>
                      <th className="px-3 py-2 font-medium">Código</th>
                      <th className="px-3 py-2 font-medium">Estado</th>
                      <th className="px-3 py-2 font-medium">Fecha</th>
                      <th className="px-3 py-2 font-medium">Recompensa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.referidos.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 last:border-0">
                        <td className="px-3 py-2 text-foreground">{r.referidor}</td>
                        <td className="px-3 py-2 text-foreground">{r.referido}</td>
                        <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{r.code}</td>
                        <td className="px-3 py-2">
                          <Etiqueta
                            estado={r.status}
                            texto={
                              ETIQUETAS_ESTADO_REFERIDO[r.status as keyof typeof ETIQUETAS_ESTADO_REFERIDO] ?? r.status
                            }
                          />
                        </td>
                        <td className="px-3 py-2 tabular-nums text-muted-foreground">{fechaCorta(r.created_at)}</td>
                        <td className="px-3 py-2">
                          {r.status === 'pagado' ? (
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-xs text-muted-foreground">
                                Pagada {r.reward_paid_at ? fechaCorta(r.reward_paid_at) : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => marcarRecompensa(r, false)}
                                disabled={ocupado === `ref:${r.id}`}
                                className={CLASE_BOTON}
                              >
                                Revertir
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => marcarRecompensa(r, true)}
                              disabled={!r.sale_id || ocupado === `ref:${r.id}`}
                              className={CLASE_BOTON}
                              title={!r.sale_id ? 'El referido aún no tiene venta' : undefined}
                            >
                              Marcar pagada
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {datos.alumnos.length > 0 && (
              <div className="mt-5 border-t border-border pt-4">
                <h3 className="text-xs font-medium text-muted-foreground">Enlaces de referido por alumno</h3>
                {!config.enlace_base && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Configura la URL base para generar enlaces completos. Mientras tanto solo hay código.
                  </p>
                )}
                <ul className="mt-2 space-y-2">
                  {datos.alumnos.map((a) => {
                    const enlace = a.referral_code ? enlaceReferido(config.enlace_base, a.referral_code) : null
                    return (
                      <li
                        key={a.formation_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-foreground">
                            {a.alumno} <span className="text-muted-foreground">· {a.programa}</span>
                          </p>
                          <p className="mt-0.5 break-all font-mono text-2xs text-muted-foreground">
                            {enlace ?? (a.referral_code ? `Código ${a.referral_code}` : 'Sin código')}
                          </p>
                        </div>
                        {enlace && (
                          <button
                            type="button"
                            onClick={() => copiar(enlace, `ref:${a.formation_id}`)}
                            className={CLASE_BOTON}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {copiado === `ref:${a.formation_id}` ? 'Copiado' : 'Copiar enlace'}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}
