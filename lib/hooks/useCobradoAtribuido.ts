'use client'

import { useEffect, useState } from 'react'
import type { ResultadoCampana } from '@/lib/marketing/retorno'

export type CobradoAtribuido = {
  estado: 'cargando' | 'ok' | 'error'
  importe: number | null
  filas: ResultadoCampana[] | null
}

/**
 * Lo cobrado, hasta hoy, de las ventas que trajeron esas campañas. Es la misma lectura que Atribución: el ROAS
 * de las dos pantallas sale del mismo importe (ficha M-05). `filas`: el reparto por campaña de ese mismo importe.
 */
export function useCobradoAtribuido(
  tenant: string,
  campaignIds: string[],
  desde: string | null,
  hasta: string | null,
  activo: boolean
): CobradoAtribuido {
  const [cobrado, setCobrado] = useState<CobradoAtribuido>({ estado: 'cargando', importe: null, filas: null })
  const ids = campaignIds.join(',')

  useEffect(() => {
    if (!activo) return
    if (!ids) {
      setCobrado({ estado: 'ok', importe: 0, filas: [] })
      return
    }
    const cancelar = new AbortController()
    const params = new URLSearchParams({ campaigns: ids })
    if (desde) params.set('from', desde)
    if (hasta) params.set('to', hasta)
    setCobrado({ estado: 'cargando', importe: null, filas: null })
    fetch(`/api/${tenant}/evergreen/meta/revenue-attribution?${params}`, { signal: cancelar.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('lectura')
        const datos = (await r.json()) as { summary: { cashCollected: number }; campaigns: ResultadoCampana[] }
        setCobrado({ estado: 'ok', importe: datos.summary.cashCollected, filas: datos.campaigns })
      })
      .catch(() => {
        if (!cancelar.signal.aborted) setCobrado({ estado: 'error', importe: null, filas: null })
      })
    return () => cancelar.abort()
  }, [tenant, ids, desde, hasta, activo])

  return cobrado
}
