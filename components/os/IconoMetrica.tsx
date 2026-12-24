import type { LucideIcon } from 'lucide-react'
import { CLASE_FAMILIA, type FamiliaMetrica } from '@/lib/metrics/icono'
import { cn } from '@/lib/utils'

/** El círculo teñido que identifica de qué va una cifra o un panel. Decorativo: el nombre siempre va al lado. */
export function IconoMetrica({
  icono: Icono,
  familia = 'marca',
  pequeno = false,
}: {
  icono: LucideIcon
  familia?: FamiliaMetrica
  pequeno?: boolean
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full',
        pequeno ? 'h-6 w-6' : 'h-8 w-8',
        CLASE_FAMILIA[familia]
      )}
    >
      <Icono className={pequeno ? 'h-3 w-3' : 'h-4 w-4'} />
    </span>
  )
}
