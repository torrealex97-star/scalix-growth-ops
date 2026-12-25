'use client'

import { usePathname } from 'next/navigation'
import { useTenant } from '@/lib/tenant-context'
import { RouteTabs, type RouteTab } from '@/components/os/RouteTabs'

export default function MorosidadLayout({ children }: { children: React.ReactNode }) {
  const tenant = useTenant()
  const pathname = usePathname()
  const relPathname = pathname.replace(`/${tenant}`, '') || '/'

  const TABS: RouteTab[] = [
    { label: 'Morosidad', href: `/${tenant}/finanzas/morosidad`, match: '/finanzas/morosidad', exact: true },
    {
      label: 'Recobro',
      href: `/${tenant}/finanzas/morosidad/recobro`,
      match: '/finanzas/morosidad/recobro',
      exact: true,
    },
  ]

  return (
    <div>
      <div className="max-sm:mb-5 sm:px-6 sm:pt-6">
        <RouteTabs tabs={TABS} relPathname={relPathname} />
      </div>
      {children}
    </div>
  )
}
