'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Award,
  BookOpen,
  ExternalLink,
  FileText,
  LayoutTemplate,
  Library,
  Link2,
  LockKeyhole,
  MonitorPlay,
  Video,
  type LucideIcon,
} from 'lucide-react'

type RecursoHubPublico = {
  id: string
  tipo: string
  tipoEtiqueta: string
  titulo: string
  descripcion: string | null
  url: string
}

type EtapaHubPublica = {
  id: string | null
  nombre: string
  categoria: string | null
  recursos: RecursoHubPublico[]
}

type MiValoracion = { clase: number; profesor: number | null; comentario: string | null }

type ClaseHub = {
  id: string
  titulo: string
  tipo: string
  tipoEtiqueta: string
  modulo: string | null
  profesor: string | null
  fecha: string
  url: string | null
  miValoracion: MiValoracion | null
}

type InsigniaHub = { id: string; nombre: string; descripcion: string; ganada: boolean }

type MisionHub = { id: string; title: string; description: string | null; points: number; completada: boolean }

type GamificacionHubDatos = {
  puntos: number
  racha_actual: number
  racha_maxima: number
  insignias: InsigniaHub[]
  misiones: MisionHub[]
  optin: { alias: string } | null
  ranking_disponible: boolean
  ranking: {
    grupo: string
    posicion: number | null
    total: number
    filas: { alias: string; puntos: number; yo: boolean }[]
  } | null
}

type DatosHub = {
  ok: true
  alumno: { nombre: string }
  formacion: {
    programa: string
    edicion: string | null
    cohorte: string | null
    fechaInicio: string | null
    plataforma: string
    enlaceAcceso: string | null
  }
  etapas: EtapaHubPublica[]
  clases: ClaseHub[]
  gamificacion: GamificacionHubDatos | null
}

function RankingGamificacion({
  token,
  g,
  onChanged,
}: {
  token: string
  g: GamificacionHubDatos
  onChanged: () => void
}) {
  const [alias, setAlias] = useState(g.optin?.alias ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  const enviar = async (optIn: boolean) => {
    setError('')
    if (optIn && !alias.trim()) {
      setError('Escribe un alias para el ranking.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/gamification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optIn, alias: optIn ? alias.trim() : null }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar tu preferencia.')
        return
      }
      onChanged()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  if (!g.ranking_disponible) return null

  return (
    <div className="mt-5 border-t border-border pt-5">
      <h3 className="text-sm font-semibold text-foreground">Ranking de tu cohorte (opcional)</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Participar es voluntario. Si entras, los demás solo verán tu alias; nunca tu nombre ni tu correo.
      </p>
      {g.optin && g.ranking && (
        <div className="mt-3">
          <p className="text-xs text-muted-foreground">
            {g.ranking.grupo}
            {g.ranking.posicion !== null ? ` · puesto ${g.ranking.posicion} de ${g.ranking.total}` : ''}
          </p>
          <div className="mt-2 overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Alias</th>
                  <th className="px-3 py-2 text-right font-medium">Puntos</th>
                </tr>
              </thead>
              <tbody>
                {g.ranking.filas.map((f, i) => (
                  <tr key={`${f.alias}-${i}`} className={f.yo ? 'bg-brand-500/10' : ''}>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">{i + 1}</td>
                    <td className="px-3 py-2 text-foreground">
                      {f.alias}
                      {f.yo && <span className="ml-2 text-2xs text-brand-400">Tú</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{f.puntos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="text-xs text-muted-foreground">Alias visible</span>
          <input
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            maxLength={40}
            placeholder="Tu alias"
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:w-56"
          />
        </label>
        <button
          type="button"
          onClick={() => enviar(true)}
          disabled={guardando}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
        >
          {guardando ? 'Guardando…' : g.optin ? 'Actualizar alias' : 'Entrar en el ranking'}
        </button>
        {g.optin && (
          <button
            type="button"
            onClick={() => enviar(false)}
            disabled={guardando}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm text-foreground sm:min-h-9"
          >
            Salir del ranking
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  )
}

function ValorarClase({
  token,
  clase,
  onGuardada,
}: {
  token: string
  clase: ClaseHub
  onGuardada: (id: string, valoracion: MiValoracion) => void
}) {
  const [abierta, setAbierta] = useState(false)
  const [claseNota, setClaseNota] = useState(String(clase.miValoracion?.clase ?? ''))
  const [profesorNota, setProfesorNota] = useState(
    clase.miValoracion?.profesor ? String(clase.miValoracion.profesor) : ''
  )
  const [comentario, setComentario] = useState(clase.miValoracion?.comentario ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [guardada, setGuardada] = useState(Boolean(clase.miValoracion))

  const enviar = async () => {
    setError('')
    const nota = Number(claseNota)
    if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
      setError('Elige una nota para la clase.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/ratings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: clase.id,
          classRating: nota,
          teacherRating: profesorNota ? Number(profesorNota) : null,
          comment: comentario.trim() || null,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la valoración.')
        return
      }
      const mia = j.miValoracion as MiValoracion
      onGuardada(clase.id, mia)
      setGuardada(true)
      setAbierta(false)
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      {clase.miValoracion ? (
        <p className="text-xs text-muted-foreground">
          Tu valoración: clase {clase.miValoracion.clase}/5
          {clase.miValoracion.profesor ? ` · profesor ${clase.miValoracion.profesor}/5` : ''}
          {clase.miValoracion.comentario ? ` · «${clase.miValoracion.comentario}»` : ''}
        </p>
      ) : guardada ? (
        <p className="text-xs text-emerald-400">Valoración guardada. Gracias.</p>
      ) : null}
      {!abierta ? (
        <button
          type="button"
          onClick={() => setAbierta(true)}
          className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
        >
          {clase.miValoracion ? 'Cambiar valoración' : 'Valorar clase'}
        </button>
      ) : (
        <div className="mt-2 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Nota de la clase (1-5)</span>
              <select
                value={claseNota}
                onChange={(e) => setClaseNota(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="">Elige nota</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </label>
            {clase.profesor && (
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Nota del profesor (opcional)</span>
                <select
                  value={profesorNota}
                  onChange={(e) => setProfesorNota(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="">Sin puntuar</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Comentario (opcional)</span>
            <textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              maxLength={1000}
              rows={2}
              className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </label>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={enviar}
              disabled={guardando}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
            >
              {guardando ? 'Guardando…' : 'Guardar valoración'}
            </button>
            <button
              type="button"
              onClick={() => setAbierta(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm text-foreground sm:min-h-9"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const ICONOS: Record<string, LucideIcon> = {
  plataforma: MonitorPlay,
  grabacion: Video,
  documento: FileText,
  plantilla: LayoutTemplate,
  biblioteca: Library,
  enlace: Link2,
}

function formatearFecha(fecha: string | null): string | null {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null
  const d = new Date(`${fecha}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

function SkeletonHub() {
  return (
    <div className="animate-pulse motion-reduce:animate-none space-y-6" aria-label="Cargando tus recursos">
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-7">
        <div className="h-4 w-24 rounded bg-muted" />
        <div className="mt-3 h-8 w-56 max-w-full rounded bg-muted" />
        <div className="mt-3 h-4 w-72 max-w-full rounded bg-muted" />
        <div className="mt-5 h-11 w-52 rounded-lg bg-muted" />
      </div>
      <div className="space-y-3">
        <div className="h-4 w-32 rounded bg-muted" />
        <div className="h-20 rounded-xl border border-border bg-card" />
        <div className="h-20 rounded-xl border border-border bg-card" />
      </div>
    </div>
  )
}

export function HubAlumnoPublico({ token }: { token: string }) {
  const [datos, setDatos] = useState<DatosHub | null>(null)
  const [cargando, setCargando] = useState(true)
  const [noActivo, setNoActivo] = useState(false)
  const [error, setError] = useState(false)
  const [reintento, setReintento] = useState(0)

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setCargando(true)
      setError(false)
      setNoActivo(false)
      try {
        const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}`, { signal, cache: 'no-store' })
        if (res.status === 404) {
          setNoActivo(true)
          setDatos(null)
          return
        }
        if (!res.ok) throw new Error('error')
        const json = (await res.json()) as DatosHub
        setDatos(json)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setError(true)
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [token]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar, reintento])

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        {cargando ? (
          <SkeletonHub />
        ) : noActivo ? (
          <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
              <LockKeyhole className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">Este enlace no está activo</h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              Puede que el acceso haya cambiado o que el enlace se haya renovado. Pide a tu equipo un enlace nuevo si
              crees que es un error.
            </p>
          </section>
        ) : error || !datos ? (
          <section role="alert" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 sm:p-8">
            <h1 className="text-lg font-semibold">No se pudo cargar el hub</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Comprueba tu conexión y vuelve a intentarlo. No se ha mostrado nada a medias.
            </p>
            <button
              type="button"
              onClick={() => setReintento((n) => n + 1)}
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              Reintentar
            </button>
          </section>
        ) : (
          <div className="space-y-8">
            <header className="rounded-2xl border border-border bg-card p-5 sm:p-7">
              <p className="text-xs font-medium uppercase tracking-wide text-brand-400">Hub privado</p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {datos.alumno.nombre}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {datos.formacion.programa}
                {datos.formacion.edicion ? ` · ${datos.formacion.edicion}` : ''}
                {datos.formacion.cohorte ? ` · ${datos.formacion.cohorte}` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Plataforma: {datos.formacion.plataforma}</span>
                {formatearFecha(datos.formacion.fechaInicio) && (
                  <span>Inicio: {formatearFecha(datos.formacion.fechaInicio)}</span>
                )}
              </div>
              {datos.formacion.enlaceAcceso && (
                <a
                  href={datos.formacion.enlaceAcceso}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:w-auto"
                >
                  Entrar a la plataforma <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </header>

            {datos.etapas.length === 0 ? (
              <section className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center sm:p-10">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                  <BookOpen className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-base font-semibold">Aún no hay recursos publicados</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                  Tu equipo está preparando los materiales de tu formación. Aparecerán aquí en cuanto los publique.
                </p>
              </section>
            ) : (
              datos.etapas.map((etapa) => (
                <section key={etapa.id ?? 'general'} aria-labelledby={`etapa-${etapa.id ?? 'general'}`}>
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <div>
                      <h2 id={`etapa-${etapa.id ?? 'general'}`} className="text-base font-semibold text-foreground">
                        {etapa.nombre}
                      </h2>
                      {etapa.categoria && <p className="mt-0.5 text-xs text-muted-foreground">{etapa.categoria}</p>}
                    </div>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {etapa.recursos.length} {etapa.recursos.length === 1 ? 'recurso' : 'recursos'}
                    </span>
                  </div>
                  <ul className="space-y-3">
                    {etapa.recursos.map((recurso) => {
                      const Icono = ICONOS[recurso.tipo] ?? Link2
                      return (
                        <li key={recurso.id}>
                          <a
                            href={recurso.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex min-h-11 items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-brand-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:items-center"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-brand-400">
                              <Icono className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium text-foreground">{recurso.titulo}</span>
                                <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                                  {recurso.tipoEtiqueta}
                                </span>
                              </span>
                              {recurso.descripcion && (
                                <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                                  {recurso.descripcion}
                                </span>
                              )}
                            </span>
                            <ArrowUpRight
                              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand-400 sm:mt-0"
                              aria-hidden="true"
                            />
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))
            )}

            {datos.clases.length > 0 && (
              <section aria-labelledby="clases-hub">
                <div className="mb-3">
                  <h2 id="clases-hub" className="text-base font-semibold text-foreground">
                    Tus clases
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Valora cada clase y a su profesor. Tu nota ayuda a mejorar la formación.
                  </p>
                </div>
                <ul className="space-y-3">
                  {datos.clases.map((clase) => (
                    <li key={clase.id} className="rounded-xl border border-border bg-card p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">{clase.titulo}</span>
                            <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                              {clase.tipoEtiqueta}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {[clase.modulo, clase.profesor, formatearFecha(clase.fecha)].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        {clase.url && (
                          <a
                            href={clase.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
                          >
                            Abrir clase <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <ValorarClase
                        token={token}
                        clase={clase}
                        onGuardada={(id, valoracion) =>
                          setDatos((d) =>
                            d
                              ? {
                                  ...d,
                                  clases: d.clases.map((c) => (c.id === id ? { ...c, miValoracion: valoracion } : c)),
                                }
                              : d
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {datos.gamificacion && (
              <section aria-labelledby="puntos-hub" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
                <h2 id="puntos-hub" className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Award className="h-5 w-5 text-brand-400" aria-hidden="true" /> Tus puntos
                </h2>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Puntos</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.puntos}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Racha actual</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.racha_actual} {datos.gamificacion.racha_actual === 1 ? 'día' : 'días'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Mejor racha</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.racha_maxima} {datos.gamificacion.racha_maxima === 1 ? 'día' : 'días'}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {datos.gamificacion.insignias.map((i) => (
                    <span
                      key={i.id}
                      title={i.descripcion}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        i.ganada
                          ? 'border-brand-500/40 bg-brand-500/10 text-brand-300'
                          : 'border-border bg-muted text-muted-foreground'
                      }`}
                    >
                      {i.nombre}
                      {i.ganada ? '' : ' · pendiente'}
                    </span>
                  ))}
                </div>
                {datos.gamificacion.misiones.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-sm font-semibold text-foreground">Misiones</h3>
                    <ul className="mt-2 space-y-2">
                      {datos.gamificacion.misiones.map((m) => (
                        <li
                          key={m.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-background p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground">{m.title}</p>
                            {m.description && <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>}
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            +{m.points} pts · {m.completada ? 'Completada' : 'Pendiente'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <RankingGamificacion
                  token={token}
                  g={datos.gamificacion}
                  onChanged={() => setReintento((n) => n + 1)}
                />
              </section>
            )}

            <footer className="flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Enlace privado. No lo compartas con otras personas.
            </footer>
          </div>
        )}
      </div>
    </main>
  )
}
