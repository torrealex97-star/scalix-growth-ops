'use client'

import { useEffect, useState } from 'react'
import type { ResultadoCampana } from '@/lib/marketing/retorno'

export type CobradoAtribuido = {
  estado: 'cargando' | 'ok' | 'error'
  importe: number | null
  filas: ResultadoCampana[] | null
  /**
   * Cobertura de atribución: la cohorte (sales/salesSinCampana) y TODAS las ventas del periodo
   * (salesPeriodo/salesPeriodoSinCampana), que es el denominador del % sin UTM o campaña. Null si
   * la respuesta no trae el dato: nunca un 0 inventado.
   */
  coverage: {
    sales: number
    salesSinCampana: number
    salesPeriodo: number | null
    salesPeriodoSinCampana: number | null
  } | null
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
  const [cobrado, setCobrado] = useState<CobradoAtribuido>({
    estado: 'cargando',
    importe: null,
    filas: null,
    coverage: null,
  })
  const ids = campaignIds.join(',')

  useEffect(() => {
    if (!activo) return
    if (!ids) {
      setCobrado({ estado: 'ok', importe: 0, filas: [], coverage: null })
      return
    }
    const cancelar = new AbortController()
    const params = new URLSearchParams({ campaigns: ids })
    if (desde) params.set('from', desde)
    if (hasta) params.set('to', hasta)
    setCobrado({ estado: 'cargando', importe: null, filas: null, coverage: null })
    fetch(`/api/${tenant}/evergreen/meta/revenue-attribution?${params}`, { signal: cancelar.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('lectura')
        const datos = (await r.json()) as {
          summary: { cashCollected: number }
          campaigns: ResultadoCampana[]
          coverage?: {
            sales: number
            salesSinCampana: number
            salesPeriodo?: number
            salesPeriodoSinCampana?: number
          }
        }
        setCobrado({
          estado: 'ok',
          importe: datos.summary.cashCollected,
          filas: datos.campaigns,
          coverage: datos.coverage
            ? {
                sales: datos.coverage.sales ?? 0,
                salesSinCampana: datos.coverage.salesSinCampana ?? 0,
                salesPeriodo: datos.coverage.salesPeriodo ?? null,
                salesPeriodoSinCampana: datos.coverage.salesPeriodoSinCampana ?? null,
              }
            : null,
        })
      })
      .catch(() => {
        if (!cancelar.signal.aborted) setCobrado({ estado: 'error', importe: null, filas: null, coverage: null })
      })
    return () => cancelar.abort()
  }, [tenant, ids, desde, hasta, activo])

  return cobrado
}
