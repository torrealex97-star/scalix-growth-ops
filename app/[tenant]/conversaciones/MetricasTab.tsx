'use client'

import { useEffect, useState } from 'react'
import { useTenant } from '@/lib/tenant-context'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/utils'
import { minutosALegible, pct, SIN_DATOS } from '@/lib/conversaciones/formato-metricas'
import type { MetricasConversaciones, MetricasPorCanal } from '@/lib/conversaciones/metricas'

const min = minutosALegible
const CANAL_LEGIBLE: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  call: 'Llamada',
  chat: 'Chat',
}
const canalLegible = (canal: string) =>
  CANAL_LEGIBLE[canal] ?? (canal ? canal.charAt(0).toUpperCase() + canal.slice(1) : 'Chat')

export default function MetricasTab() {
  const tenant = useTenant()
  const [dias, setDias] = useState(30)
  const [datos, setDatos] = useState<{
    metricas: MetricasConversaciones
    porCanal: MetricasPorCanal[]
    parcial: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    setDatos(null)
    setError(null)
    ;(async () => {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/metricas?dias=${dias}`)
      const body = await res.json().catch(() => ({}))
      if (!vivo) return
      if (!res.ok) setError(body.error ?? 'No se pudieron cargar las métricas')
      else setDatos(body)
    })()
    return () => {
      vivo = false
    }
  }, [tenant, dias])

  const m = datos?.metricas
  const tarjetas: [string, string, string][] = m
    ? [
        ['Conversaciones con mensaje del lead', formatNumber(m.conversaciones), ''],
        ['Respondidas', pct(m.respondidas), 'con respuesta de una persona o de la IA'],
        ['Primera respuesta (equipo)', min(m.primeraRespuestaMin.humano), 'mediana'],
        ['Primera respuesta (IA)', min(m.primeraRespuestaMin.ia), 'mediana'],
        ['Atendidas por la IA', formatNumber(m.atendidasPorIA), `${formatNumber(m.enviosIA)} envíos autónomos`],
        ['Traspaso a una persona', pct(m.traspasoPct), 'de lo que tocó el agente'],
        [
          'Borradores',
          `${m.borradores.aprobados} aprobados · ${m.borradores.descartados} descartados`,
          `${m.borradores.pendientes} pendientes`,
        ],
        [
          'Citas creadas después del primer mensaje',
          m.agendasPosteriores === null ? SIN_DATOS : formatNumber(m.agendasPosteriores),
          'de los leads vinculados',
        ],
      ]
    : []

  return (
    <div className="max-w-4xl space-y-4 dashboard-card">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Métricas de conversaciones</h2>
        <p className="text-sm text-muted-foreground">
          Cómo se atienden los mensajes. Las métricas comerciales (show rate, cierre…) siguen en Analítica con su
          fórmula canónica.
        </p>
      </div>
      <div className="flex gap-1.5" role="tablist" aria-label="Periodo">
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
      {error ? (
        <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400">
          {error}
        </p>
      ) : !datos ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          {datos.parcial ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-400">
              Hay más conversaciones o mensajes de los que se leen de una vez: las cifras son parciales. Reduce el
              periodo.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tarjetas.map(([titulo, valor, nota]) => (
              <div key={titulo} className="dashboard-card p-4">
                <p className="text-xs text-muted-foreground">{titulo}</p>
                <p className="mt-1 text-lg font-semibold text-foreground">{valor}</p>
                {nota ? <p className="text-xs text-muted-foreground">{nota}</p> : null}
              </div>
            ))}
          </div>
          {datos.porCanal.length > 0 ? (
            <section className="dashboard-card p-4" aria-label="Métricas por plataforma">
              <h2 className="text-sm font-semibold text-foreground">Por plataforma</h2>
              <p className="text-xs text-muted-foreground">
                Las mismas cifras separadas por canal (Instagram, TikTok…).
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {datos.porCanal.map((c) => (
                  <div key={c.canal} className="rounded-lg border border-border p-3">
                    <p className="text-sm font-semibold text-foreground">{canalLegible(c.canal)}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Conversaciones</dt>
                        <dd className="text-foreground">{formatNumber(c.conversaciones)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Respondidas</dt>
                        <dd className="text-foreground">{pct(c.respondidas)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">1ª respuesta (equipo)</dt>
                        <dd className="text-foreground">{min(c.primeraRespuestaMin.humano)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">1ª respuesta (IA)</dt>
                        <dd className="text-foreground">{min(c.primeraRespuestaMin.ia)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Atendidas por la IA</dt>
                        <dd className="text-foreground">{formatNumber(c.atendidasPorIA)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Traspaso a persona</dt>
                        <dd className="text-foreground">{pct(c.traspasoPct)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Borradores</dt>
                        <dd className="text-foreground">
                          {c.borradores.aprobados} aprob. · {c.borradores.pendientes} pend.
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Citas posteriores</dt>
                        <dd className="text-foreground">
                          {c.agendasPosteriores === null ? SIN_DATOS : formatNumber(c.agendasPosteriores)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          {m && m.motivosTraspaso.length > 0 ? (
            <section className="dashboard-card p-4" aria-label="Motivos de traspaso">
              <h2 className="text-sm font-semibold text-foreground">Por qué pasa a una persona</h2>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {m.motivosTraspaso.map((x) => (
                  <li key={x.motivo} className="flex justify-between">
                    <span>{x.motivo.replace(/_/g, ' ')}</span>
                    <span className="text-foreground">{x.n}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
