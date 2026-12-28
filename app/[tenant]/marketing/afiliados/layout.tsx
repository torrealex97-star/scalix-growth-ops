'use client'

import { useMemo } from 'react'
import { usePathname } from 'next/navigation'
import { tienePanel, type AppRole } from '@/lib/auth/permissions'
import { usePestanas } from '@/lib/hooks/usePestanas'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { RouteTabs, type RouteTab } from '@/components/os/RouteTabs'

export default function AfiliadosLayout({ children }: { children: React.ReactNode }) {
  const tenant = useTenant()
  const sesion = useSesion()
  const pathname = usePathname()
  const relPathname = pathname.replace(`/${tenant}`, '') || '/'

  const TABS: RouteTab[] = useMemo(
    () => [
      {
        label: 'Colaboradoras',
        href: `/${tenant}/marketing/afiliados/afiliados`,
        match: '/marketing/afiliados/afiliados',
      },
      { label: 'Campañas', href: `/${tenant}/marketing/afiliados/campanas`, match: '/marketing/afiliados/campanas' },
      {
        label: 'Búsqueda',
        href: `/${tenant}/marketing/afiliados/buscar`,
        match: '/marketing/afiliados/buscar',
      },
    ],
    [tenant]
  )
  // El colaborador (rol affiliate) ve su ficha y campañas, no el buscador de prospección. Un puesto con panel ve solo lo
  // que se le ha añadido: con la búsqueda sola no hay pestañas que elegir.
  const conPanel = usePestanas(TABS)
  const tabs =
    sesion?.rol === 'affiliate'
      ? TABS.filter((t) => t.match !== '/marketing/afiliados/buscar')
      : sesion?.rol && tienePanel(sesion.rol as AppRole)
        ? conPanel
        : TABS

  return (
    <div className="p-6 space-y-6">
      {tabs.length > 0 && (
        <div className="max-w-full overflow-x-auto pb-1">
          <RouteTabs
            tabs={tabs}
            relPathname={relPathname}
            className="flex-nowrap gap-0.5 sm:gap-1"
            itemClassName="shrink-0 px-2 text-xs sm:px-3 sm:text-sm"
          />
        </div>
      )}
      {children}
    </div>
  )
}
