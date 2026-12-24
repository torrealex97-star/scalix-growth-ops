'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { VentaCartera } from '@/lib/payments/cartera'
import { CANALES_COBRO, RESULTADOS_COBRO, textoIntento } from '@/lib/payments/intento-cobro'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'
import { formatDate } from '@/lib/utils'

type Intento = NonNullable<VentaCartera['ultimoIntento']>

function Formulario({ ventaId, onGuardado }: { ventaId: string; onGuardado: (i: Intento) => void }) {
  const tenant = useTenant()
  const sesion = useSesion()
  const [canal, setCanal] = useState('whatsapp')
  const [resultado, setResultado] = useState('no_contesta')
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    setGuardando(true)
    const texto = textoIntento(canal, resultado, nota)
    const r = await pedir<{ followUp: { note: string; created_at: string } }>(
      `/api/${tenant}/evergreen/sales/${ventaId}/follow-ups`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: texto }) }
    )
    setGuardando(false)
    if (!r.ok) {
      toast.error('No se guardó el intento', { description: r.mensaje })
      return
    }
    onGuardado({
      nota: r.data.followUp.note,
      cuando: r.data.followUp.created_at,
      quien: String(sesion?.user.full_name ?? 'Tú'),
    })
    toast.success('Intento guardado')
  }

  const lista = (etiqueta: string, valor: string, set: (v: string) => void, opciones: typeof CANALES_COBRO) => (
    <Select value={valor} onValueChange={set}>
      <SelectTrigger aria-label={etiqueta}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {opciones.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {lista('Canal', canal, setCanal, CANALES_COBRO)}
        {lista('Resultado', resultado, setResultado, RESULTADOS_COBRO)}
      </div>
      <Textarea
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        aria-label="Nota"
        placeholder="Nota (opcional): «paga el viernes»"
        rows={2}
        maxLength={500}
      />
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-xs text-muted-foreground">Se guarda con tu nombre y la hora</span>
        <Button size="sm" onClick={guardar} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </div>
  )
}

/** Botón de la fila con el formulario en un desplegable. */
export function RegistrarIntento({ ventaId, onGuardado }: { ventaId: string; onGuardado: (i: Intento) => void }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="whitespace-nowrap">
          Registrar intento
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="vidrio w-[330px] rounded-xl">
        <p className="mb-3 text-sm font-semibold">Registrar intento</p>
        <Formulario
          ventaId={ventaId}
          onGuardado={(i) => {
            setAbierto(false)
            onGuardado(i)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** El mismo formulario en ventana, para abrirlo desde el menú de una fila. */
export function DialogoIntento({
  venta,
  onCerrar,
  onGuardado,
}: {
  venta: VentaCartera | null
  onCerrar: () => void
  onGuardado: (ventaId: string, i: Intento) => void
}) {
  return (
    <Dialog open={!!venta} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar intento</DialogTitle>
          <DialogDescription>
            {venta?.contacto}
            {venta?.ultimoIntento &&
              ` · último: ${venta.ultimoIntento.nota} (${formatDate(venta.ultimoIntento.cuando)}, ${venta.ultimoIntento.quien})`}
          </DialogDescription>
        </DialogHeader>
        {venta && (
          <Formulario
            ventaId={venta.id}
            onGuardado={(i) => {
              onGuardado(venta.id, i)
              onCerrar()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
