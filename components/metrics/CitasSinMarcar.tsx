'use client'

import Link from 'next/link'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'

/** Las citas pasadas sin resultado, al lado de la tasa a la que le faltan, y el camino para marcarlas. */
export function CitasSinMarcar({ n }: { n: number }) {
  const tenant = useTenant()
  if (n === 0) return null
  return (
    <span className="text-xs text-muted-foreground">
      {formatNumber(n)} sin marcar ·{' '}
      <Link
        href={`/${tenant}/crm/agendas?vista=tabla&estado=sin_marcar`}
        className="font-medium text-foreground underline underline-offset-2"
      >
        Marcar
      </Link>
    </span>
  )
}
