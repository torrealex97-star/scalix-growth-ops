'use client'

import type { ConfigAgente } from '@/lib/conversaciones/agente'
import type { EstadoAgente } from './useAgente'

const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'
const HORARIO_POR_DEFECTO = { desde: 9, hasta: 21, zona: 'Europe/Madrid' }

/** Topes, horario y reparto. Está plegado: la mayoría de equipos no necesita tocarlo. */
export default function AjustesAgente({ agente }: { agente: EstadoAgente }) {
  const { edicion, setConfig } = agente
  if (!edicion) return null
  const c = edicion.config
  const cambiar = (parche: Partial<ConfigAgente>) => setConfig({ ...c, ...parche })
  const num = (v: string, min: number, max: number, def: number) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def
  }

  return (
    <details id="ajustes-agente" className="dashboard-card p-4">
      <summary className="cursor-pointer text-base font-semibold text-foreground">Ajustes avanzados</summary>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <label className="space-y-1 text-xs text-muted-foreground">
          Mensajes seguidos sin respuesta del lead (máx. 5)
          <input
            type="number"
            min={1}
            max={5}
            className={campo}
            value={c.maxSeguidosSinRespuesta}
            onChange={(e) => cambiar({ maxSeguidosSinRespuesta: num(e.target.value, 1, 5, c.maxSeguidosSinRespuesta) })}
          />
          <span>Si el lead no contesta, el agente deja de insistir tras este número.</span>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Envíos máximos por día
          <input
            type="number"
            min={1}
            max={2000}
            className={campo}
            value={c.maxEnviosDia}
            onChange={(e) => cambiar({ maxEnviosDia: num(e.target.value, 1, 2000, c.maxEnviosDia) })}
          />
          <span>Tope de mensajes que la IA puede enviar sola en un día.</span>
        </label>

        <div className="space-y-2 md:col-span-2">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={!!c.horario}
              onChange={(e) => cambiar({ horario: e.target.checked ? (c.horario ?? HORARIO_POR_DEFECTO) : null })}
            />
            Limitar a un horario de atención (hora de Madrid)
          </label>
          {c.horario && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              Desde
              <input
                type="number"
                min={0}
                max={24}
                className={`${campo} w-20`}
                value={c.horario.desde}
                onChange={(e) =>
                  c.horario &&
                  cambiar({ horario: { ...c.horario, desde: num(e.target.value, 0, 24, c.horario.desde) } })
                }
              />
              hasta
              <input
                type="number"
                min={0}
                max={24}
                className={`${campo} w-20`}
                value={c.horario.hasta}
                onChange={(e) =>
                  c.horario &&
                  cambiar({ horario: { ...c.horario, hasta: num(e.target.value, 0, 24, c.horario.hasta) } })
                }
              />
              h. Fuera de horario no responde sola.
            </div>
          )}
        </div>

        <label className="flex items-start gap-2 text-sm text-foreground md:col-span-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={c.repartoAutomatico}
            onChange={(e) => cambiar({ repartoAutomatico: e.target.checked })}
          />
          <span>
            Repartir automáticamente entre los setters las conversaciones sin responsable
            <span className="block text-xs text-muted-foreground">Rotación por turnos. Apagado por defecto.</span>
          </span>
        </label>
      </div>
    </details>
  )
}
