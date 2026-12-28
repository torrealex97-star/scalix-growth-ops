'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import type { MisionAdmin } from '@/lib/students/gamificacion-servidor'
import { CLASE_INPUT, numero } from './comun'

export function MisionDialog({
  tenant,
  abierto,
  mision,
  onClose,
  onGuardada,
}: {
  tenant: string
  abierto: boolean
  mision: MisionAdmin | null
  onClose: () => void
  onGuardada: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [points, setPoints] = useState(10)
  const [active, setActive] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!abierto) return
    setTitle(mision?.title ?? '')
    setDescription(mision?.description ?? '')
    setPoints(mision?.points ?? 10)
    setActive(mision?.active ?? true)
    setError('')
  }, [abierto, mision])

  const guardar = async () => {
    setError('')
    if (!title.trim()) {
      setError('El título de la misión es obligatorio.')
      return
    }
    setGuardando(true)
    try {
      const url = mision
        ? `/api/${tenant}/evergreen/students/gamification/missions/${mision.id}`
        : `/api/${tenant}/evergreen/students/gamification/missions`
      const res = await fetch(url, {
        method: mision ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          points,
          active,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la misión.')
        return
      }
      toast.success(mision ? 'Misión actualizada' : 'Misión creada')
      onGuardada()
      onClose()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mision ? 'Editar misión' : 'Nueva misión'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Título</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="Ej.: Comparte tu primer avance"
              className={`${CLASE_INPUT} mt-1`}
            />
          </label>
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Descripción (opcional)</span>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Qué tiene que hacer el cliente para completarla"
              className="mt-1 text-base sm:text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Puntos (1-1000)</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={points}
                onChange={(e) => setPoints(numero(e.target.value, 1, 1000))}
                className={`${CLASE_INPUT} mt-1 tabular-nums`}
              />
            </label>
            <label className="flex min-h-11 items-end gap-2 text-sm text-foreground sm:min-h-9">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              Misión activa
            </label>
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={guardando}>
              Cancelar
            </Button>
            <Button onClick={guardar} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
