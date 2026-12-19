'use client'

import { useEffect, useState } from 'react'
import { useTenant } from '@/lib/tenant-context'
import type { ResultadoEmbudo, ResultadoPublicaciones } from '@/lib/conversaciones/embudo'

export type DatosEmbudo = ResultadoEmbudo & {
  periodoDias: number
  parcial: boolean
  sinEnlaceAgenda: boolean
  publicaciones: ResultadoPublicaciones
}

/** Embudo diario del periodo, con cancelación al desmontar o cambiar de periodo (sin carreras ni egress de más). */
export function useEmbudoAgente(dias: number, canal = '', version = 0) {
  const tenant = useTenant()
  const [datos, setDatos] = useState<DatosEmbudo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctl = new AbortController()
    setDatos(null)
    setError(null)
    ;(async () => {
      try {
        const res = await fetch(`/api/${tenant}/evergreen/conversaciones/embudo?dias=${dias}&canal=${canal}`, {
          signal: ctl.signal,
        })
        const body = await res.json().catch(() => ({}))
        if (ctl.signal.aborted) return
        if (!res.ok) setError(body.error ?? 'No se pudo cargar el embudo')
        else setDatos(body)
      } catch (e) {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo cargar el embudo')
      }
    })()
    return () => ctl.abort()
  }, [tenant, dias, canal, version])

  return { datos, error }
}
