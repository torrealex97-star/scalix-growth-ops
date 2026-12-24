export const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'

export const numero = (v: string, min: number, max: number): number => {
  const n = Math.trunc(Number(v))
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}
