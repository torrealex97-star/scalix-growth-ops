'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ClipboardList, Download, Loader2, Plus, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla, type Tono } from '@/components/cobros/tabla'
import { BarraPct } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'

interface Row {
  id: string
  slug: string
  name: string
  category: string
  audience: string
  status: 'draft' | 'published' | 'archived'
  responses: number
  sessions: number
  updated_at: string
}

const STATUS: Record<Row['status'], { label: string; tono: Tono }> = {
  published: { label: 'Publicado', tono: 'verde' },
  draft: { label: 'Borrador', tono: 'ambar' },
  archived: { label: 'Archivado', tono: 'gris' },
}
const AUDIENCE: Record<string, string> = {
  captacion: 'Captación',
  cualificacion: 'Cualificación',
  empleados: 'Empleados',
  alumnos: 'Alumnos y clientes',
}

export default function FormulariosPage() {
  const tenant = useTenant()
  const router = useRouter()
  const api = `/api/${tenant}/evergreen/forms`
  const [rows, setRows] = useState<Row[] | null>(null)
  const [canWrite, setCanWrite] = useState(false)
  const [canDelete, setCanDelete] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [estado, setEstado] = useState<'todos' | Row['status']>('todos')

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const r = await fetch(api, { signal })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudieron cargar los formularios')
        setRows(j.forms)
        setCanWrite(!!j.canWrite)
        setCanDelete(!!j.canDelete)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message)
      }
    },
    [api]
  )
  useEffect(() => {
    const ctl = new AbortController()
    void load(ctl.signal)
    return () => ctl.abort()
  }, [load])

  const create = async () => {
    setCreating(true)
    const r = await fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    const j = await r.json().catch(() => ({}))
    setCreating(false)
    if (!r.ok) return toast.error(j.error || 'No se pudo crear')
    router.push(`/${tenant}/marketing/formularios/${j.id}/constructor`)
  }
  const archive = async (id: string, status: 'archived' | 'draft') => {
    const r = await fetch(`${api}/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    if (!r.ok) return toast.error('No se pudo actualizar')
    void load()
  }
  const duplicate = async (id: string) => {
    const r = await fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cloneFrom: id }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return toast.error(j.error || 'No se pudo duplicar')
    toast.success('Duplicado como borrador')
    router.push(`/${tenant}/marketing/formularios/${j.id}/constructor`)
  }
  const remove = async (f: Row) => {
    if (
      !window.confirm(
        `¿Eliminar «${f.name}» y TODAS sus respuestas? Esta acción no se puede deshacer. Si solo quieres ocultarlo, archívalo.`
      )
    )
      return
    const r = await fetch(`${api}/${f.id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error('No se pudo eliminar')
    toast.success('Formulario eliminado')
    void load()
  }
  const copyLink = async (slug: string) => {
    await navigator.clipboard.writeText(`${window.location.origin}/${tenant}/f/${slug}`)
    toast.success('Enlace copiado')
  }

  const cuenta = (e: Row['status']) => rows?.filter((f) => f.status === e).length ?? 0
  const vistas = rows?.filter((f) => estado === 'todos' || f.status === estado) ?? []
  const base = `/${tenant}/marketing/formularios`
  const opcion =
    'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-50'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Formularios</h1>
          <p className="mt-1 text-sm text-muted-foreground">Cuál se termina y cuál se abandona.</p>
        </div>
        {canWrite && (
          <Popover>
            <PopoverTrigger asChild>
              <Button disabled={creating}>
                {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                Nuevo formulario
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1">
              <button type="button" onClick={create} disabled={creating} className={opcion}>
                <Plus className="h-4 w-4" /> En blanco
              </button>
              <Link href={`${base}/plantillas`} className={opcion}>
                <ClipboardList className="h-4 w-4" /> Desde plantilla
              </Link>
              <Link href={`${base}/crear-ia`} className={opcion}>
                <Sparkles className="h-4 w-4" /> Crear con IA
              </Link>
              <Link href={`${base}/importar`} className={opcion}>
                <Download className="h-4 w-4" /> Importar
              </Link>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {!rows && !error && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </div>
      )}
      {rows && rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-10 text-center">
          <ClipboardList className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-medium text-foreground">Aún no hay formularios</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Empieza con una plantilla, descríbeselo a la IA o impórtalo de Typeform, Calendly o GoHighLevel.
          </p>
          <Link
            href={`${base}/plantillas`}
            className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Ver plantillas
          </Link>
        </div>
      )}
      {rows && rows.length > 0 && (
        <>
          <Chips
            etiqueta="Estado del formulario"
            valor={estado}
            onCambio={setEstado}
            opciones={[
              { key: 'todos', label: 'Todos', n: rows.length },
              { key: 'published', label: 'Publicados', n: cuenta('published') },
              { key: 'draft', label: 'Borradores', n: cuenta('draft') },
              { key: 'archived', label: 'Archivados', n: cuenta('archived') },
            ]}
          />
          <Tabla
            columnas={['Formulario', 'Lo abren', 'Lo terminan', 'De cada 100, terminan', 'Estado', '']}
            minimo="min-w-[760px]"
          >
            {vistas.length === 0 && <FilaVacia columnas={6}>Ninguno en este estado.</FilaVacia>}
            {vistas.map((f) => {
              // Una respuesta importada puede no tener apertura registrada: nunca se pasa de 100.
              const terminan = f.sessions > 0 ? Math.min(100, (f.responses / f.sessions) * 100) : null
              const ficha = `${base}/${f.id}/constructor`
              return (
                <FilaFicha key={f.id} href={ficha}>
                  <td className="p-3">
                    <Persona href={ficha} nombre={f.name} detalle={AUDIENCE[f.audience] ?? f.audience} />
                  </td>
                  <td className="p-3 tabular-nums">{f.sessions > 0 ? formatNumber(f.sessions) : '—'}</td>
                  <td className="p-3 tabular-nums">
                    {f.responses > 0 || f.sessions > 0 ? formatNumber(f.responses) : '—'}
                  </td>
                  <td className="p-3">{terminan === null ? '—' : <BarraPct valor={terminan} />}</td>
                  <td className="p-3">
                    <Estado tono={STATUS[f.status].tono}>{STATUS[f.status].label}</Estado>
                  </td>
                  <td className="p-3 text-right">
                    <MenuFila
                      etiqueta={`Acciones de ${f.name}`}
                      acciones={[
                        { texto: 'Ver respuestas', href: `${base}/${f.id}/respuestas` },
                        f.status === 'published' && { texto: 'Copiar enlace', onClick: () => void copyLink(f.slug) },
                        f.status === 'published' && {
                          texto: 'Abrir formulario',
                          onClick: () => window.open(`/${tenant}/f/${f.slug}`, '_blank', 'noopener'),
                        },
                        canWrite && { texto: 'Duplicar', onClick: () => void duplicate(f.id) },
                        canWrite && {
                          texto: f.status === 'archived' ? 'Restaurar' : 'Archivar',
                          onClick: () => void archive(f.id, f.status === 'archived' ? 'draft' : 'archived'),
                        },
                        canDelete && { texto: 'Eliminar', peligro: true, onClick: () => void remove(f) },
                      ]}
                    />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}
    </div>
  )
}
