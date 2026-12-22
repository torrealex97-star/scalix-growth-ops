'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { formatNumber } from '@/lib/utils'

type Plat = 'meta' | 'google_ads'
type Lista = { plataforma: Plat; audienciaId: string | null; enLista: number | null }
type Segmento = { id: string; etiqueta: string; descripcion: string; uso: string; listas: Lista[] }
type Estado = {
  activo: boolean
  consentimiento: 'exigir' | 'asumir'
  errores: string[]
  faltan: Record<Plat, string[]>
  ultimaSincronizacion: string | null
  segmentos: Segmento[]
}

const NOMBRE: Record<Plat, string> = { meta: 'Meta', google_ads: 'Google Ads' }
// Mismas reglas que lib/audiencias/config.ts: un id mal pegado no debe llegar a guardarse.
const VALIDO: Record<Plat, RegExp> = { meta: /^\d{8,20}$/, google_ads: /^\d{5,20}$/ }
const PISTA: Record<Plat, string> = {
  meta: 'ID de la audiencia (8-20 cifras)',
  google_ads: 'ID de la lista de usuarios',
}

/**
 * Audiencias personalizadas: qué segmentos mantiene la app, en qué audiencia de Meta o Google Ads, cuánta gente hay
 * en cada lista y la última sincronización. Los IDs se editan aquí y se guardan en AUDIENCIAS_DESTINOS; nada se crea
 * ni se toca en la plataforma si el ID no se ha puesto a mano.
 */
export function AudienciasPanel({
  tenant,
  onEstado,
}: {
  tenant: string
  onEstado?: (e: { activo: boolean; listas: number } | null) => void
}) {
  const [datos, setDatos] = useState<Estado | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [ids, setIds] = useState<Record<string, string>>({})
  const [activo, setActivo] = useState(false)
  const [sucio, setSucio] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [sincronizando, setSincronizando] = useState(false)
  const [resumen, setResumen] = useState<string | null>(null)

  useEffect(() => {
    const cancelar = new AbortController()
    fetch(`/api/${tenant}/evergreen/settings/integraciones/audiencias`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar')
        const e = j as Estado
        setDatos(e)
        onEstado?.({
          activo: e.activo,
          listas: e.segmentos.reduce((n, s) => n + s.listas.filter((l) => l.audienciaId).length, 0),
        })
        setActivo(e.activo)
        setIds(
          Object.fromEntries(
            e.segmentos.flatMap((s) => s.listas.map((l) => [`${s.id}:${l.plataforma}`, l.audienciaId ?? '']))
          )
        )
        setSucio(false)
        setError(null)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar')
        onEstado?.(null)
      })
    return () => cancelar.abort()
    // onEstado es un setter estable del padre: no debe relanzar la petición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant, version])

  const guardar = useCallback(async () => {
    if (!datos) return
    const destinos: Record<string, Partial<Record<Plat, string>>> = {}
    for (const s of datos.segmentos) {
      for (const p of ['meta', 'google_ads'] as const) {
        const v = (ids[`${s.id}:${p}`] ?? '').trim()
        if (!v) continue
        if (!VALIDO[p].test(v)) {
          toast.error(`${s.etiqueta} · ${NOMBRE[p]}: el ID no es válido`, { description: PISTA[p] })
          return
        }
        destinos[s.id] = { ...destinos[s.id], [p]: v }
      }
    }
    setGuardando(true)
    try {
      const hay = Object.keys(destinos).length > 0
      const r = await fetch(`/api/${tenant}/evergreen/settings/integraciones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates: {
            AUDIENCIAS_ACTIVAS: activo ? '1' : '0',
            ...(hay ? { AUDIENCIAS_DESTINOS: JSON.stringify(destinos) } : {}),
          },
          clear: hay ? [] : ['AUDIENCIAS_DESTINOS'],
        }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo guardar')
      toast.success('Audiencias guardadas')
      setVersion((v) => v + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }, [datos, ids, activo, tenant])

  const sincronizar = useCallback(async () => {
    setSincronizando(true)
    setResumen(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/cron/audiencias`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo sincronizar')
      const listas = (j.listas ?? []) as { subidas: number; retiradas: number; errores: string[] }[]
      const subidas = listas.reduce((n, l) => n + l.subidas, 0)
      const retiradas = listas.reduce((n, l) => n + l.retiradas, 0)
      const errores = listas.flatMap((l) => l.errores)
      const avisos = (j.avisos ?? []) as string[]
      setResumen(
        j.activo
          ? `Subidas ${formatNumber(subidas)} · retiradas ${formatNumber(retiradas)}${
              errores.length ? ` · errores: ${errores.join(' | ')}` : ''
            }${avisos.length ? ` · avisos: ${avisos.join(' | ')}` : ''}`
          : 'El interruptor general está apagado: no se sube ni se retira nada.'
      )
      setVersion((v) => v + 1)
    } catch (e) {
      setResumen(e instanceof Error ? e.message : 'No se pudo sincronizar')
    } finally {
      setSincronizando(false)
    }
  }, [tenant])

  if (error) return <p className="text-xs text-muted-foreground">No se pudo cargar las audiencias: {error}</p>
  if (!datos) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Cargando las audiencias…
      </p>
    )
  }

  return (
    <div className="space-y-4 text-sm">
      <label htmlFor="aud-activo" className="flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2">
        <Checkbox
          id="aud-activo"
          checked={activo}
          onCheckedChange={(c) => {
            setActivo(Boolean(c))
            setSucio(true)
          }}
        />
        <span>
          <span className="font-medium">La app mantiene estas audiencias (interruptor general)</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Apagado no se sube ni se retira a nadie. Consentimiento para subir contactos:{' '}
            <strong>{datos.consentimiento}</strong>
            {datos.consentimiento === 'exigir'
              ? ' (hoy la web no registra el consentimiento, así que no se subiría a nadie; las bajas sí se hacen).'
              : '.'}
          </span>
        </span>
      </label>

      <p className="flex items-center gap-1.5 text-xs">
        {datos.activo ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden />
        )}
        <span>
          Estado guardado: <strong>{datos.activo ? 'ENCENDIDO' : 'apagado'}</strong> · última sincronización:{' '}
          <strong>
            {datos.ultimaSincronizacion
              ? new Date(datos.ultimaSincronizacion).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
              : 'nunca'}
          </strong>
        </span>
      </p>

      {(['meta', 'google_ads'] as const).map((p) =>
        datos.faltan[p].length > 0 ? (
          <p key={p} className="text-xs text-amber-400">
            {NOMBRE[p]}: faltan credenciales ({datos.faltan[p].join(', ')}). Se guardan en su ficha de Integraciones.
          </p>
        ) : null
      )}
      {datos.errores.map((x) => (
        <p key={x} className="text-xs text-amber-400">
          {x}
        </p>
      ))}

      <ul className="space-y-3">
        {datos.segmentos.map((s) => (
          <li key={s.id} className="rounded-md border p-3">
            <p className="font-medium">{s.etiqueta}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{s.descripcion}</p>
            <p className="text-xs text-muted-foreground">Para qué: {s.uso}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {s.listas.map((l) => {
                const clave = `${s.id}:${l.plataforma}`
                return (
                  <div key={clave} className="space-y-1">
                    <label htmlFor={clave} className="text-xs font-medium">
                      {NOMBRE[l.plataforma]}
                    </label>
                    <Input
                      id={clave}
                      value={ids[clave] ?? ''}
                      placeholder={PISTA[l.plataforma]}
                      inputMode="numeric"
                      onChange={(e) => {
                        setIds((prev) => ({ ...prev, [clave]: e.target.value }))
                        setSucio(true)
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      {l.audienciaId
                        ? l.enLista === null
                          ? 'Contactos en la lista: sin dato'
                          : `Contactos en la lista: ${formatNumber(l.enLista)}`
                        : 'Sin audiencia: no se sincroniza'}
                    </p>
                  </div>
                )
              })}
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={() => void guardar()} disabled={guardando || !sucio}>
          {guardando ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          Guardar audiencias
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void sincronizar()}
          disabled={sincronizando || sucio}
          title={sucio ? 'Guarda primero los cambios' : undefined}
        >
          <RefreshCw className={`mr-2 h-3.5 w-3.5 ${sincronizando ? 'animate-spin' : ''}`} aria-hidden />
          Sincronizar ahora
        </Button>
      </div>
      {resumen ? <p className="text-xs text-muted-foreground">{resumen}</p> : null}
    </div>
  )
}
