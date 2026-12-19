'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useTenant } from '@/lib/tenant-context'
import type { ConfigAgente } from '@/lib/conversaciones/agente'
import type { ModoAgente } from '@/lib/conversaciones/config'
import type { GuionAgente } from '@/lib/conversaciones/redactor'

export type VersionInstrucciones = { fecha: string; instrucciones: string }
type Datos = { config: ConfigAgente; guion: GuionAgente }

/** Evento de ventana: el interruptor de la cabecera de Conversaciones y esta pantalla se mantienen sincronizados. */
export const EVENTO_MODO_AGENTE = 'agente-modo-cambiado'

/**
 * Estado ÚNICO del agente en pantalla: lo guardado en el servidor (`guardado`), lo que se está editando (`edicion`)
 * y las acciones. El cambio de modo va por PATCH (solo el modo) para no guardar a medias lo que se esté editando.
 */
/** Mensaje de un error del servidor; si la puerta de activación devuelve marcadores `[COMPLETAR: …]`, los enumera. */
function mensajeError(body: { error?: string; pendientes?: unknown }, porDefecto: string): string {
  const faltan = Array.isArray(body.pendientes) ? body.pendientes.filter((p): p is string => typeof p === 'string') : []
  return `${body.error ?? porDefecto}${faltan.length ? ` Faltan: ${faltan.join(' · ')}.` : ''}`
}

export function useAgente() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/conversaciones/agente`
  const [guardado, setGuardado] = useState<Datos | null>(null)
  const [edicion, setEdicion] = useState<Datos | null>(null)
  const [historial, setHistorial] = useState<VersionInstrucciones[]>([])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [cambiandoModo, setCambiandoModo] = useState(false)

  const cargar = useCallback(
    async (senal?: AbortSignal) => {
      const res = await fetch(base, { signal: senal })
      const body = await res.json().catch(() => ({}))
      if (senal?.aborted) return
      if (!res.ok) {
        setError(body.error ?? 'No se pudo cargar')
        return
      }
      setError(null)
      setGuardado({ config: body.config, guion: body.guion })
      setEdicion({ config: body.config, guion: body.guion })
      setHistorial(body.historial ?? [])
    },
    [base]
  )

  useEffect(() => {
    const ctl = new AbortController()
    cargar(ctl.signal).catch((e) => {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo cargar')
    })
    return () => ctl.abort()
  }, [cargar])

  const sucio = useMemo(
    () => !!guardado && !!edicion && JSON.stringify(guardado) !== JSON.stringify(edicion),
    [guardado, edicion]
  )

  async function guardar(): Promise<boolean> {
    if (!edicion) return false
    setGuardando(true)
    try {
      const res = await fetch(base, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...edicion.config, ...edicion.guion }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(mensajeError(body, 'No se pudo guardar'))
      setGuardado({ config: body.config, guion: body.guion })
      setEdicion({ config: body.config, guion: body.guion })
      await cargar() // refresca el historial de versiones
      toast.success('Guardado')
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
      return false
    } finally {
      setGuardando(false)
    }
  }

  async function cambiarModo(modo: ModoAgente): Promise<boolean> {
    setCambiandoModo(true)
    try {
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modo }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(mensajeError(body, 'No se pudo cambiar el modo'))
      const nueva: ConfigAgente = body.config
      // Lo guardado pasa a ser lo que devolvió el servidor; en lo que se está editando solo se toca lo del modo.
      setGuardado((g) => (g ? { ...g, config: nueva } : g))
      setEdicion((e) =>
        e
          ? {
              ...e,
              config: {
                ...e.config,
                activo: nueva.activo,
                permitirAutonomo: nueva.permitirAutonomo,
                modoNuevas: nueva.modoNuevas,
              },
            }
          : e
      )
      window.dispatchEvent(new CustomEvent(EVENTO_MODO_AGENTE))
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cambiar el modo')
      return false
    } finally {
      setCambiandoModo(false)
    }
  }

  return {
    tenant,
    error,
    cargando: !guardado || !edicion,
    guardado,
    edicion,
    historial,
    sucio,
    guardando,
    cambiandoModo,
    setConfig: (config: ConfigAgente) => setEdicion((e) => (e ? { ...e, config } : e)),
    setGuion: (guion: GuionAgente) => setEdicion((e) => (e ? { ...e, guion } : e)),
    descartar: () => setEdicion(guardado),
    guardar,
    cambiarModo,
  }
}

export type EstadoAgente = ReturnType<typeof useAgente>
