'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { textoAvisoAccesos } from '@/lib/students/accesos-outbox'

type Aviso = {
  id: string
  etiqueta: string
  cliente: string | null
  error: string | null
  intentos: number
  estado: 'pending' | 'failed'
}

type Respuesta = {
  ok: true
  total: number
  fallidos: number
  pendientes: number
  mensaje: string | null
  avisos: Aviso[]
}

// P8 — Aviso rojo de accesos sin confirmar. Lo ven administración, dirección, managers y CSM.
// Se repite al cambiar de página y al volver a la pestaña; no hace polling.
export function AvisosAccesos({ tenant, puedeVer }: { tenant: string; puedeVer: boolean }) {
  const pathname = usePathname()
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [reintentando, setReintentando] = useState(false)
  const [errorReintento, setErrorReintento] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/access-alerts`, { cache: 'no-store' })
      if (!res.ok) return
      const json = (await res.json()) as Respuesta
      if (json?.ok) setDatos(json)
    } catch {
      // Un fallo de red no borra el aviso anterior ni inventa un cero.
    }
  }, [tenant])

  useEffect(() => {
    if (!puedeVer) return
    void cargar()
  }, [puedeVer, cargar, pathname])

  useEffect(() => {
    if (!puedeVer) return
    const alVolver = () => {
      if (document.visibilityState === 'visible') void cargar()
    }
    window.addEventListener('focus', alVolver)
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.removeEventListener('focus', alVolver)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [puedeVer, cargar])

  if (!puedeVer || !datos || datos.total === 0) return null

  const reintentar = async () => {
    setReintentando(true)
    setErrorReintento(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/access-alerts`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json?.error || 'No se pudo reintentar')
      setDatos(json as Respuesta)
    } catch (e) {
      setErrorReintento(e instanceof Error ? e.message : 'No se pudo reintentar')
    } finally {
      setReintentando(false)
    }
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="border-b-2 border-red-300 bg-red-600 px-4 py-3 text-white shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold sm:text-base">
              ¡Atención! {datos.mensaje ?? textoAvisoAccesos(datos.total, datos.fallidos)}
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-red-50">
              {datos.avisos.slice(0, 3).map((a) => (
                <li key={a.id} className="truncate">
                  <span className="font-semibold">{a.cliente || 'Cliente sin nombre'}</span> · {a.etiqueta}
                  {a.error ? ` · ${a.error}` : ''} · {a.intentos} {a.intentos === 1 ? 'intento' : 'intentos'}
                </li>
              ))}
              {datos.total > 3 && <li>Y {datos.total - 3} más.</li>}
            </ul>
            {errorReintento && <p className="mt-1 text-xs font-semibold text-red-100">{errorReintento}</p>}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={reintentar}
            disabled={reintentando}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
          >
            {reintentando ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {reintentando ? 'Reintentando…' : 'Reintentar ahora'}
          </button>
          <Link
            href={`/${tenant}/students/atencion`}
            className="inline-flex min-h-9 items-center rounded-lg border border-white/70 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Ver clientes
          </Link>
        </div>
      </div>
    </div>
  )
}
