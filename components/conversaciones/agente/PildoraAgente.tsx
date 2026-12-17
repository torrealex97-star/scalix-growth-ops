'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Bot, PauseCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTenant } from '@/lib/tenant-context'
import { modoDeConfig, type ModoAgente } from '@/lib/conversaciones/config'
import { EVENTO_MODO_AGENTE } from './useAgente'

const TEXTO: Record<ModoAgente, string> = {
  off: 'Agente apagado',
  borrador: 'Agente en borrador',
  autonomo: 'Agente autónomo',
}

/**
 * Estado del agente en la cabecera de Conversaciones, visible desde cualquier pestaña. Un clic lo pausa (apagar siempre
 * es posible); encenderlo se hace en «Agente de IA», donde se ve qué falta. Se mantiene sincronizado con esa pantalla.
 */
export default function PildoraAgente({ irAlAgente }: { irAlAgente: () => void }) {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/conversaciones/agente`
  const [modo, setModo] = useState<ModoAgente | null>(null)
  const [pausando, setPausando] = useState(false)

  const cargar = useCallback(
    async (senal?: AbortSignal) => {
      try {
        const res = await fetch(base, { signal: senal })
        const body = await res.json().catch(() => ({}))
        if (senal?.aborted || !res.ok) return
        setModo(modoDeConfig(body.config))
      } catch {
        // Sin conexión o cancelado: la píldora simplemente no se muestra.
      }
    },
    [base]
  )

  useEffect(() => {
    const ctl = new AbortController()
    void cargar(ctl.signal)
    const alCambiar = () => void cargar()
    window.addEventListener(EVENTO_MODO_AGENTE, alCambiar)
    return () => {
      ctl.abort()
      window.removeEventListener(EVENTO_MODO_AGENTE, alCambiar)
    }
  }, [cargar])

  async function pausar() {
    setPausando(true)
    try {
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modo: 'off' }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo pausar')
      setModo('off')
      window.dispatchEvent(new CustomEvent(EVENTO_MODO_AGENTE))
      toast.success('Agente apagado')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo pausar')
    } finally {
      setPausando(false)
    }
  }

  if (!modo) return null
  return (
    <div className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-3 pr-1.5 text-xs">
      <button type="button" onClick={irAlAgente} className="flex items-center gap-1.5 font-medium text-foreground">
        {modo === 'off' ? (
          <PauseCircle className="h-4 w-4 text-muted-foreground" aria-hidden />
        ) : (
          <Bot className="h-4 w-4 text-emerald-500" aria-hidden />
        )}
        {TEXTO[modo]}
      </button>
      {modo !== 'off' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 rounded-full px-2.5 text-xs"
          disabled={pausando}
          onClick={pausar}
        >
          {pausando ? 'Pausando…' : 'Pausar'}
        </Button>
      )}
    </div>
  )
}
