'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { leerTipoNegocio, type TipoNegocio } from '@/lib/metrics/tipo-negocio'
import { useTenantId } from '@/lib/tenant-context'

/**
 * B2C o B2B de esta subcuenta, para saber qué objetivo de asistencia le toca. `null` mientras carga, si
 * no se ha elegido o si la lectura falla: en los tres casos la tasa se enseña sin color, que es lo honesto.
 */
export function useTipoNegocio(): TipoNegocio | null {
  const tenantId = useTenantId()
  const [tipo, setTipo] = useState<TipoNegocio | null>(null)
  useEffect(() => {
    if (!tenantId) return
    const ac = new AbortController()
    void createClient()
      .from('growth_context')
      .select('business_type')
      .eq('tenant_id', tenantId)
      .abortSignal(ac.signal)
      .maybeSingle()
      .then(({ data }) => {
        if (!ac.signal.aborted) setTipo(leerTipoNegocio(data?.business_type))
      })
    return () => ac.abort()
  }, [tenantId])
  return tipo
}
