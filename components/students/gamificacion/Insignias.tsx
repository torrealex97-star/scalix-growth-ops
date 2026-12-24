import type { InsigniaGanada } from '@/lib/students/gamificacion'

/** Una casilla por insignia, siempre en el mismo orden: la que falta queda en hueco. */
export function Insignias({ insignias }: { insignias: InsigniaGanada[] }) {
  const ganadas = insignias.filter((i) => i.ganada).map((i) => i.nombre)
  return (
    <span
      role="img"
      aria-label={ganadas.length ? `Insignias: ${ganadas.join(', ')}` : 'Sin insignias todavía'}
      className="inline-flex gap-1"
    >
      {insignias.map((i) => (
        <span
          key={i.id}
          title={`${i.nombre}${i.ganada ? '' : ' (todavía no)'}: ${i.descripcion}`}
          className={`h-3.5 w-3.5 rounded-[4px] ${i.ganada ? 'bg-brand-500' : 'border border-foreground/15'}`}
        />
      ))}
    </span>
  )
}
