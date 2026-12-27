'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FilaFicha, FilaVacia, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, PrimerPaso } from '@/components/marketing/graficas'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { useTenant } from '@/lib/tenant-context'

type ProductTemplate = {
  id: string
  name: string
  kind: 'alumno' | 'tomador'
  payment_method: string | null
  welcome_message: string | null
  body: string
}

const KIND_LABEL: Record<string, string> = {
  alumno: 'Cliente',
  tomador: 'Tomador (pagador)',
}

const PAYMENT_LABEL: Record<string, string> = {
  reserva: 'Reserva',
  sequra: 'Financiación Sequra',
  autofinanciado: 'Autofinanciado',
  transferencia: 'Transferencia',
  stripe: 'Tarjeta (Stripe)',
}

export default function ContratosProductoPage() {
  const tenant = useTenant()
  const [templates, setTemplates] = useState<ProductTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [abierto, setAbierto] = useState<ProductTemplate | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetch(`/api/${tenant}/evergreen/contracts/templates/product`, { signal })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error)
        setTemplates(json.templates ?? [])
        setError(false)
      } catch {
        if (signal?.aborted) return
        setError(true)
      }
      setLoading(false)
    },
    [tenant]
  )
  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load])

  const filtered = useMemo(() => {
    const nq = normalizeText(q.trim())
    if (!nq) return templates
    return templates.filter(
      (t) =>
        normalizeText(t.name).includes(nq) ||
        normalizeText(KIND_LABEL[t.kind] || t.kind).includes(nq) ||
        normalizeText(t.body).includes(nq)
    )
  }, [templates, q])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contratos de producto</h1>
          <p className="mt-1 text-sm text-muted-foreground">Para enseñárselos al cliente antes de comprar</p>
        </div>
        {templates.length > 3 && (
          <SearchBox
            value={q}
            onChange={setQ}
            placeholder="Buscar por nombre o contenido…"
            className="w-full sm:w-80"
          />
        )}
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar los contratos"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            Puede haber contratos aunque no salgan aquí.
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64" />
      ) : templates.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Todavía no hay contratos de producto">
            Dirección los prepara en Contratos, en la pestaña de plantillas.
          </PrimerPaso>
        )
      ) : (
        <Tabla columnas={['Contrato', 'Quién lo firma', 'Forma de pago', '']} minimo="min-w-[680px]">
          {!filtered.length && <FilaVacia columnas={4}>Ningún contrato coincide con la búsqueda.</FilaVacia>}
          {filtered.map((t) => (
            <FilaFicha key={t.id} href={null} onAbrir={() => setAbierto(t)}>
              <td className="max-w-80 p-3">
                <Persona href={null} onAbrir={() => setAbierto(t)} nombre={t.name} />
              </td>
              <td className="p-3 text-muted-foreground">{KIND_LABEL[t.kind] || t.kind}</td>
              <td className="p-3 text-muted-foreground">
                {t.payment_method ? PAYMENT_LABEL[t.payment_method] || t.payment_method : 'Cualquiera'}
              </td>
              <td className="p-3 text-right">
                <Button asChild size="sm" variant="outline">
                  <a
                    href={`/api/${tenant}/evergreen/contracts/templates/${t.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`PDF de ${t.name}`}
                  >
                    <Download /> PDF
                  </a>
                </Button>
              </td>
            </FilaFicha>
          ))}
        </Tabla>
      )}

      <Dialog open={!!abierto} onOpenChange={(o) => !o && setAbierto(null)}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{abierto?.name}</DialogTitle>
          </DialogHeader>
          {abierto?.welcome_message && (
            <p className="whitespace-pre-wrap rounded-lg border border-border bg-foreground/[0.03] p-3 text-sm">
              {abierto.welcome_message}
            </p>
          )}
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{abierto?.body}</div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
