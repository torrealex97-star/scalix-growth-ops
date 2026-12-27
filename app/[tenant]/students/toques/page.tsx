'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, GraduationCap, Mail, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import { cn } from '@/lib/utils'
import { TOQUES, type ClaveToque } from '@/lib/students/toques'
import type { ClienteToquePanel, EnvioToquePanel } from '@/lib/students/toques-servidor'

type RespuestaPanel = {
  ok: true
  global: boolean
  clientes: ClienteToquePanel[]
  generado_en: string
}

const ESTADO_ENVIO: Record<EnvioToquePanel['estado'], { texto: string; clase: string }> = {
  pending: { texto: 'Pendiente', clase: 'text-muted-foreground' },
  sending: { texto: 'Enviando', clase: 'text-amber-600 dark:text-amber-400' },
  sent: { texto: 'Enviado', clase: 'text-emerald-600 dark:text-emerald-400' },
  failed: { texto: 'Falló', clase: 'text-red-600 dark:text-red-400' },
}

const NOMBRE_TOQUE: Record<ClaveToque, string> = {
  day_1: 'Día 1',
  day_3: 'Día 3',
  day_7: 'Día 7',
}

function fechaCorta(fecha: string | null): string {
  if (!fecha) return 'Sin fecha'
  const d = new Date(`${fecha}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return fecha
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

function Interruptor({
  activo,
  etiqueta,
  disabled,
  onChange,
}: {
  activo: boolean
  etiqueta: string
  disabled?: boolean
  onChange: (nuevo: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      disabled={disabled}
      onClick={() => onChange(!activo)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50',
        activo ? 'bg-brand-600' : 'bg-muted-foreground/25'
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform',
          activo ? 'translate-x-5' : 'translate-x-0.5'
        )}
      />
    </button>
  )
}

export default function ToquesAutomaticosPage() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/students/auto-touches`

  const [datos, setDatos] = useState<RespuestaPanel | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [reintento, setReintento] = useState(0)
  const [guardandoGlobal, setGuardandoGlobal] = useState(false)
  const [guardandoCliente, setGuardandoCliente] = useState<string | null>(null)
  const [errorAccion, setErrorAccion] = useState<string | null>(null)

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setCargando(true)
      setErrorCarga(null)
      try {
        const res = await fetch(base, { signal, cache: 'no-store' })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar los toques automáticos')
        setDatos(json as RespuestaPanel)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setDatos(null)
        setErrorCarga((e as Error).message)
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [base]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar, reintento])

  const cambiarGlobal = async (enabled: boolean) => {
    if (!datos || guardandoGlobal) return
    setGuardandoGlobal(true)
    setErrorAccion(null)
    const anterior = datos.global
    setDatos({ ...datos, global: enabled })
    try {
      const res = await fetch(base, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'global', enabled }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar el ajuste general')
    } catch (e) {
      setDatos((d) => (d ? { ...d, global: anterior } : d))
      setErrorAccion((e as Error).message)
    } finally {
      setGuardandoGlobal(false)
    }
  }

  const cambiarCliente = async (cliente: ClienteToquePanel, enabled: boolean) => {
    if (!datos || guardandoCliente) return
    setGuardandoCliente(cliente.formacion_id)
    setErrorAccion(null)
    const anterior = cliente.toques_activos
    setDatos((d) =>
      d
        ? {
            ...d,
            clientes: d.clientes.map((c) =>
              c.formacion_id === cliente.formacion_id ? { ...c, toques_activos: enabled } : c
            ),
          }
        : d
    )
    try {
      const res = await fetch(base, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formation_id: cliente.formacion_id, enabled }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar el ajuste del cliente')
    } catch (e) {
      setDatos((d) =>
        d
          ? {
              ...d,
              clientes: d.clientes.map((c) =>
                c.formacion_id === cliente.formacion_id ? { ...c, toques_activos: anterior } : c
              ),
            }
          : d
      )
      setErrorAccion((e as Error).message)
    } finally {
      setGuardandoCliente(null)
    }
  }

  const clientes = datos?.clientes ?? []

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <div>
        <Link
          href="/students"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Clientes
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Toques automáticos</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Correos automáticos a cada cliente desde la fecha de inicio de su formación: bienvenida el día 1, mensaje
          humano el día 3 y recordatorio el día 7. Se envían una vez al día con el cron de recordatorios.
        </p>
      </div>

      {errorAccion && (
        <div
          role="alert"
          className="rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-600 dark:text-red-400"
        >
          {errorAccion}
        </div>
      )}

      {cargando && (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {!cargando && errorCarga && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm">
          <p className="font-medium text-red-600 dark:text-red-400">No se pudieron cargar los toques automáticos</p>
          <p className="mt-1 text-muted-foreground">{errorCarga}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => setReintento((n) => n + 1)}>
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Reintentar
          </Button>
        </div>
      )}

      {!cargando && datos && (
        <>
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold">Activar en general</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {datos.global
                    ? 'Activado: se envían los toques a los clientes que no estén desactivados individualmente.'
                    : 'Desactivado: no se envía ningún toque, aunque un cliente esté activado individualmente.'}
                </p>
              </div>
              <Interruptor
                activo={datos.global}
                etiqueta="Activar o desactivar los toques automáticos en general"
                disabled={guardandoGlobal}
                onChange={(v) => void cambiarGlobal(v)}
              />
            </div>

            <ul className="mt-4 grid gap-2 sm:grid-cols-3">
              {TOQUES.map((t) => (
                <li key={t.clave} className="rounded-md border border-border/70 bg-background/50 p-3">
                  <p className="text-sm font-medium">
                    Día {t.dia} · {t.nombre}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{t.descripcion}</p>
                </li>
              ))}
            </ul>

            <p className="mt-3 text-xs text-muted-foreground">
              Puedes personalizar los asuntos y textos en{' '}
              <Link
                href="/settings/correos"
                className="font-medium text-brand-600 underline-offset-2 hover:underline dark:text-brand-400"
              >
                Configuración › Correos
              </Link>
              . Si un cliente no tiene fecha de inicio, se usa la fecha en que se creó su ficha.
            </p>
          </section>

          <section className="rounded-lg border border-border bg-card">
            <div className="border-b border-border p-4 sm:px-5">
              <h2 className="text-base font-semibold">Por cliente</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Desactiva el interruptor de un cliente para excluirlo de los tres toques sin cambiar el ajuste general.
              </p>
            </div>

            {clientes.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <GraduationCap className="h-8 w-8 text-muted-foreground/60" />
                <p className="text-sm font-medium">Aún no hay clientes con formación</p>
                <p className="max-w-md text-sm text-muted-foreground">
                  Crea una formación para un cliente y podrás activar o desactivar sus toques aquí.
                </p>
                <Link
                  href="/students/formaciones"
                  className="mt-1 text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
                >
                  Ir a Formaciones y hubs
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {clientes.map((c) => {
                  const envioPorClave = new Map(c.envios.map((e) => [e.clave, e]))
                  return (
                    <li
                      key={c.formacion_id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{c.nombre}</p>
                          {!c.hub_visible && (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-2xs text-amber-700 dark:text-amber-400">
                              Hub no visible
                            </span>
                          )}
                          {!c.email && (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-2xs text-amber-700 dark:text-amber-400">
                              Sin email
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          {c.programa}
                          {c.cohorte ? ` · ${c.cohorte}` : ''}
                          {c.email ? ` · ${c.email}` : ''}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Inicio: {fechaCorta(c.inicio)}
                          {c.inicio_origen === 'created_at' ? ' (fecha de creación de la ficha)' : ''}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {c.calendario.map((t) => {
                            const envio = envioPorClave.get(t.clave)
                            const estado = envio ? ESTADO_ENVIO[envio.estado] : ESTADO_ENVIO.pending
                            return (
                              <span
                                key={t.clave}
                                title={envio?.error ?? undefined}
                                className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2 py-1 text-xs"
                              >
                                <span className="font-medium">
                                  {NOMBRE_TOQUE[t.clave]} · {fechaCorta(t.fecha)}
                                </span>
                                <span className={estado.clase}>{estado.texto}</span>
                              </span>
                            )
                          })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 sm:pt-1">
                        <span className="text-xs text-muted-foreground">
                          {c.toques_activos ? 'Activado' : 'Desactivado'}
                        </span>
                        <Interruptor
                          activo={c.toques_activos}
                          etiqueta={`Activar o desactivar los toques automáticos de ${c.nombre}`}
                          disabled={guardandoCliente !== null}
                          onChange={(v) => void cambiarCliente(c, v)}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Mail className="h-3.5 w-3.5" />
            Los envíos quedan registrados en el historial de correos de la subcuenta.
          </p>
        </>
      )}
    </div>
  )
}
