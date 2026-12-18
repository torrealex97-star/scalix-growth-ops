'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTenant, useSesion } from '@/lib/tenant-context'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/utils'
import { canalLegible } from '@/lib/conversaciones/canales'
import type { ResumenAnalisis } from '@/lib/conversaciones/analisis'

type Fila = {
  conversation_id: string
  dia: string
  es_perfil: boolean | null
  motivo_perfil: string | null
  agendo: boolean | null
  motivo_agenda: string | null
  fase: string | null
  resumen: string | null
  recomendacion: string | null
  canal: string | null
  setter: string | null
  contacto: string | null
}

type Datos = { dias: number; parcial: boolean; resumen: ResumenAnalisis; filas: Fila[] }
type RespuestaAnalizar = {
  error?: string
  sinMigracion?: boolean
  sinIa?: boolean
  analizadas?: number
  errores?: number
  pendientes?: number
}

const siNo = (n: boolean | null) => (n === null ? 'Sin dato' : n ? 'Sí' : 'No')
const MAX_FILAS_VISIBLES = 60

export default function AnalisisTab() {
  const tenant = useTenant()
  const sesion = useSesion()
  const puedeLanzar = !!sesion && (sesion.isSuperAdmin || (ROLES_IA as readonly string[]).includes(sesion.rol ?? ''))
  const [dias, setDias] = useState(7)
  const [recarga, setRecarga] = useState(0)
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [analizando, setAnalizando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(
    async (signal: AbortSignal) => {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/analisis?dias=${dias}`, { signal })
      const body = await res.json().catch(() => ({}))
      if (signal.aborted) return
      if (!res.ok) {
        setError(body.error ?? 'No se pudieron cargar los análisis')
        setDatos(null)
        return
      }
      setError(null)
      setDatos(body as Datos)
    },
    [tenant, dias]
  )

  useEffect(() => {
    const ctl = new AbortController()
    setDatos(null)
    setError(null)
    cargar(ctl.signal).catch((e) => {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudieron cargar los análisis')
    })
    return () => ctl.abort()
  }, [cargar, recarga])

  async function analizarAhora() {
    setAnalizando(true)
    setAviso(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/cron/conversaciones-analisis`, { method: 'POST' })
      const body = (await res.json().catch(() => ({}))) as RespuestaAnalizar
      if (!res.ok) throw new Error(body.error ?? 'No se pudo lanzar el análisis')
      if (body.sinMigracion) setAviso('El análisis diario aún no está activo en la base de datos.')
      else if (body.sinIa) setAviso('Esta subcuenta no tiene IA conectada: conéctala en Integraciones para analizar.')
      else
        setAviso(
          `Análisis: ${formatNumber(body.analizadas ?? 0)} conversaciones analizadas${body.errores ? `, ${formatNumber(body.errores)} con error` : ''}${body.pendientes ? `. Quedan ${formatNumber(body.pendientes)} para la siguiente pasada.` : '.'}`
        )
      setRecarga((n) => n + 1)
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo lanzar el análisis')
    } finally {
      setAnalizando(false)
    }
  }

  const r = datos?.resumen

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Análisis diario de conversaciones</h2>
          <p className="text-sm text-muted-foreground">
            Lee las conversaciones reales de Instagram, TikTok y GHL (esté el bot encendido o no) y dice quién es el
            perfil, quién agenda y por qué, y qué setter humano la atendió.
          </p>
        </div>
        {puedeLanzar ? (
          <Button type="button" size="sm" onClick={() => void analizarAhora()} disabled={analizando}>
            {analizando ? 'Analizando…' : 'Analizar ahora'}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5" role="tablist" aria-label="Periodo del análisis">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={dias === d}
              onClick={() => setDias(d)}
              className={`rounded-full border px-3 py-1 text-xs ${dias === d ? 'border-brand-500 bg-brand-500/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}
            >
              {d} días
            </button>
          ))}
        </div>
        {aviso ? (
          <span role="status" className="text-xs text-muted-foreground">
            {aviso}
          </span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400">
          {error}
        </p>
      ) : !datos || !r ? (
        <Skeleton className="h-48" />
      ) : r.total === 0 ? (
        <div className="dashboard-card p-6 text-sm text-muted-foreground">
          Todavía no hay conversaciones analizadas en este periodo. El análisis se lanza a diario
          {puedeLanzar ? '; también puedes pulsar «Analizar ahora» para revisar las de las últimas 24 horas.' : '.'}
        </div>
      ) : (
        <>
          {datos.parcial ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-400">
              Hay más análisis de los que se leen de una vez: las cifras son parciales. Reduce el periodo.
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Conversaciones analizadas', formatNumber(r.total), 'una vez por conversación'],
              [
                'Es el perfil',
                formatNumber(r.perfilSi),
                `${formatNumber(r.perfilNo)} no · ${formatNumber(r.perfilDuda)} en duda`,
              ],
              [
                'Agendan',
                formatNumber(r.agendan),
                `de perfil: ${formatNumber(r.agendanPerfil)} de ${formatNumber(r.perfilSi)}`,
              ],
              ['Perfil que no agenda', formatNumber(r.noAgendanPerfil), 'para revisar el motivo'],
            ].map(([titulo, valor, nota]) => (
              <div key={titulo} className="dashboard-card p-4">
                <p className="text-xs text-muted-foreground">{titulo}</p>
                <p className="mt-1 text-lg font-semibold text-foreground">{valor}</p>
                <p className="text-xs text-muted-foreground">{nota}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <section className="dashboard-card p-4" aria-label="Por qué agendan">
              <h3 className="text-sm font-semibold text-foreground">Por qué agendan</h3>
              {r.motivosAgenda.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">Sin motivos registrados todavía.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {r.motivosAgenda.map((m) => (
                    <li key={m.motivo} className="flex justify-between gap-3">
                      <span>{m.motivo}</span>
                      <span className="text-foreground">{formatNumber(m.n)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="dashboard-card p-4" aria-label="Por qué no agendan">
              <h3 className="text-sm font-semibold text-foreground">Por qué no agendan</h3>
              {r.motivosNoAgenda.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">Sin motivos registrados todavía.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {r.motivosNoAgenda.map((m) => (
                    <li key={m.motivo} className="flex justify-between gap-3">
                      <span>{m.motivo}</span>
                      <span className="text-foreground">{formatNumber(m.n)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="dashboard-card p-4" aria-label="Análisis por setter">
              <h3 className="text-sm font-semibold text-foreground">Por setter humano (asignado en GHL)</h3>
              <p className="text-xs text-muted-foreground">
                Todas las conversaciones, las atienda una IA o una persona. Las que no tienen usuario asignado en GHL
                salen como «Sin asignar».
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Setter</th>
                      <th className="py-1.5 pr-3 font-medium">Charlas</th>
                      <th className="py-1.5 pr-3 font-medium">Perfil</th>
                      <th className="py-1.5 font-medium">Agendan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.porSetter.map((s) => (
                      <tr key={s.nombre} className="border-t border-border">
                        <td className="py-1.5 pr-3 text-foreground">{s.nombre}</td>
                        <td className="py-1.5 pr-3 text-muted-foreground">{formatNumber(s.total)}</td>
                        <td className="py-1.5 pr-3 text-muted-foreground">{formatNumber(s.perfiles)}</td>
                        <td className="py-1.5 text-muted-foreground">{formatNumber(s.agendan)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="dashboard-card p-4" aria-label="Análisis por canal">
              <h3 className="text-sm font-semibold text-foreground">Por canal</h3>
              <p className="text-xs text-muted-foreground">Las mismas conversaciones separadas por plataforma.</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Canal</th>
                      <th className="py-1.5 pr-3 font-medium">Charlas</th>
                      <th className="py-1.5 pr-3 font-medium">Perfil</th>
                      <th className="py-1.5 font-medium">Agendan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.porCanal.map((c) => (
                      <tr key={c.nombre} className="border-t border-border">
                        <td className="py-1.5 pr-3 text-foreground">{canalLegible(c.nombre)}</td>
                        <td className="py-1.5 pr-3 text-muted-foreground">{formatNumber(c.total)}</td>
                        <td className="py-1.5 pr-3 text-muted-foreground">{formatNumber(c.perfiles)}</td>
                        <td className="py-1.5 text-muted-foreground">{formatNumber(c.agendan)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="dashboard-card p-4" aria-label="Conversaciones analizadas">
            <h3 className="text-sm font-semibold text-foreground">Últimas conversaciones analizadas</h3>
            {datos.filas.length > MAX_FILAS_VISIBLES ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Se muestran las {MAX_FILAS_VISIBLES} más recientes de {formatNumber(datos.filas.length)}.
              </p>
            ) : null}
            <ul className="mt-3 space-y-2">
              {datos.filas.slice(0, MAX_FILAS_VISIBLES).map((f) => (
                <li key={`${f.conversation_id}-${f.dia}`} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{f.contacto ?? 'Sin nombre'}</span>
                    <span className="text-xs text-muted-foreground">
                      {f.dia} · {canalLegible(f.canal)} · {f.setter ?? 'Sin asignar'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                      Perfil: {siNo(f.es_perfil)}
                    </span>
                    <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                      Agenda: {siNo(f.agendo)}
                    </span>
                    {f.fase ? (
                      <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                        {f.fase}
                      </span>
                    ) : null}
                  </div>
                  {f.motivo_perfil ? (
                    <p className="mt-1 text-xs text-muted-foreground">Perfil: {f.motivo_perfil}</p>
                  ) : null}
                  {f.motivo_agenda ? (
                    <p className="mt-1 text-xs text-muted-foreground">Agenda: {f.motivo_agenda}</p>
                  ) : null}
                  {f.resumen ? <p className="mt-1 text-foreground">{f.resumen}</p> : null}
                  {f.recomendacion ? (
                    <p className="mt-1 text-xs text-muted-foreground">Siguiente paso: {f.recomendacion}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  )
}
