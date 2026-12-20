'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber, formatPercent } from '@/lib/utils'
import type { InformeCalidad } from '@/lib/data-health/calidad-tracking'

type Respuesta = { dias: number; truncado: boolean; informe: InformeCalidad }

/** Un contador con su umbral: el estado se dice con texto, no solo con color. */
function Medida({ titulo, valor, detalle, aviso }: { titulo: string; valor: string; detalle: string; aviso: boolean }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-xl font-semibold text-foreground">{valor}</p>
      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
        {aviso ? (
          <AlertTriangle className="h-3 w-3 text-amber-400" aria-hidden />
        ) : (
          <CheckCircle2 className="h-3 w-3 text-emerald-400" aria-hidden />
        )}
        <span>
          {aviso ? 'Revisar · ' : 'En orden · '}
          {detalle}
        </span>
      </p>
    </div>
  )
}

/**
 * Salud del tracking: cuánto dato se pierde antes de llegar al embudo. Lee de la propia BD del tenant
 * (nada de pedirlo por fuera), así que el número es el mismo que ve cualquier otra pantalla.
 */
export function SaludTracking({ tenant, dias = 30 }: { tenant: string; dias?: number }) {
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const cancelar = new AbortController()
    fetch(`/api/${tenant}/evergreen/tracking/calidad?days=${dias}`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar')
        setDatos(j as Respuesta)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar')
      })
    return () => cancelar.abort()
  }, [tenant, dias])

  if (error) {
    return (
      <div className="dashboard-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Salud del tracking</h3>
        <p className="mt-2 text-xs text-muted-foreground">No se pudo calcular: {error}</p>
      </div>
    )
  }
  if (!datos) return <Skeleton className="h-40 w-full" />

  const i = datos.informe
  const conMuestra = i.sesionesPago > 0
  return (
    <div className="dashboard-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-foreground">Salud del tracking · últimos {datos.dias} días</h3>
        <p className="text-xs text-muted-foreground">
          {formatNumber(i.sesiones)} sesiones · {formatNumber(i.agendas)} agendas
          {datos.truncado ? ' · lectura recortada, puede faltar dato' : ''}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Medida
          titulo="Redes y pago sin utm"
          valor={i.sesionesRedOPago > 0 ? formatPercent(i.sinUtmRedOPagoPct, 1) : '—'}
          detalle={
            i.sesionesRedOPago > 0
              ? `de ${formatNumber(i.sesionesRedOPago)} sesiones de redes o de pago; directo y buscadores no cuentan (${formatPercent(i.sesionesSinUtmPct, 0)} sin utm en total)`
              : 'sin sesiones de redes o de pago en el periodo'
          }
          aviso={i.sesionesRedOPago >= 20 && i.sinUtmRedOPagoPct >= 20}
        />
        <Medida
          titulo="Pago sin ad_id"
          valor={conMuestra ? formatPercent(i.pagoSinAdIdPct, 1) : '—'}
          detalle={
            conMuestra
              ? `${formatNumber(i.sesionesPago)} sesiones de pago; sin él no hay gasto por anuncio`
              : 'sin sesiones de pago en el periodo'
          }
          aviso={conMuestra && i.pagoSinAdIdPct >= 50}
        />
        <Medida
          titulo="Agendas sin setter"
          valor={`${formatNumber(i.agendasSinSetter)} de ${formatNumber(i.agendas)}`}
          detalle="sin setter no se mide el trabajo de DM"
          aviso={i.agendas > 0 && i.agendasSinSetter / i.agendas >= 0.5}
        />
        <Medida
          titulo="Agendas sin utm"
          valor={`${formatNumber(i.agendasSinUtm)} de ${formatNumber(i.agendas)}`}
          detalle="origen de la agenda desconocido"
          aviso={i.agendas > 0 && i.agendasSinUtm / i.agendas >= 0.2}
        />
      </div>
      {i.alertas.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {i.alertas.map((a) => (
            <li key={`${a.codigo}-${a.mensaje}`} className="flex items-start gap-2 text-xs text-foreground">
              <AlertTriangle
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${a.nivel === 'critica' ? 'text-red-400' : 'text-amber-400'}`}
                aria-hidden
              />
              <span>
                <span className="font-medium">{a.nivel === 'critica' ? 'Crítico' : 'Aviso'}:</span> {a.mensaje}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
