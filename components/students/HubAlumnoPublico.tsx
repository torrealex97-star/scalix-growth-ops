'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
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
