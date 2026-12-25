'use client'

import Link from 'next/link'
import {
  ArrowLeft,
  Bot,
  Building2,
  ChevronRight,
  Eye,
  KeyRound,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { EstadoPanel } from '@/components/ui/carga/EstadoPanel'
import { useSesion, useTenant } from '@/lib/tenant-context'

type Destino = { href: string; icono: LucideIcon; titulo: string; detalle: string; alcance?: string }

function Lista({ destinos }: { destinos: Destino[] }) {
  return (
    <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
      {destinos.map(({ href, icono: Icono, titulo, detalle, alcance }) => (
        <li key={href}>
          <Link
            href={href}
            className="group flex items-center gap-4 p-4 transition-colors hover:bg-card/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <Icono className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-foreground">{titulo}</span>
              <span className="block text-xs text-muted-foreground">{detalle}</span>
            </span>
            {alcance && <span className="hidden text-xs text-muted-foreground sm:block">{alcance}</span>}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default function PlatformControlPage() {
  const tenant = useTenant()
  const sesion = useSesion()

  if (!sesion) return <EstadoPanel estado="cargando" que="el control de plataforma" filasSkeleton={3} />
  if (!sesion.isSuperAdmin) return <EstadoPanel estado="sin_permiso" que="el control global de plataforma" />

  const base = `/${tenant}/settings`
  return (
    <div className="max-w-3xl space-y-8">
      <header className="space-y-3">
        <Link
          href={base}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a Configuración
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-foreground">Control de plataforma</h1>
          <p className="mt-1 text-sm text-muted-foreground">Lo que solo puede tocar el superadministrador</p>
        </div>
      </header>

      <section className="space-y-3" aria-labelledby="alcance-global">
        <h2 id="alcance-global" className="text-sm font-semibold text-foreground">
          Para todas las subcuentas
        </h2>
        <Lista
          destinos={[
            {
              href: `${base}/subcuentas`,
              icono: Building2,
              titulo: 'Subcuentas',
              detalle: 'Crear, archivar y dar acceso a personas',
            },
            {
              href: `/${tenant}/settings/platform/ajustes`,
              icono: KeyRound,
              titulo: 'Ajustes globales',
              detalle: 'Claves de Google y del aviso de alta de clientes',
            },
            {
              href: `${base}/mcp`,
              icono: Bot,
              titulo: 'Conexiones IA (MCP)',
              detalle: 'Ver y quitar los asistentes que has autorizado',
              alcance: 'Global por usuario',
            },
          ]}
        />
      </section>

      <section className="space-y-3" aria-labelledby="alcance-tenant">
        <h2 id="alcance-tenant" className="text-sm font-semibold text-foreground">
          Solo en esta subcuenta
        </h2>
        <Lista
          destinos={[
            {
              href: `${base}/users`,
              icono: Eye,
              titulo: 'Usuarios y «Ver como»',
              detalle: 'Comprobar qué ve exactamente cada persona',
            },
            {
              href: base,
              icono: SlidersHorizontal,
              titulo: 'Configuración de la subcuenta',
              detalle: 'Integraciones, datos, productos, comisiones y equipo',
            },
          ]}
        />
      </section>
    </div>
  )
}
