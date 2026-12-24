import { Iniciales } from '@/components/marketing/graficas'
import { formatNumber } from '@/lib/utils'

const PUESTOS = [1, 0, 2]

/** Los tres con más puntos: el primero en el centro y la altura según sus puntos. */
export function Podio({
  alumnos,
  onAbrir,
}: {
  alumnos: { id: string; nombre: string; puntos: number }[]
  onAbrir: (id: string) => void
}) {
  const max = alumnos[0]?.puntos ?? 0
  if (max <= 0) return <p className="py-14 text-center text-sm text-muted-foreground">Nadie tiene puntos todavía.</p>
  return (
    <div className="mt-4 grid grid-cols-3 items-end gap-2.5">
      {PUESTOS.map((puesto) => {
        const a = alumnos[puesto]
        if (!a || a.puntos <= 0) return <span key={puesto} />
        const c = puesto === 0 ? 'hsl(var(--brand-500))' : 'hsl(var(--foreground) / 0.35)'
        return (
          <button
            key={puesto}
            type="button"
            onClick={() => onAbrir(a.id)}
            aria-label={`${puesto + 1}.º ${a.nombre}, ${a.puntos} puntos`}
            className="flex min-w-0 flex-col items-center gap-1.5 text-center"
          >
            <Iniciales nombre={a.nombre} />
            <span className="max-w-full truncate text-xs text-foreground sm:text-sm">{a.nombre.split(/\s+/)[0]}</span>
            <span
              className="flex w-full flex-col rounded-t-lg border-t pt-2.5"
              style={{
                height: Math.max(66, (a.puntos / max) * 132),
                borderColor: c,
                background: `linear-gradient(180deg, color-mix(in srgb, ${c} 38%, transparent), color-mix(in srgb, ${c} 4%, transparent))`,
              }}
            >
              <b className="text-lg tabular-nums leading-tight text-foreground">{formatNumber(a.puntos)}</b>
              <span className="text-xs text-foreground/70">puntos</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
