'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/utils'
import {
  PARAMETROS_URL_RECOMENDADOS,
  textoProblemaUrlTags,
  type AuditoriaDiccionario,
  type ClaseCampana,
} from '@/lib/meta/diccionario'

type CampanaFila = {
  id: string
  nombre: string
  objetivo: string | null
  estado: string | null
  clase: ClaseCampana | null
  claseOrigen: 'inferida' | 'manual' | null
}
type Respuesta = {
  dias: number
  truncado: boolean
  entidades: number
  auditoria: AuditoriaDiccionario
  idsEnSesiones: { distintos: number; sinNombre: { id: string; sesiones: number }[] } | null
  campanas: CampanaFila[]
}

const MAX_ANUNCIOS_VISIBLES = 15

/**
 * Diccionario de Meta: qué anuncios aún no traen el ad_id en la URL (con qué falta exactamente), qué IDs vistos
 * en las sesiones no tienen nombre y cómo está clasificada cada campaña (consciencia o conversión). Lee de la
 * propia BD del tenant; los nombres vienen del diccionario, nunca de Meta en el momento de mirar.
 */
export function DiccionarioMeta({ tenant, dias = 30 }: { tenant: string; dias?: number }) {
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState<string | null>(null)
  const [avisoGuardado, setAvisoGuardado] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const cancelar = new AbortController()
    fetch(`/api/${tenant}/evergreen/meta/diccionario?days=${dias}`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar')
        setDatos(j as Respuesta)
        setError(null)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar')
      })
    return () => cancelar.abort()
  }, [tenant, dias, version])

  const cambiarClase = useCallback(
    async (campana: CampanaFila, valor: string) => {
      setGuardando(campana.id)
      setAvisoGuardado(null)
      try {
        const r = await fetch(`/api/${tenant}/evergreen/meta/diccionario`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nivel: 'campana',
            external_id: campana.id,
            clase: valor === 'auto' ? null : valor,
          }),
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo guardar')
        setVersion((v) => v + 1)
      } catch (e) {
        setAvisoGuardado(e instanceof Error ? e.message : 'No se pudo guardar')
      } finally {
        setGuardando(null)
      }
    },
    [tenant]
  )

  if (error) {
    return (
      <div className="dashboard-card p-5">
        <h3 className="text-sm font-semibold text-foreground">Diccionario de Meta</h3>
        <p className="mt-2 text-xs text-muted-foreground">No se pudo calcular: {error}</p>
      </div>
    )
  }
  if (!datos) return <Skeleton className="h-40 w-full" />

  const a = datos.auditoria
  const sinNombre = datos.idsEnSesiones?.sinNombre ?? []
  const vacio = datos.entidades === 0
  return (
    <div className="dashboard-card space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Diccionario de Meta · cada ID con su nombre</h3>
        <p className="text-xs text-muted-foreground">
          {formatNumber(datos.entidades)} entidades guardadas
          {datos.truncado ? ' · lectura recortada, puede faltar dato' : ''}
        </p>
      </div>

      {vacio ? (
        <p className="text-xs text-muted-foreground">
          Aún no hay entidades: se llenan con la próxima sincronización de anuncios de Meta. Hasta entonces no hay dato,
          no es que todo esté bien.
        </p>
      ) : (
        <>
          <p className="flex items-center gap-1.5 text-xs text-foreground">
            {a.sinTrackingOk === 0 ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden />
            )}
            <span>
              {a.sinTrackingOk === 0 ? 'En orden · ' : 'Revisar · '}
              {formatNumber(a.conTrackingOk)} de {formatNumber(a.anuncios)} anuncios llevan ad_id, adset_id y
              campaign_id en la URL
              {a.sinLeer > 0
                ? ` · ${formatNumber(a.sinLeer)} sin poder leer el creativo (no cuentan ni bien ni mal)`
                : ''}
            </span>
          </p>

          {a.sinTracking.length > 0 ? (
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                Anuncios a corregir ({formatNumber(a.sinTracking.length)})
              </p>
              <ul className="mt-2 space-y-1.5">
                {a.sinTracking.slice(0, MAX_ANUNCIOS_VISIBLES).map((x) => (
                  <li key={x.id} className="text-xs text-foreground">
                    <span className="font-medium">{x.nombre}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {x.conjunto} · {x.campana}
                      {x.gasto !== null ? ` · ${formatNumber(Math.round(x.gasto))} € en 90 días` : ''} ·{' '}
                      {x.problemas.map(textoProblemaUrlTags).join('; ')}
                    </span>
                  </li>
                ))}
              </ul>
              {a.sinTracking.length > MAX_ANUNCIOS_VISIBLES ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  y {formatNumber(a.sinTracking.length - MAX_ANUNCIOS_VISIBLES)} más
                </p>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">
                Ads Manager → Editar anuncio → Seguimiento → Parámetros de URL. Pega:
              </p>
              <code className="mt-1 block break-all rounded-md border border-border p-2 text-xs text-foreground">
                {PARAMETROS_URL_RECOMENDADOS}
              </code>
            </div>
          ) : null}

          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              IDs de anuncio en las sesiones sin nombre en el diccionario
            </p>
            {datos.idsEnSesiones == null ? (
              <p className="mt-1 text-xs text-muted-foreground">
                No se pudieron leer las sesiones: sin dato, no es cero.
              </p>
            ) : sinNombre.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {formatNumber(datos.idsEnSesiones.distintos)} IDs distintos y todos tienen nombre.
              </p>
            ) : (
              <ul className="mt-1 space-y-1">
                {sinNombre.map((x) => (
                  <li key={x.id} className="text-xs text-foreground">
                    {x.id} <span className="text-muted-foreground">· {formatNumber(x.sesiones)} sesiones</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              Campañas · consciencia no entra en CPL, coste por agenda ni CAC
            </p>
            <ul className="mt-2 space-y-2">
              {datos.campanas.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-foreground">
                    {c.nombre}
                    <span className="text-muted-foreground">
                      {' '}
                      · {c.estado ?? 'estado sin dato'}
                      {c.claseOrigen === 'inferida' ? ' · clase inferida, confírmala' : ''}
                    </span>
                  </span>
                  <select
                    aria-label={`Clase de ${c.nombre}`}
                    className="rounded-md border border-border bg-transparent px-2 py-1 text-xs text-foreground"
                    value={c.claseOrigen === 'manual' ? (c.clase ?? 'auto') : 'auto'}
                    disabled={guardando === c.id}
                    onChange={(ev) => void cambiarClase(c, ev.target.value)}
                  >
                    <option value="auto">
                      Automática (
                      {c.clase === 'consciencia'
                        ? 'consciencia'
                        : c.clase === 'conversion'
                          ? 'conversión'
                          : 'sin clase'}
                      )
                    </option>
                    <option value="conversion">Conversión</option>
                    <option value="consciencia">Consciencia</option>
                  </select>
                </li>
              ))}
            </ul>
            {avisoGuardado ? <p className="mt-2 text-xs text-red-400">{avisoGuardado}</p> : null}
          </div>
        </>
      )}
    </div>
  )
}
