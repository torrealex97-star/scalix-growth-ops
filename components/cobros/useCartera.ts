'use client'

import { useCallback, useEffect, useState } from 'react'
import type { VentaCartera } from '@/lib/payments/cartera'
import { useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'

/** La cartera de cobros de la subcuenta. Un fallo se dice; nunca se confunde con «nadie debe nada». */
export function useCartera() {
  const tenant = useTenant()
  const [ventas, setVentas] = useState<VentaCartera[]>([])
  const [hoy, setHoy] = useState('')
  const [fuera, setFuera] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setError(null)
      const r = await pedir<{ ventas: VentaCartera[]; hoy: string; fuera: number }>(
        `/api/${tenant}/evergreen/finanzas/control-pagos`,
        { signal }
      )
      if (signal?.aborted) return
      if (r.ok) {
        setVentas(r.data.ventas)
        setHoy(r.data.hoy)
        setFuera(r.data.fuera)
      } else setError(r.mensaje)
      setCargando(false)
    },
    [tenant]
  )

  useEffect(() => {
    const c = new AbortController()
    void cargar(c.signal)
    return () => c.abort()
  }, [cargar])

  const anotar = useCallback((ventaId: string, intento: NonNullable<VentaCartera['ultimoIntento']>) => {
    setVentas((v) => v.map((x) => (x.id === ventaId ? { ...x, ultimoIntento: intento } : x)))
  }, [])

  return { ventas, hoy, fuera, cargando, error, cargar, anotar }
}
