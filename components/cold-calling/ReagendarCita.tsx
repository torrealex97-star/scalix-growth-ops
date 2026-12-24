'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { CitaLead } from './tipos'

// Reagenda de la cita vigente del lead desde la ficha de cold calling.
// No tiene endpoint propio: usa la disponibilidad del closer y la reagenda canónica de citas.

const BOTON = 'min-h-11 sm:min-h-0'

function fechaLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function hoyLocal(): string {
  return fechaLocal(new Date())
}

function mananaLocal(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return fechaLocal(d)
}

export function ReagendarCita({
  tenant,
  cita,
  onReagendada,
  disabled = false,
}: {
  tenant: string
  cita: CitaLead
  onReagendada: () => Promise<void>
  disabled?: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState(() => mananaLocal())
  const [slots, setSlots] = useState<{ start_time: string }[]>([])
  const [cargando, setCargando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [sinCalendly, setSinCalendly] = useState(!cita.reservadaEnCalendly)
  const [hueco, setHueco] = useState('')
  const [manual, setManual] = useState('')
  const [reservando, setReservando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!abierto || sinCalendly || !cita.closerId) return
    let cancelado = false
    setCargando(true)
    setAviso(null)
    setSlots([])
    setHueco('')
    fetch(`/api/${tenant}/evergreen/calendly/availability?closerId=${cita.closerId}&date=${fecha}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (cancelado) return
        if (!r.ok) {
          setAviso(j.error || 'No se pudieron cargar los huecos del closer')
          setSlots([])
        } else if (j.hasCalendly === false) {
          setSinCalendly(true)
          setAviso(j.reason || 'Este closer no tiene Calendly: elige la hora a mano.')
        } else {
          setSlots((j.slots || []) as { start_time: string }[])
        }
      })
      .catch(() => {
        if (!cancelado) {
          setAviso('Error de red al cargar los huecos')
          setSlots([])
        }
      })
      .finally(() => {
        if (!cancelado) setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [abierto, sinCalendly, fecha, cita.closerId, tenant])

  const manualIso = (() => {
    if (!manual) return ''
    const t = new Date(manual)
    return Number.isNaN(t.getTime()) ? '' : t.toISOString()
  })()
  const startTime = sinCalendly ? manualIso : hueco
  const puedeConfirmar = !reservando && Boolean(startTime)

  const confirmar = async () => {
    if (!startTime) return
    setReservando(true)
    setError(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reschedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: cita.id,
          startTime,
          durationMinutes: cita.duracion,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid',
          manualOnly: sinCalendly,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo reagendar la cita')
      if (data?.calendlyCanceled === false) {
        toast.warning('Cita reagendada; la cancelación de la cita anterior sigue pendiente', {
          description: 'Se reintentará automáticamente.',
        })
      } else {
        toast.success('Cita reagendada')
      }
      setAbierto(false)
      setHueco('')
      setManual('')
      setSlots([])
      await onReagendada()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reagendar la cita')
    } finally {
      setReservando(false)
    }
  }

  return (
    <div className="mt-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={BOTON}
        disabled={disabled}
        onClick={() => setAbierto((v) => !v)}
      >
        <CalendarClock className="mr-1.5 h-3.5 w-3.5" /> {abierto ? 'Cerrar reagenda' : 'Reagendar cita'}
      </Button>

      {abierto && (
        <div className="mt-2 space-y-2 rounded-md border border-border bg-muted/40 p-3">
          <p className="text-xs text-muted-foreground">
            {sinCalendly
              ? 'Se mueve la misma cita a la nueva fecha y hora. Si estaba confirmado, vuelve a marcar la confirmación después.'
              : 'Se mueve la misma cita: el lead recibe la nueva invitación y se cancela la cita anterior. Si estaba confirmado, vuelve a marcar la confirmación después.'}
          </p>

          {!cargando && aviso && <p className="text-xs text-amber-600 dark:text-amber-400">{aviso}</p>}

          {sinCalendly ? (
            <label className="block text-xs text-muted-foreground">
              Nueva fecha y hora
              <input
                type="datetime-local"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                className="mt-1 h-11 w-full rounded-md border border-border bg-background px-2 text-base sm:h-9 sm:text-sm"
              />
            </label>
          ) : (
            <>
              <label className="block text-xs text-muted-foreground">
                Día
                <input
                  type="date"
                  value={fecha}
                  min={hoyLocal()}
                  onChange={(e) => setFecha(e.target.value)}
                  className="mt-1 h-11 w-full rounded-md border border-border bg-background px-2 text-base sm:h-9 sm:text-sm"
                />
              </label>
              {cargando && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando huecos de {cita.closerName || 'el closer'}…
                </p>
              )}
              {!cargando && !aviso && slots.length === 0 && (
                <p className="text-xs text-muted-foreground">No hay huecos libres ese día. Prueba otra fecha.</p>
              )}
              {!cargando && slots.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Huecos libres del closer">
                  {slots.map((s) => {
                    const etiqueta = new Date(s.start_time).toLocaleTimeString('es-ES', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                    const activo = hueco === s.start_time
                    return (
                      <button
                        key={s.start_time}
                        type="button"
                        aria-pressed={activo}
                        onClick={() => setHueco(s.start_time)}
                        className={cn(
                          'min-h-11 rounded-md border px-2 text-sm transition-colors sm:min-h-0',
                          activo
                            ? 'border-brand-500 bg-brand-500/10 font-medium text-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {etiqueta}
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={BOTON}
              disabled={reservando}
              onClick={() => setAbierto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              className={cn(BOTON, 'bg-primary text-primary-foreground hover:bg-primary/90')}
              disabled={!puedeConfirmar}
              onClick={() => void confirmar()}
            >
              {reservando ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Reagendando…
                </>
              ) : (
                'Confirmar nueva hora'
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
