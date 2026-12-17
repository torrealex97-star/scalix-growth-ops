'use client'

import type { EstadoAgente } from './useAgente'

// Los tres datos que rellenan la plantilla base del guion de texto (GuionEditor): qué vendes, a quién y qué llamada
// propones. Viven en el guion del agente (misma configuración que el resto) y se guardan con «Guardar cambios».

const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'

export default function DatosPlantilla({ agente }: { agente: EstadoAgente }) {
  const guion = agente.edicion?.guion
  if (!guion) return null
  const cambiar = (parcial: Partial<typeof guion>) => agente.setGuion({ ...guion, ...parcial })

  return (
    <section className="space-y-3 dashboard-card p-4" aria-label="Datos para la plantilla del guion">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Datos para la plantilla del guion</h2>
        <p className="text-xs text-muted-foreground">
          Con estos tres datos se genera la plantilla base del guion de texto (más abajo). Escríbelos antes de pulsar
          «Usar plantilla».
        </p>
      </div>
      <label className="block text-xs text-muted-foreground">
        Qué vendes y qué resultado da
        <input
          value={guion.oferta ?? ''}
          onChange={(e) => cambiar({ oferta: e.target.value })}
          maxLength={300}
          className={campo}
        />
      </label>
      <label className="block text-xs text-muted-foreground">
        A quién ayudas (cliente ideal)
        <input
          value={guion.avatar ?? ''}
          onChange={(e) => cambiar({ avatar: e.target.value })}
          maxLength={300}
          className={campo}
        />
      </label>
      <label className="block text-xs text-muted-foreground">
        Llamada que propones (nombre y duración)
        <input
          value={guion.llamada ?? ''}
          onChange={(e) => cambiar({ llamada: e.target.value })}
          maxLength={200}
          className={campo}
        />
      </label>
    </section>
  )
}
