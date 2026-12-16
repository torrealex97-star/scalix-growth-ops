'use client'

import type { ConfigAgente } from '@/lib/conversaciones/agente'
import type { EstadoAgente } from './useAgente'

const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'

/** Topes y reparto (el horario vive en «Tiempos de respuesta»). Está plegado: la mayoría de equipos no necesita tocarlo. */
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
