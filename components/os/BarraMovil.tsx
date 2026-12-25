'use client'

// BARRA INFERIOR DEL MÓVIL: lo de cada día al alcance del pulgar y «Menú» para todo lo demás.

import { useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu } from 'lucide-react'
import type { AppRole } from '@/lib/auth/permissions'
import { makeNavFilter } from '@/lib/nav'
import { accesoActivo, accesosMovil } from '@/lib/nav-movil'
import { useTenant } from '@/lib/tenant-context'
import type { User } from '@/lib/types/database'
import { cn } from '@/lib/utils'

const CLASE =
  'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500'

export function BarraMovil({
  user,
  isSuperAdmin = false,
  menuOpen,
  onMenuClick,
}: {
  user: User & { roles: { key: string; name: string } }
  isSuperAdmin?: boolean
  menuOpen: boolean
  onMenuClick: () => void
}) {
  const tenant = useTenant()
  const pathname = usePathname()
  const role = user.roles.key as AppRole
  const { dept_overrides, page_overrides, also_csm } = user as unknown as {
    dept_overrides?: string[] | null
    page_overrides?: string[] | null
    also_csm?: boolean | null
  }
  const accesos = useMemo(
    () => accesosMovil(role, makeNavFilter(role, dept_overrides, page_overrides, isSuperAdmin, !!also_csm)),
    [role, dept_overrides, page_overrides, isSuperAdmin, also_csm]
  )
  const activo = accesoActivo(accesos, pathname.slice(tenant.length + 1) || '/')

  return (
    <nav
      aria-label="Accesos rápidos"
      className="shrink-0 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="flex h-14">
        {accesos.map((a) => {
          const encendido = a.href.split('?')[0] === activo
          return (
            <Link
              key={a.href}
              href={`/${tenant}${a.href}`}
              aria-current={encendido ? 'page' : undefined}
              className={cn(CLASE, encendido ? 'text-brand-400' : 'text-muted-foreground')}
            >
              <a.icon className="h-5 w-5" aria-hidden />
              <span className="max-w-full truncate px-1">{a.label}</span>
            </Link>
          )
        })}
        <button
          type="button"
          aria-label="Abrir menú de navegación"
          aria-controls="mobile-navigation"
          aria-expanded={menuOpen}
          onClick={onMenuClick}
          className={cn(CLASE, menuOpen || !activo ? 'text-foreground' : 'text-muted-foreground')}
        >
          <Menu className="h-5 w-5" aria-hidden />
          Menú
        </button>
      </div>
    </nav>
  )
}
