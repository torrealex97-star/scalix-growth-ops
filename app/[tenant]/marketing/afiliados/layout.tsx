'use client'

import { usePathname } from 'next/navigation'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { RouteTabs, type RouteTab } from '@/components/os/RouteTabs'

export default function AfiliadosLayout({ children }: { children: React.ReactNode }) {
  const tenant = useTenant()
  const sesion = useSesion()
  const pathname = usePathname()
  const relPathname = pathname.replace(`/${tenant}`, '') || '/'

  const TABS: RouteTab[] = [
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
  ]
  // El colaborador (rol affiliate) ve su ficha y campañas, no el buscador de prospección. El setter, al revés: solo el
  // buscador y el pipeline para captar; la gestión y las campañas llevan ganancias y comisiones.
  const tabs =
    sesion?.rol === 'affiliate'
      ? TABS.filter((t) => t.match !== '/marketing/afiliados/buscar')
      : sesion?.rol === 'setter'
        ? TABS.filter((t) => t.match === '/marketing/afiliados/buscar')
        : TABS

  return (
    <div className="p-6 space-y-6">
      <div className="max-w-full overflow-x-auto pb-1">
        <RouteTabs
          tabs={tabs}
          relPathname={relPathname}
          className="flex-nowrap gap-0.5 sm:gap-1"
          itemClassName="shrink-0 px-2 text-xs sm:px-3 sm:text-sm"
        />
      </div>
      {children}
    </div>
  )
}
