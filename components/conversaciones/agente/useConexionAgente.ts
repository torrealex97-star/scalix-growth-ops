'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTenant } from '@/lib/tenant-context'
import { CONEXION_VACIA, type EstadoConexion } from '@/lib/conversaciones/preparacion'
import type { DiagnosticoWebhook } from '@/lib/conversaciones/diagnostico-webhook'

export type ConexionAgente = EstadoConexion & { diagnostico: DiagnosticoWebhook | null }

const CADA_MS = 5_000
const MAX_ESPERA_MS = 5 * 60_000

/**
 * Estado real de la conexión con GHL. Mientras hay credenciales pero aún no ha llegado ningún mensaje hace un sondeo cada 5 s (máximo 5 min) para detectar el primer
 * mensaje sin que la persona recargue; se para solo al desmontar, al llegar el mensaje o al agotar el tiempo.
 * Los permisos del token solo se comprueban cuando se piden (`comprobarPermisos`): son llamadas a GHL.
 */
export function useConexionAgente() {
  const tenant = useTenant()
  const url = `/api/${tenant}/evergreen/conversaciones/agente/conexion`
  const [conexion, setConexion] = useState<ConexionAgente | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [comprobando, setComprobando] = useState(false)
  // Los permisos ya comprobados se conservan entre refrescos (el servidor no los vuelve a pedir a GHL).
  const permisos = useRef<EstadoConexion['permisoConversaciones']>('no_comprobado')

  const leer = useCallback(
    async (pedirPermisos: boolean, senal?: AbortSignal) => {
      const res = await fetch(pedirPermisos ? `${url}?permisos=1` : url, { signal: senal })
      const body = await res.json().catch(() => ({}))
      if (senal?.aborted) return
      if (!res.ok) {
        setError(body.error ?? 'No se pudo comprobar la conexión')
        return
      }
      setError(null)
      if (pedirPermisos) permisos.current = body.permisoConversaciones
      setConexion({ ...body, permisoConversaciones: permisos.current })
    },
    [url]
  )

  useEffect(() => {
    const ctl = new AbortController()
    leer(false, ctl.signal).catch((e) => {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo comprobar la conexión')
    })
    return () => ctl.abort()
  }, [leer])

  // Hay credenciales y todavía no ha llegado ningún mensaje: se espera al primero.
  const esperando =
    !!conexion && conexion.tokenConfigurado && conexion.locationConfigurado && !conexion.ultimoEntranteEn
  useEffect(() => {
    if (!esperando) return
    const ctl = new AbortController()
    const inicio = Date.now()
    const id = window.setInterval(() => {
      if (Date.now() - inicio > MAX_ESPERA_MS) return window.clearInterval(id)
      leer(false, ctl.signal).catch(() => {})
    }, CADA_MS)
    return () => {
      window.clearInterval(id)
      ctl.abort()
    }
  }, [esperando, leer])

  return {
    conexion,
    estado: conexion ?? CONEXION_VACIA,
    cargada: !!conexion,
    error,
    comprobando,
    refrescar: () => leer(false),
    comprobarPermisos: async () => {
      setComprobando(true)
      try {
        await leer(true)
      } finally {
        setComprobando(false)
      }
    },
  }
}

export type EstadoConexionAgente = ReturnType<typeof useConexionAgente>
