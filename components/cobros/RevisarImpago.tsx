'use client'

import { useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { sinDecimales } from '@/components/cobros/tabla'
import type { CuotaMorosidad } from '@/lib/payments/cartera'
import { REVISIONES } from '@/lib/payments/revision-cobro'
import { useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'
import { formatDate } from '@/lib/utils'

const PAGADA = 'pagada'
const QUE_HACE: Record<string, string> = {
  [PAGADA]: 'Registra el cobro y su comisión.',
  cobrar: 'Se sigue reclamando. No cobra la tarjeta: eso se hace en Stripe.',
  mas_tarde: 'Se sigue reclamando. Escribe en la nota cuándo pagará.',
  otro_plan: 'Escribe en la nota cuántas cuotas, de cuánto y qué días.',
  no_cobrar: 'Se deja de reclamar. Lo que falta sigue constando en la venta.',
  baja: 'Se deja de reclamar. La venta y sus cuotas no se borran.',
}

function Formulario({
  cuota: c,
  onPagada,
  onListo,
}: {
  cuota: CuotaMorosidad
  onPagada: (c: CuotaMorosidad) => void
  onListo: () => void
}) {
  const tenant = useTenant()
  const [que, setQue] = useState('')
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const v = c.venta
  // «Marcar pagada» registra la cuota entera: si falta solo una parte, o no hay cuota, el cobro se apunta en la venta.
  const enLaVenta = que === PAGADA && (c.sinCalendario || c.falta < c.importe - 1)

  const guardar = async () => {
    if (que === PAGADA) return onPagada(c)
    setGuardando(true)
    const r = await pedir(`/api/${tenant}/evergreen/sales/${v.id}/follow-ups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: que, note: nota }),
    })
    setGuardando(false)
    if (!r.ok) {
      toast.error('No se guardó la revisión', { description: r.mensaje })
      return
    }
    toast.success('Revisión guardada')
    onListo()
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-3 text-sm">
        {[
          ['Precio', v.precio],
          ['Pagado', v.cobrado],
          [c.sinCalendario ? 'Falta' : `Cuota ${c.numero}`, c.falta],
        ].map(([k, n]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="font-semibold tabular-nums">{sinDecimales(Number(n))}</dd>
          </div>
        ))}
      </dl>
      {v.ultimoIntento && (
        <div className="rounded-lg border border-border p-3 text-sm">
          <p className="whitespace-pre-line">{v.ultimoIntento.nota}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatDate(v.ultimoIntento.cuando)} · {v.ultimoIntento.quien}
          </p>
        </div>
      )}
      <div className="space-y-2">
        <Select value={que} onValueChange={setQue}>
          <SelectTrigger aria-label="Qué ha pasado">
            <SelectValue placeholder="Elige qué ha pasado" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={PAGADA}>Ya ha pagado</SelectItem>
            {REVISIONES.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {que && (
          <p className="text-xs text-muted-foreground">
            {enLaVenta ? 'Apunta en la venta el importe exacto que ha entrado.' : QUE_HACE[que]}
          </p>
        )}
        {que && que !== PAGADA && (
          <Textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            aria-label="Nota"
            placeholder={que === 'otro_plan' ? '«3 cuotas de 266 €, el día 5»' : 'Nota (opcional)'}
            rows={2}
            maxLength={500}
          />
        )}
      </div>
      <div className="flex justify-end">
        {enLaVenta ? (
          <Button asChild>
            <Link href={`/${tenant}/ventas/registro/${v.id}`}>Abrir la venta</Link>
          </Button>
        ) : (
          <Button onClick={guardar} disabled={!que || guardando || (que === 'otro_plan' && !nota.trim())}>
            {guardando ? 'Guardando…' : que === PAGADA ? 'Registrar cobro' : 'Guardar'}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Qué ha pasado con un impago: una pregunta, una lista de opciones y una nota. */
export function RevisarImpago({
  cuota,
  onCerrar,
  onPagada,
  onGuardado,
}: {
  cuota: CuotaMorosidad | null
  onCerrar: () => void
  onPagada: (c: CuotaMorosidad) => void
  onGuardado: () => void
}) {
  return (
    <Dialog open={!!cuota} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>¿Qué ha pasado?</DialogTitle>
          <DialogDescription>
            {cuota &&
              `${cuota.venta.contacto} · ${cuota.vence ? `venció el ${formatDate(cuota.vence)}` : 'venta sin calendario de cuotas'}`}
          </DialogDescription>
        </DialogHeader>
        {cuota && (
          <Formulario
            key={cuota.id}
            cuota={cuota}
            onPagada={(c) => {
              onCerrar()
              onPagada(c)
            }}
            onListo={() => {
              onCerrar()
              onGuardado()
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
