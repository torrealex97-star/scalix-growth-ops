'use client'

import { useMemo } from 'react'
import type { RouteTab } from '@/components/os/RouteTabs'
import type { AppRole } from '@/lib/auth/permissions'
import { makeNavFilter, pestanaVisible } from '@/lib/nav'
import { useSesion } from '@/lib/tenant-context'

/** Las pestañas de una sección que ve quien mira, con la misma regla que el menú. Con una sola no hay nada que elegir. */
export function usePestanas(tabs: RouteTab[]): RouteTab[] {
  const sesion = useSesion()
  return useMemo(() => {
    if (!sesion?.rol) return []
    const u = sesion.user as {
      dept_overrides?: string[] | null
      page_overrides?: string[] | null
      also_csm?: boolean | null
    }
    const filtro = makeNavFilter(
      sesion.rol as AppRole,
      u.dept_overrides,
      u.page_overrides,
      sesion.isSuperAdmin,
      !!u.also_csm
    )
    const vistas = tabs.filter((t) => pestanaVisible(t.match, filtro))
    return vistas.length > 1 ? vistas : []
  }, [sesion, tabs])
}
