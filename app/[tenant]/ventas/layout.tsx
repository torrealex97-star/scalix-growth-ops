'use client'

import { usePathname } from 'next/navigation'
import { useTenant } from '@/lib/tenant-context'
import { usePestanas } from '@/lib/hooks/usePestanas'
import { RouteTabs, type RouteTab } from '@/components/os/RouteTabs'

const TABS: RouteTab[] = [
  { label: 'Registro', href: '/ventas/registro', match: '/ventas/registro' },
  { label: 'Cobros', href: '/ventas/pagos', match: '/ventas/pagos' },
  { label: 'Reservas', href: '/ventas/reservas', match: '/ventas/reservas' },
]

export default function VentasLayout({ children }: { children: React.ReactNode }) {
  const tenant = useTenant()
  const pathname = usePathname()
  const relPathname = pathname.replace(new RegExp(`^/${tenant}`), '') || '/'
  const tabs = usePestanas(TABS).map((t) => ({ ...t, href: `/${tenant}${t.href}` }))

  return (
    <div className="p-6 space-y-6">
      {tabs.length > 0 && (
        <div className="max-w-full overflow-x-auto pb-1">
          <RouteTabs tabs={tabs} relPathname={relPathname} />
        </div>
      )}
      {children}
    </div>
  )
}
