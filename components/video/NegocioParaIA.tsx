'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useSesion, useTenant } from '@/lib/tenant-context'

/** Aviso que solo sale mientras nadie haya descrito el negocio: sin eso la IA escribe para cualquiera. */
export function NegocioParaIA() {
  const tenant = useTenant()
  const sesion = useSesion()
  const puede = !!sesion && (sesion.isSuperAdmin || ['admin', 'director'].includes(sesion.rol ?? ''))
  const [falta, setFalta] = useState(false)
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)
  const ruta = `/api/${tenant}/evergreen/settings/ig-style`

  useEffect(() => {
    const corte = new AbortController()
    fetch(`${ruta}?key=ig_business_context`, { signal: corte.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setFalta(j?.propio === false))
      .catch(() => {})
    return () => corte.abort()
  }, [ruta])

  if (!falta) return null
  const guardar = async () => {
    setGuardando(true)
    try {
      const r = await fetch(ruta, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'ig_business_context', prompt: texto.trim() }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error)
      toast.success('Guardado: la IA ya escribe para tu negocio')
      setFalta(false)
    } catch (e) {
      toast.error('No se pudo guardar', { description: e instanceof Error ? e.message : '' })
    } finally {
      setGuardando(false)
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
      <label htmlFor="negocio-ia" className="block text-sm text-foreground">
        {puede
          ? 'Cuéntale a la IA qué vendes y a quién. Se escribe una vez y lo usan los hooks y los guiones.'
          : 'La IA aún no sabe qué vendéis. Pide a dirección que lo describa aquí.'}
      </label>
      {puede && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <textarea
            id="negocio-ia"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={2}
            placeholder="Qué vendes, a quién ayudas, qué problema tiene y qué consigue."
            className="w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground focus:border-brand-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={guardando || texto.trim().length < 20}
            className="min-h-10 shrink-0 rounded-lg border border-border px-4 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      )}
    </div>
  )
}
