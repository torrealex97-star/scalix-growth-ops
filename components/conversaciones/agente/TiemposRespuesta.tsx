'use client'

import type { ConfigAgente } from '@/lib/conversaciones/agente'
import { MAX_RETARDO_SEG } from '@/lib/conversaciones/agente'
import type { EstadoAgente } from './useAgente'

const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'
const HORARIO_POR_DEFECTO = { desde: 9, hasta: 21, zona: 'Europe/Madrid' }

const PRESETS: { titulo: string; min: number; max: number }[] = [
  { titulo: 'Inmediato', min: 0, max: 0 },
  { titulo: 'Natural (10–30 s)', min: 10, max: 30 },
  { titulo: 'Pausado (20–40 s)', min: 20, max: 40 },
]

/**
 * Cuándo responde el agente: retardo «humano» antes de enviar y horario de atención. El retardo solo aplica en modo
 * Autónomo (en Borrador aprueba una persona) y está limitado por la plataforma: la respuesta corre en segundo plano con
 * un máximo de 60 s en total, así que esperas de minutos necesitarían un planificador.
 */
export default function TiemposRespuesta({ agente }: { agente: EstadoAgente }) {
  const { edicion, setConfig } = agente
  if (!edicion) return null
  const c = edicion.config
  const cambiar = (parche: Partial<ConfigAgente>) => setConfig({ ...c, ...parche })
  const num = (v: string, min: number, max: number, def: number) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def
  }
  const activoPreset = PRESETS.find((p) => p.min === c.retardoMinSeg && p.max === c.retardoMaxSeg)

  return (
    <section aria-labelledby="tiempos-agente" className="dashboard-card space-y-5 p-4">
      <div>
        <h2 id="tiempos-agente" className="text-base font-semibold text-foreground">
          Tiempos de respuesta
        </h2>
        <p className="text-xs text-muted-foreground">
          Que el agente conteste como lo haría una persona: sin ser instantáneo y sin escribir a deshoras.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-foreground">Retardo antes de responder</h3>
        <div role="group" aria-label="Retardo" className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.titulo}
              type="button"
              aria-pressed={activoPreset === p}
              onClick={() => cambiar({ retardoMinSeg: p.min, retardoMaxSeg: p.max })}
              className={`rounded-md border px-3 py-1 text-xs font-medium ${
                activoPreset === p
                  ? 'border-brand-500 bg-brand-500/15 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-muted/40'
              }`}
            >
              {p.titulo}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          Entre
          <input
            type="number"
            min={0}
            max={MAX_RETARDO_SEG}
            aria-label="Retardo mínimo en segundos"
            className={`${campo} w-20`}
            value={c.retardoMinSeg}
            onChange={(e) => {
              const min = num(e.target.value, 0, MAX_RETARDO_SEG, c.retardoMinSeg)
              cambiar({ retardoMinSeg: min, retardoMaxSeg: Math.max(min, c.retardoMaxSeg) })
            }}
          />
          y
          <input
            type="number"
            min={0}
            max={MAX_RETARDO_SEG}
            aria-label="Retardo máximo en segundos"
            className={`${campo} w-20`}
            value={c.retardoMaxSeg}
            onChange={(e) => {
              const max = num(e.target.value, 0, MAX_RETARDO_SEG, c.retardoMaxSeg)
              cambiar({ retardoMaxSeg: max, retardoMinSeg: Math.min(max, c.retardoMinSeg) })
            }}
          />
          segundos (máximo {MAX_RETARDO_SEG})
        </div>
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          <li>Se cuenta desde que llega el mensaje del lead; lo que tarda la IA en redactar ya cuenta.</li>
          <li>
            Solo en modo <strong>Autónomo</strong>. En Borrador no hay retardo: lo apruebas tú.
          </li>
          <li>
            Si mientras espera una persona contesta, el lead escribe otra vez o apagas el agente,{' '}
            <strong>no envía</strong> esa respuesta (y queda anotado).
          </li>
        </ul>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-foreground">Horario de atención</h3>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={!!c.horario}
            onChange={(e) => cambiar({ horario: e.target.checked ? (c.horario ?? HORARIO_POR_DEFECTO) : null })}
          />
          Limitar a un horario (hora de Madrid)
        </label>
        {c.horario && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Desde
            <input
              type="number"
              min={0}
              max={24}
              aria-label="Hora de inicio"
              className={`${campo} w-20`}
              value={c.horario.desde}
              onChange={(e) =>
                c.horario && cambiar({ horario: { ...c.horario, desde: num(e.target.value, 0, 24, c.horario.desde) } })
              }
            />
            hasta
            <input
              type="number"
              min={0}
              max={24}
              aria-label="Hora de fin"
              className={`${campo} w-20`}
              value={c.horario.hasta}
              onChange={(e) =>
                c.horario && cambiar({ horario: { ...c.horario, hasta: num(e.target.value, 0, 24, c.horario.hasta) } })
              }
            />
            h
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Fuera de horario el agente no responde, <strong>y no lo hará más tarde por su cuenta</strong>: el mensaje se
          queda en la bandeja para tu equipo.
        </p>
      </div>
    </section>
  )
}
