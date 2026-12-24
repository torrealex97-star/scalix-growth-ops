import { Star } from 'lucide-react'

export function Estrellas({ nota }: { nota: number }) {
  return (
    <span role="img" aria-label={`${nota} de 5`} className="inline-flex gap-0.5 align-middle text-foreground/85">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className="h-3.5 w-3.5" fill="currentColor" strokeWidth={0} opacity={i <= nota ? 1 : 0.25} />
      ))}
    </span>
  )
}
