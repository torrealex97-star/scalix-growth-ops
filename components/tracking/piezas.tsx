'use client'

import { useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'

/** Panel lateral de cada pieza del mapa: título, para qué sirve y sus ajustes. */
export function Ficha({ titulo, queEs, children }: { titulo: ReactNode; queEs: string; children: ReactNode }) {
  return (
    <SheetContent className="flex flex-col gap-0 overflow-y-auto sm:max-w-lg">
      <SheetHeader className="pr-10">
        <SheetTitle>{titulo}</SheetTitle>
        <SheetDescription>{queEs}</SheetDescription>
      </SheetHeader>
      <div className="mt-5 divide-y divide-border">{children}</div>
    </SheetContent>
  )
}

export function Apartado({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 py-5 first:pt-0">
      {titulo && <h3 className="text-sm font-medium">{titulo}</h3>}
      {children}
    </section>
  )
}

export function FilaInterruptor({
  titulo,
  detalle,
  activo,
  onCambiar,
  disabled,
}: {
  titulo: string
  detalle: string
  activo: boolean
  onCambiar: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {titulo} <span className="font-normal text-muted-foreground">· {activo ? 'Encendido' : 'Apagado'}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{detalle}</p>
      </div>
      <Switch checked={activo} onCheckedChange={onCambiar} disabled={disabled} aria-label={titulo} />
    </div>
  )
}

export function BotonCopiar({ texto, children = 'Copiar' }: { texto: string; children?: ReactNode }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={!texto}
      onClick={() =>
        void navigator.clipboard.writeText(texto).then(
          () => {
            setCopiado(true)
            setTimeout(() => setCopiado(false), 2000)
          },
          () => toast.error('No se ha podido copiar. Selecciona el texto y cópialo a mano.')
        )
      }
    >
      {copiado ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copiado ? 'Copiado' : children}
    </Button>
  )
}

export function Aviso({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 text-xs text-foreground">
      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--serie-4))]" aria-hidden />
      <span>{children}</span>
    </p>
  )
}
