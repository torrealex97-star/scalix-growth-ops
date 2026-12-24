'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Plegado } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import {
  CLAVES_HITO_PUNTOS,
  ETIQUETAS_HITO_PUNTOS,
  PUNTOS_HITO_DEFECTO,
  type ConfigGamificacion,
} from '@/lib/students/gamificacion'
import { CLASE_INPUT, numero } from './comun'

export function ConfiguracionPuntos({
  tenant,
  inicial,
  onGuardada,
}: {
  tenant: string
  inicial: ConfigGamificacion
  onGuardada: () => void
}) {
  const [config, setConfig] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  // Marcar una misión recarga los datos: solo se pisa lo escrito cuando cambia lo guardado de verdad.
  const guardada = JSON.stringify(inicial)
  useEffect(() => setConfig(JSON.parse(guardada) as ConfigGamificacion), [guardada])

  const guardarConfig = async () => {
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/gamification`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la configuración.')
        return
      }
      toast.success('Configuración guardada')
      onGuardada()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Plegado
      titulo="Cuántos puntos da cada cosa"
      resumen={`Primer resultado ${inicial.puntos_hito.primer_resultado} · Primer módulo ${inicial.puntos_hito.primer_modulo}${inicial.ranking_activo ? ' · Ranking con alias' : ''}`}
    >
      <div className="p-4 pt-0">
        <div className="mt-4 flex flex-wrap gap-4">
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
            <input
              type="checkbox"
              checked={config.activa}
              onChange={(e) => setConfig({ ...config, activa: e.target.checked })}
              className="h-4 w-4 accent-brand-600"
            />
            Gamificación activa
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
            <input
              type="checkbox"
              checked={config.ranking_activo}
              onChange={(e) => setConfig({ ...config, ranking_activo: e.target.checked })}
              className="h-4 w-4 accent-brand-600"
            />
            Ranking por cohorte (opt-in con alias)
          </label>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CLAVES_HITO_PUNTOS.map((clave) => (
            <label key={clave} className="block text-sm">
              <span className="text-xs text-muted-foreground">{ETIQUETAS_HITO_PUNTOS[clave]}</span>
              <input
                type="number"
                min={0}
                max={1000}
                value={config.puntos_hito[clave] ?? PUNTOS_HITO_DEFECTO[clave]}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    puntos_hito: {
                      ...config.puntos_hito,
                      [clave]: numero(e.target.value, 0, 1000),
                    },
                  })
                }
                className={`${CLASE_INPUT} mt-1 tabular-nums`}
              />
            </label>
          ))}
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Puntos por día de racha (0-1000)</span>
            <input
              type="number"
              min={0}
              max={1000}
              value={config.puntos_racha}
              onChange={(e) => setConfig({ ...config, puntos_racha: numero(e.target.value, 0, 1000) })}
              className={`${CLASE_INPUT} mt-1 tabular-nums`}
            />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Racha mínima para insignia (1-365 días)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={config.racha_minima}
              onChange={(e) => setConfig({ ...config, racha_minima: numero(e.target.value, 1, 365) })}
              className={`${CLASE_INPUT} mt-1 tabular-nums`}
            />
          </label>
        </div>
        <Button className="mt-4" onClick={guardarConfig} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar configuración'}
        </Button>
      </div>
    </Plegado>
  )
}
