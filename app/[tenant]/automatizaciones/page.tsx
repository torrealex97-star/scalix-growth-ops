'use client'

import Link from 'next/link'
import { ArrowRight, Mail, MessageSquare, type LucideIcon } from 'lucide-react'
import { useSesion, useTenant } from '@/lib/tenant-context'

// Un solo lugar para lo que la app hace sola. Cada departamento conserva su pantalla de ajustes;
// aquí solo se ordenan y se explica qué hace cada una, filtradas por el rol de quien mira.
type Tarjeta = { dept: string; titulo: string; descripcion: string; href: string; icono: LucideIcon; visible: boolean }

export default function AutomatizacionesPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const rol = sesion?.rol ?? ''
  const superAdmin = !!sesion?.isSuperAdmin
  const puede = (roles: string[]) => superAdmin || roles.includes(rol)

  const tarjetas: Tarjeta[] = [
    {
      dept: 'Conversaciones',
      titulo: 'Automatizaciones de conversaciones',
      descripcion:
        'Reglas que responden, etiquetan o cambian el modo de la conversación según palabra clave, origen o primer mensaje, en Instagram, TikTok y WhatsApp.',
      href: `/${tenant}/conversaciones?tab=automatizaciones`,
      icono: MessageSquare,
      visible: puede(['admin', 'director']),
    },
    {
      dept: 'Clientes',
      titulo: 'Toques automáticos',
      descripcion:
        'Correos de seguimiento a clientes el día 1, 3 y 7 desde el inicio de su formación. Interruptor general y por cliente, con el historial de envíos.',
      href: `/${tenant}/students/toques`,
      icono: Mail,
      visible: puede(['admin', 'director', 'manager', 'csm']),
    },
  ].filter((t) => t.visible)

  return (
    <div className="dashboard-surface space-y-5 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Automatizaciones</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Todo lo que la app hace sola, reunido por departamento. Cada tarjeta abre su pantalla de ajustes.
        </p>
      </div>

      {tarjetas.length === 0 ? (
        <div className="dashboard-card p-6 text-sm text-muted-foreground">
          Tu rol no tiene automatizaciones asignadas.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {tarjetas.map((t) => {
            const Icono = t.icono
            return (
              <Link
                key={t.href}
                href={t.href}
                className="dashboard-card group flex flex-col gap-2 p-5 transition-colors hover:border-brand-500/60"
              >
                <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <Icono className="h-4 w-4 text-brand-400" aria-hidden />
                  {t.dept}
                </span>
                <span className="text-base font-semibold text-foreground">{t.titulo}</span>
                <span className="text-sm text-muted-foreground">{t.descripcion}</span>
                <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-medium text-brand-400">
                  Abrir ajustes{' '}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
