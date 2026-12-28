'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTenant } from '@/lib/tenant-context'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatDate } from '@/lib/utils'

type Estado = {
  unida: { nombre: string | null; fecha: string | null } | null
  separable: boolean
  candidatas: { id: string; nombre: string; fecha: string | null; pista: boolean }[]
}

/** A qué agenda pertenece este chat. Si no se pudo unir sola, se elige aquí y queda en la ficha de esa persona. */
export function AgendaDelChat({ conversacionId, alCambiar }: { conversacionId: string; alCambiar: () => void }) {
  const tenant = useTenant()
  const [estado, setEstado] = useState<Estado | null>(null)
  const [guardando, setGuardando] = useState(false)
  const url = `/api/${tenant}/evergreen/conversaciones/${conversacionId}/agenda`

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      const r = await fetch(url, { signal }).catch(() => null)
      const b = r?.ok ? ((await r.json().catch(() => null)) as Estado | null) : null
      if (!signal?.aborted) setEstado(b)
    },
    [url]
  )
  useEffect(() => {
    const c = new AbortController()
    setEstado(null)
    void cargar(c.signal)
    return () => c.abort()
  }, [cargar])

  async function guardar(citaId: string | null) {
    setGuardando(true)
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ citaId }),
      })
      const b = (await r.json().catch(() => ({}))) as { error?: string }
      if (!r.ok) throw new Error(b.error ?? 'No se pudo guardar')
      toast.success(citaId ? 'Conversación unida a su agenda' : 'Conversación separada de la agenda')
      await cargar()
      alCambiar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  // Sin permiso o sin agendas de setting no hay nada que elegir.
  if (!estado || (!estado.unida && !estado.candidatas.length && !estado.separable)) return null
  const fecha = (f: string | null) => (f ? ` · ${formatDate(f)}` : '')
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Su agenda</span>
      {estado.unida ? (
        <span className="font-medium text-foreground">
          {estado.unida.nombre ?? 'Sin nombre'}
          {fecha(estado.unida.fecha)}
        </span>
      ) : estado.candidatas.length ? (
        <Select value="" onValueChange={(v) => void guardar(v)} disabled={guardando}>
          <SelectTrigger aria-label="Agenda de esta conversación" className="h-9 w-64 max-w-full max-sm:h-10">
            <SelectValue placeholder="Elegir su agenda…" />
          </SelectTrigger>
          <SelectContent>
            {estado.candidatas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nombre}
                {fecha(c.fecha)}
                {c.pista ? ' · se llama igual' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {estado.separable ? (
        <Button
          size="sm"
          variant="outline"
          className="max-sm:h-10"
          disabled={guardando}
          onClick={() => void guardar(null)}
        >
          Separar
        </Button>
      ) : null}
    </div>
  )
}
