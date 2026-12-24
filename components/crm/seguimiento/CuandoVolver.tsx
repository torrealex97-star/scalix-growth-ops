'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Estado, TONO, type Tono } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { atajosDeFecha, cuboDe, textoCuando, tiraDeDias, type CuboSeguimiento } from '@/lib/agenda/cuando-volver'
import { businessInstant } from '@/lib/dates/business'
import { useTenant } from '@/lib/tenant-context'
import type { AppointmentWithRelations } from '@/lib/types/database'
import { pedir } from '@/lib/ui/pedir'
import { cn, formatDateTime } from '@/lib/utils'

const tonoDe = (c: CuboSeguimiento): Tono =>
  c === 'atrasado' ? 'rojo' : c === 'hoy' ? 'marca' : c === 'sin_fecha' ? 'ambar' : 'violeta'

const MAX_PUNTOS = 9

/** Cuántas personas tocan cada día. Pulsar un día filtra el tablero; volver a pulsarlo lo quita. */
export function TiraDeDias({
  fechas,
  valor,
  onCambio,
}: {
  fechas: (string | null)[]
  valor: CuboSeguimiento | null
  onCambio: (c: CuboSeguimiento | null) => void
}) {
  const dias = tiraDeDias(fechas)
  const n = (c: string) => dias.find((d) => d.cubo === c)?.n ?? 0
  return (
    <section className="dashboard-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Cuándo toca volver a hablar</h2>
        <p className="text-xs text-muted-foreground">
          {n('atrasado') === 1 ? '1 atrasado' : `${n('atrasado')} atrasados`} · {n('hoy')} hoy · {n('sin_fecha')} sin
          fecha
        </p>
      </div>
      <div className="-mx-2 mt-3 overflow-x-auto px-2 pb-1">
        <div className="grid min-w-[680px] grid-cols-10 gap-1.5">
          {dias.map((d) => {
            const c = TONO[tonoDe(d.cubo)]
            const elegido = valor === d.cubo
            return (
              <button
                key={d.cubo}
                type="button"
                aria-pressed={elegido}
                onClick={() => onCambio(elegido ? null : d.cubo)}
                className="rounded-xl px-1 py-2.5 text-center transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={
                  elegido
                    ? {
                        background: `color-mix(in srgb, ${c} 14%, transparent)`,
                        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 55%, transparent)`,
                      }
                    : undefined
                }
              >
                <span
                  aria-hidden
                  className="mx-auto flex h-14 w-14 flex-wrap-reverse content-start justify-center gap-[5px]"
                >
                  {d.n ? (
                    Array.from({ length: Math.min(d.n, MAX_PUNTOS) }, (_, i) => (
                      <i
                        key={i}
                        className="h-3.5 w-3.5 rounded-[5px]"
                        style={{ background: `linear-gradient(180deg, ${c}, color-mix(in srgb, ${c} 65%, black))` }}
                      />
                    ))
                  ) : (
                    <i className="h-0.5 w-5 rounded bg-foreground/15" />
                  )}
                </span>
                <span className={cn('mt-1.5 block text-lg font-bold tabular-nums', !d.n && 'text-muted-foreground')}>
                  {d.n}
                </span>
                <span className={cn('block text-xs', elegido ? 'text-foreground' : 'text-muted-foreground')}>
                  {d.nombre}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}

type Guardado = Partial<Pick<AppointmentWithRelations, 'followup_at' | 'notes' | 'last_contacted_at'>>

/** La fecha de una persona: se ve de un vistazo y se cambia ahí mismo. */
export function FechaSeguimiento({
  id,
  nombre,
  cuando,
  puede,
  onGuardado,
}: {
  id: string
  nombre: string
  cuando: string | null
  puede: boolean
  onGuardado: (campos: Guardado) => void
}) {
  const tenant = useTenant()
  const [abierto, setAbierto] = useState(false)
  const [atajos, setAtajos] = useState<ReturnType<typeof atajosDeFecha>>([])
  const [elegido, setElegido] = useState<string | null>(null)
  const [otra, setOtra] = useState('')
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const etiqueta = <Estado tono={tonoDe(cuboDe(cuando))}>{textoCuando(cuando)}</Estado>
  if (!puede) return cuando ? <span title={formatDateTime(cuando)}>{etiqueta}</span> : null

  // La fecha suelta se escribe en hora del negocio, la misma que enseña el tablero.
  const [dia, hora] = otra.split('T')
  const fecha = otra ? (businessInstant(dia, hora ?? '')?.toISOString() ?? null) : elegido

  const guardar = async (followupAt: string | null) => {
    setGuardando(true)
    const r = await pedir<{ campos: Guardado }>(`/api/${tenant}/evergreen/appointments/followup-at`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId: id, followupAt, nota }),
    })
    setGuardando(false)
    if (!r.ok) return void toast.error('No se pudo guardar la fecha', { description: r.mensaje })
    toast.success(followupAt ? `${nombre}: ${textoCuando(followupAt)}` : 'Fecha quitada')
    setAbierto(false)
    onGuardado(r.data.campos)
    window.dispatchEvent(new Event('growthops:seguimiento-cambiado'))
  }

  return (
    <Popover
      open={abierto}
      onOpenChange={(o) => {
        if (o) {
          setAtajos(atajosDeFecha())
          setElegido(null)
          setOtra('')
          setNota('')
        }
        setAbierto(o)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Cuándo volver a hablar con ${nombre}: ${textoCuando(cuando)}`}
          title={cuando ? formatDateTime(cuando) : undefined}
          className="rounded-md transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {etiqueta}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[310px] space-y-2 rounded-xl">
        <p className="pb-1 text-sm font-semibold">¿Cuándo vuelves a hablar?</p>
        <div className="grid grid-cols-2 gap-2">
          {atajos.map((a) => (
            <button
              key={a.texto}
              type="button"
              aria-pressed={!otra && elegido === a.cuando}
              onClick={() => {
                setElegido(a.cuando)
                setOtra('')
              }}
              className={cn(
                'rounded-lg border px-2 py-2 text-sm transition-colors',
                !otra && elegido === a.cuando
                  ? 'border-brand-500 bg-brand-500/20'
                  : 'border-border hover:border-foreground/30'
              )}
            >
              {a.texto}
            </button>
          ))}
        </div>
        <label className="block space-y-1 text-xs text-muted-foreground">
          Otra fecha y hora
          <Input
            type="datetime-local"
            value={otra}
            onChange={(e) => setOtra(e.target.value)}
            className="text-sm text-foreground dark:[color-scheme:dark]"
          />
        </label>
        <Textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          aria-label="Qué te dijo"
          placeholder="Qué te dijo (opcional)"
          rows={2}
          maxLength={1000}
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          {cuando ? (
            <Button size="sm" variant="ghost" disabled={guardando} onClick={() => void guardar(null)}>
              Quitar fecha
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Te sale en la campana ese día</span>
          )}
          <Button size="sm" disabled={!fecha || guardando} onClick={() => void guardar(fecha)}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
