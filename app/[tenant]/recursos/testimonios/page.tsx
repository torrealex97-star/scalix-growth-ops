'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { PlayCircle, Plus } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, PrimerPaso } from '@/components/marketing/graficas'
import { toast } from 'sonner'
import { testimonioPitch, youtubeThumb, type Testimonio } from '@/lib/testimonios-shared'
import { NuevoTestimonioDialog } from '@/components/testimonios/NuevoTestimonioDialog'
import { useTenant } from '@/lib/tenant-context'
import { SearchBox, normalizeText } from '@/components/ui/search-box'

type Filter = 'todos' | 'con-cifras' | 'proceso' | 'sin-video'

export default function TestimoniosPage() {
  const tenant = useTenant()
  const [items, setItems] = useState<Testimonio[]>([])
  const [canWrite, setCanWrite] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('todos')
  const [editing, setEditing] = useState<string | null>(null)
  const [draftUrl, setDraftUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [nuevoOpen, setNuevoOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/testimonios`)
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Error')
      const json = await res.json()
      setItems(json.testimonios || [])
      setCanWrite(!!json.canWrite)
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [tenant])

  useEffect(() => {
    load()
  }, [load])

  const shown = useMemo(() => {
    const needle = normalizeText(q.trim())
    return items.filter((t) => {
      if (filter === 'con-cifras' && !t.hasRevenue) return false
      if (filter === 'proceso' && t.hasRevenue) return false
      if (filter === 'sin-video' && t.youtubeUrl) return false
      if (!needle) return true
      return [t.name, t.avatar, t.sector, t.hook, t.puntoA, t.puntoB, t.vehiculo, t.cifra]
        .filter(Boolean)
        .some((v) => normalizeText(v as string).includes(needle))
    })
  }, [items, q, filter])

  const conCifras = items.filter((t) => t.hasRevenue).length
  const opciones: { key: Filter; label: string; n: number }[] = [
    { key: 'todos', label: 'Todos', n: items.length },
    { key: 'con-cifras', label: 'Con cifras', n: conCifras },
    { key: 'proceso', label: 'Sin cifras', n: items.length - conCifras },
    { key: 'sin-video', label: 'Falta el vídeo', n: items.filter((t) => !t.youtubeUrl).length },
  ]

  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(msg)
    } catch {
      toast.error('No se ha podido copiar')
    }
  }

  const saveUrl = async (id: string) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/testimonios/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeUrl: draftUrl.trim() }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Error al guardar')
      setItems((prev) => prev.map((t) => (t.id === id ? json.testimonio : t)))
      setEditing(null)
      toast.success('Enlace guardado')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const editar = (t: Testimonio) => {
    setEditing(t.id)
    setDraftUrl(t.youtubeUrl || '')
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Testimonios</h1>
          <p className="mt-1 text-sm text-muted-foreground">Casos de éxito listos para usar en llamada y en guiones</p>
        </div>
        {canWrite && (
          <Button onClick={() => setNuevoOpen(true)}>
            <Plus /> Nuevo testimonio
          </Button>
        )}
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar los testimonios"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {items.length ? 'Ves lo último que se cargó.' : 'Puede haber testimonios aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Chips etiqueta="Filtrar testimonios" opciones={opciones} valor={filter} onCambio={setFilter} />
          <SearchBox
            value={q}
            onChange={setQ}
            placeholder="Buscar por nombre, sector o cifra…"
            className="w-full sm:ml-auto sm:w-72"
          />
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Todavía no hay ningún testimonio">
            {canWrite
              ? 'Añade el primero con «Nuevo testimonio».'
              : 'Cuando dirección añada el primero, lo tendrás aquí para tus llamadas.'}
          </PrimerPaso>
        )
      ) : (
        <Tabla columnas={['Quién', 'Resultado', 'De dónde partía y dónde está', 'Vídeo', '']} minimo="min-w-[900px]">
          {!shown.length && <FilaVacia columnas={5}>Ningún testimonio coincide con el filtro.</FilaVacia>}
          {shown.map((t) => {
            const ficha = `/${tenant}/recursos/testimonios/${t.id}`
            const foto = t.photoUrl || youtubeThumb(t.youtubeUrl)
            return (
              <FilaFicha key={t.id} href={ficha}>
                <td className="max-w-64 p-3">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-foreground/[0.06] text-xs font-medium text-muted-foreground">
                      {foto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={foto} alt="" className="h-full w-full object-cover" />
                      ) : (
                        t.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <Persona
                      href={ficha}
                      nombre={t.name}
                      detalle={
                        [t.kind === 'cliente' && 'Cliente', t.avatar, t.sector].filter(Boolean).join(' · ') || undefined
                      }
                    />
                  </div>
                </td>
                <td className="max-w-56 p-3">
                  <p className={cn('line-clamp-2', t.cifra ? 'font-medium' : 'text-muted-foreground')}>
                    {t.cifra || (t.hasRevenue ? '—' : 'Sin cifras')}
                  </p>
                </td>
                <td className="max-w-80 p-3 text-xs text-muted-foreground">
                  {t.puntoA && <p className="line-clamp-1">Antes: {t.puntoA}</p>}
                  {t.puntoB && <p className="line-clamp-1 text-foreground">Ahora: {t.puntoB}</p>}
                  {!t.puntoA && !t.puntoB && '—'}
                </td>
                <td className="p-3">
                  {editing === t.id ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={draftUrl}
                        onChange={(e) => setDraftUrl(e.target.value)}
                        placeholder="https://youtu.be/…"
                        aria-label={`Enlace del vídeo de ${t.name}`}
                        className="h-8 w-44 text-xs"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void saveUrl(t.id)
                          if (e.key === 'Escape') setEditing(null)
                        }}
                      />
                      <Button size="sm" onClick={() => void saveUrl(t.id)} disabled={saving}>
                        Guardar
                      </Button>
                    </div>
                  ) : t.youtubeUrl ? (
                    <Button asChild size="sm" variant="outline">
                      <a href={t.youtubeUrl} target="_blank" rel="noopener noreferrer">
                        <PlayCircle /> Ver
                      </a>
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">Falta el vídeo</span>
                  )}
                </td>
                <td className="p-3">
                  <div className="flex items-center justify-end gap-2">
                    {!t.consent && <Estado tono="ambar">Sin permiso verificado</Estado>}
                    <MenuFila
                      etiqueta={`Acciones de ${t.name}`}
                      acciones={[
                        {
                          texto: 'Copiar la historia',
                          onClick: () => void copy(testimonioPitch(t), 'Historia copiada'),
                        },
                        !!t.youtubeUrl && {
                          texto: 'Copiar el enlace del vídeo',
                          onClick: () => void copy(t.youtubeUrl!, 'Enlace copiado'),
                        },
                        canWrite && {
                          texto: t.youtubeUrl ? 'Cambiar el vídeo' : 'Añadir el vídeo',
                          onClick: () => editar(t),
                        },
                      ]}
                    />
                  </div>
                </td>
              </FilaFicha>
            )
          })}
        </Tabla>
      )}

      <NuevoTestimonioDialog open={nuevoOpen} onOpenChange={setNuevoOpen} onCreated={load} />
    </div>
  )
}
