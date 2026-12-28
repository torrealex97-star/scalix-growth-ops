'use client'

import { cn } from '@/lib/utils'

/** Interruptor. Siempre con su texto al lado: el color no es la única pista. */
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  'aria-label': etiqueta,
}: {
  checked: boolean
  onCheckedChange: (v: boolean) => void
  disabled?: boolean
  'aria-label': string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={etiqueta}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className="group inline-flex shrink-0 items-center py-2 focus-visible:outline-none disabled:opacity-50 max-sm:min-h-10"
    >
      <span
        className={cn(
          'relative h-6 w-10 rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background',
          checked ? 'bg-brand-500' : 'bg-foreground/20'
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
            checked && 'translate-x-4'
          )}
        />
      </span>
    </button>
  )
}
