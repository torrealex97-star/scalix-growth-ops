'use client'

import { useEffect, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber, formatPercent } from '@/lib/utils'
import { proporcion, type FilaSetterEmbudo, type PasosEmbudo } from '@/lib/conversaciones/embudo'

type Respuesta = {
  periodoDias: number
  parcial: boolean
  sinEnlaceAgenda: boolean
  embudo: PasosEmbudo
  porSetter: FilaSetterEmbudo[]
}

const PASOS: { clave: keyof PasosEmbudo; label: string; nota: string }[] = [
  { clave: 'iniciadas', label: 'Conversaciones iniciadas', nota: 'Personas cuya conversación nació en el periodo' },
  { clave: 'leadEscribio', label: 'El lead escribe', nota: 'Al menos un mensaje entrante' },
  { clave: 'atendidas', label: 'Atendidas', nota: 'El equipo o la IA responde tras su mensaje' },
  { clave: 'cualificadas', label: 'Cualificadas', nota: 'Etiqueta «cualificada»' },
  { clave: 'conEnlace', label: 'Solicitud de agendar enviada', nota: 'Mensaje con enlace de agenda' },
  { clave: 'agendadas', label: 'Agendadas en calendario', nota: 'Cita real creada después del primer mensaje' },
  { clave: 'ventas', label: 'Ventas', nota: 'Venta que cuenta después del primer mensaje' },
]

export default function EmbudoTab() {
  const tenant = useTenant()
  const [dias, setDias] = useState(30)
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    const ctrl = new AbortController()
    setCargando(true)
    setError(null)
    fetch(`/api/${tenant}/evergreen/conversaciones/embudo?dias=${dias}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body.error ?? 'No se pudo cargar el embudo')
        setDatos(body as Respuesta)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar el embudo')
        setDatos(null)
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setCargando(false)
      })
    return () => ctrl.abort()
  }, [tenant, dias])

  const embudo = datos?.embudo
  const tope = embudo?.iniciadas ?? 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Embudo de conversaciones → agenda</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            De la conversación a la cita real en el calendario: cuántas personas reciben la solicitud de agendar,
            cuántas agendan y qué setter tiene cada cita.
          </p>
        </div>
        <div className="flex gap-1.5" role="tablist" aria-label="Periodo del embudo">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={dias === d}
              onClick={() => setDias(d)}
              className={`rounded-full border px-3 py-1 text-xs ${
                dias === d
                  ? 'border-brand-500 bg-brand-500/10 text-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {d} días
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400">
          {error}
        </p>
      ) : cargando && !datos ? (
        <Skeleton className="h-64" />
      ) : datos && embudo ? (
        <>
          {datos.parcial && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-400">
              Hay más conversaciones o citas de las que se leen de una vez: las cifras son parciales. Reduce el periodo.
            </p>
          )}
          {datos.sinEnlaceAgenda && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-400">
              No hay enlace de agenda configurado en el guion: «solicitud de agendar enviada» queda como sin dato.
            </p>
          )}

          <section className="dashboard-card space-y-3 p-5" aria-label="Embudo de setting">
            {PASOS.map((paso, i) => {
              const valor = embudo[paso.clave]
              const anterior = i > 0 ? embudo[PASOS[i - 1].clave] : null
              const conversion = proporcion(valor, anterior)
              const ancho =
                valor === null || valor <= 0 || tope <= 0 ? 0 : Math.max(2, Math.min(100, (valor / tope) * 100))
              return (
                <div key={paso.clave}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium text-foreground">{paso.label}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {valor === null ? 'sin dato' : formatNumber(valor)}
                      {conversion !== null && <span className="ml-2 text-xs">· {formatPercent(conversion, 0)}</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${ancho}%` }} />
                  </div>
                  <p className="mt-0.5 text-2xs text-muted-foreground">{paso.nota}</p>
                </div>
              )
            })}
          </section>

          <section className="dashboard-card overflow-x-auto p-5" aria-label="Embudo por setter">
            <h3 className="text-sm font-semibold text-foreground">Por setter</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Las solicitudes se cuentan por persona que recibió el enlace; las agendas salen de la cita real y su
              setter asignado en el calendario.
            </p>
            {datos.porSetter.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Sin conversaciones en el periodo.</p>
            ) : (
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Setter</th>
                    <th className="py-2 pr-3 text-right font-medium">Conversaciones</th>
                    <th className="hidden py-2 pr-3 text-right font-medium md-table-cell">Solicitudes de agendar</th>
                    <th className="py-2 pr-3 text-right font-medium">Agendadas</th>
                    <th className="hidden py-2 pr-3 text-right font-medium md-table-cell">Agenda / conversación</th>
                    <th className="hidden py-2 text-right font-medium sm-table-cell">Ventas</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.porSetter.map((s) => {
                    const agendaPct = proporcion(s.agendadas, s.iniciadas)
                    return (
                      <tr key={s.setterId ?? 'sin-setter'} className="border-b border-border/50 last:border-0">
                        <td className="py-2.5 pr-3 font-medium text-foreground">{s.nombre}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                          {formatNumber(s.iniciadas)}
                        </td>
                        <td className="hidden py-2.5 pr-3 text-right tabular-nums text-foreground md-table-cell">
                          {s.conEnlace === null ? '—' : formatNumber(s.conEnlace)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                          {formatNumber(s.agendadas)}
                        </td>
                        <td className="hidden py-2.5 pr-3 text-right tabular-nums text-muted-foreground md-table-cell">
                          {agendaPct === null ? '—' : formatPercent(agendaPct, 0)}
                        </td>
                        <td className="hidden py-2.5 text-right tabular-nums text-foreground sm-table-cell">
                          {formatNumber(s.ventas)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}
