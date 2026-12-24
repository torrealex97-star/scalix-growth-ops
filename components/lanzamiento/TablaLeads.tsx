'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Loader2, RefreshCw, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SearchBox } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/utils'
import { FichaLead } from './FichaLead'
import { FilasLeads } from './FilasLeads'
import type { LeadDetalle } from './tipos'

// TABLA DE LEADS DE UN LANZAMIENTO. Búsqueda y filtros se resuelven en el servidor (paginado de 50):
// no se trae el lanzamiento entero al navegador. Cada petición cancela la anterior, así que escribir
// rápido no deja una respuesta vieja pisando a la nueva, y se cancela al desmontar.

type Respuesta = { leads: LeadDetalle[]; total: number; pagina: number; porPagina: number }
type Estado = 'todos' | 'confirmados' | 'sin_confirmar'

export function TablaLeads({
  tenant,
  launchId,
  anuncios,
  puedeExportar,
}: {
  tenant: string
  launchId: string
  anuncios: string[]
  puedeExportar: boolean
}) {
  const [q, setQ] = useState('')
  const [buscado, setBuscado] = useState('')
  const [estado, setEstado] = useState<Estado>('todos')
  const [anuncio, setAnuncio] = useState('')
  const [pagina, setPagina] = useState(0)
  const [data, setData] = useState<Respuesta | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [detalle, setDetalle] = useState<LeadDetalle | null>(null)
  const [exportando, setExportando] = useState(false)
  const [intento, setIntento] = useState(0)
  const abort = useRef<AbortController | null>(null)

  // El texto se aplica 300 ms después de dejar de escribir: una petición por búsqueda, no por tecla.
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscado(q.trim())
      setPagina(0)
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  const parametros = useCallback(() => {
    const sp = new URLSearchParams({ launch: launchId })
    if (buscado) sp.set('q', buscado)
    if (estado !== 'todos') sp.set('estado', estado)
    if (anuncio) sp.set('anuncio', anuncio)
    return sp
  }, [launchId, buscado, estado, anuncio])

  useEffect(() => {
    abort.current?.abort()
    const ac = new AbortController()
    abort.current = ac
    setCargando(true)
    setError(null)
    const sp = parametros()
    sp.set('pagina', String(pagina))
    fetch(`/api/${tenant}/evergreen/lanzamiento/leads?${sp}`, { signal: ac.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'No se pudieron leer los leads')
        setData(j as Respuesta)
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message || 'Error de conexión')
      })
      .finally(() => {
        if (abort.current === ac) setCargando(false)
      })
    return () => ac.abort()
  }, [tenant, parametros, pagina, intento])

  const exportar = async () => {
    setExportando(true)
    try {
      const sp = parametros()
      sp.set('formato', 'csv')
      const r = await fetch(`/api/${tenant}/evergreen/lanzamiento/leads?${sp}`)
      if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        throw new Error(j.error || 'No se pudo exportar')
      }
      const blob = await r.blob()
      const nombre = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'leads.csv'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nombre
      a.click()
      URL.revokeObjectURL(url)
      if (r.headers.get('X-Exportacion-Truncada') === '1') {
        toast.warning('La exportación tiene un máximo de 5.000 filas: el fichero no los incluye todos.')
      } else toast.success('Leads exportados')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo exportar')
    } finally {
      setExportando(false)
    }
  }

  const total = data?.total ?? 0
  const porPagina = data?.porPagina ?? 50
  const paginas = Math.max(1, Math.ceil(total / porPagina))
  const hayFiltro = Boolean(buscado) || estado !== 'todos' || Boolean(anuncio)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder="Buscar por nombre, email o teléfono"
          className="w-full sm:w-80"
        />
        <label className="sr-only" htmlFor="lz-estado">
          Estado
        </label>
        <select
          id="lz-estado"
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as Estado)
            setPagina(0)
          }}
          className="h-9 rounded-md border border-border bg-background px-2 text-sm"
        >
          <option value="todos">Todos</option>
          <option value="confirmados">Confirmaron asistencia</option>
          <option value="sin_confirmar">Sin confirmar</option>
        </select>
        {anuncios.length > 0 && (
          <>
            <label className="sr-only" htmlFor="lz-anuncio">
              Anuncio
            </label>
            <select
              id="lz-anuncio"
              value={anuncio}
              onChange={(e) => {
                setAnuncio(e.target.value)
                setPagina(0)
              }}
              className="h-9 max-w-[16rem] rounded-md border border-border bg-background px-2 text-sm"
            >
              <option value="">Todos los anuncios</option>
              {anuncios.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="ml-auto text-sm text-muted-foreground" aria-live="polite">
          {cargando ? 'Buscando…' : `${formatNumber(total)} ${total === 1 ? 'lead' : 'leads'}`}
        </span>
        {puedeExportar && (
          <Button variant="outline" size="sm" onClick={() => void exportar()} disabled={exportando || total === 0}>
            {exportando ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-3.5 w-3.5" />
            )}
            Exportar CSV
          </Button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-300"
        >
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" /> {error}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => setIntento((n) => n + 1)}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reintentar
          </Button>
        </div>
      )}

      {!error && cargando && !data && (
        <div className="space-y-2" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      )}

      {!error && data && data.leads.length === 0 && !cargando && (
        <EmptyState
          icon={Users}
          className="rounded-lg border border-dashed border-border py-12"
          title={hayFiltro ? 'Ningún lead coincide con el filtro' : 'Todavía no hay leads apuntados'}
          description={
            hayFiltro
              ? 'Prueba con otro texto o quita los filtros.'
              : 'Los leads entran por el webhook de GHL. Abre «Conexión con GHL», más abajo, para ver las direcciones y si ha llegado algún evento.'
          }
        />
      )}

      {!error && data && data.leads.length > 0 && (
        <div className={cargando ? 'opacity-60' : ''}>
          <FilasLeads leads={data.leads} titulo="Lead" onAbrir={setDetalle} />
        </div>
      )}

      {data && paginas > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={pagina === 0 || cargando}
            onClick={() => setPagina((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className="text-muted-foreground">
            Página {pagina + 1} de {formatNumber(paginas)}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pagina + 1 >= paginas || cargando}
            onClick={() => setPagina((p) => p + 1)}
          >
            Siguiente
          </Button>
        </div>
      )}

      <FichaLead lead={detalle} onCerrar={() => setDetalle(null)} />
    </div>
  )
}
