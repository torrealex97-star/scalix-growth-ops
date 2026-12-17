'use client'

import { useEffect, useState } from 'react'
import { getSignedStorageUrl } from '@/lib/storage/signed-url'

// El bucket 'facturas' es privado y `invoice_url` guarda la RUTA del objeto, no una URL: usarla
// como `src` la resuelve contra la app y devuelve «Esta página no existe». Se firma al desplegar
// la fila (una petición por factura abierta, no por fila de la tabla) con vida de 5 minutos.
const TTL_VISOR_SEGUNDOS = 300

export function InvoicePreview({ path, title }: { path: string; title: string }) {
  const [state, setState] = useState<{ url: string | null; error: string | null; done: boolean }>({
    url: null,
    error: null,
    done: false,
  })

  useEffect(() => {
    let cancelled = false
    setState({ url: null, error: null, done: false })
    getSignedStorageUrl('facturas', path, TTL_VISOR_SEGUNDOS).then(({ url, error }) => {
      if (!cancelled) setState({ url, error, done: true })
    })
    return () => {
      cancelled = true
    }
  }, [path])

  if (!state.done) return <p className="text-xs text-muted-foreground">Cargando factura…</p>
  if (!state.url) {
    return (
      <p className="text-xs text-red-400">
        No se pudo abrir la factura{state.error ? `: ${state.error}` : ''}. Puede que el archivo ya no exista en el
        almacenamiento.
      </p>
    )
  }

  const esPdf = path.toLowerCase().split('?')[0].endsWith('.pdf')
  return (
    <div className="space-y-2">
      {esPdf ? (
        <iframe src={state.url} className="w-full h-[500px] rounded border border-border bg-white" title={title} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={state.url} alt={title} className="max-h-[500px] rounded border border-border" />
      )}
      <a
        href={state.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block text-xs text-brand-400 hover:text-brand-300"
      >
        Abrir en pestaña nueva
      </a>
    </div>
  )
}
