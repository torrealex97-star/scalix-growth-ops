'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { activeUserNamesQuery } from '@/lib/users'
import {
  Clapperboard,
  Lightbulb,
  Plus,
  ExternalLink,
  LayoutGrid,
  Table2,
  Maximize2,
  SlidersHorizontal,
  Users,
  ArrowDownUp,
  Check,
  TrendingUp,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { toast } from 'sonner'
import Link from 'next/link'
import { testimonioPitch, type Testimonio } from '@/lib/testimonios-shared'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'
import { ExternalThumbnail } from '@/components/social/ExternalThumbnail'
import { ESTADOS_PIEZA, TIPOS_PIEZA } from '@/lib/content/catalogo'
import {
  pasoActual,
  pasosDePieza,
  segundosDeGuion,
  type ClavePaso,
  type PasoPieza,
  DE_VIDEO,
} from '@/lib/content/pasos'
import {
  componerGuion,
  partesDeReferencia,
  queFalta,
  rendimientoPropio,
  tituloDeGuion,
  type Falta,
  type ReelPropio,
} from '@/lib/content/piezas'
import { soloGancho } from '@/lib/content/hooks'
import { LeerGuion } from '@/components/content/LeerGuion'
import { PublicarPieza } from '@/components/content/PublicarPieza'
import { VideoDePieza } from '@/components/content/VideoDePieza'
import { redesDe, textoDeGuion } from '@/lib/content/publicar'
import { useMostrarMas } from '@/lib/hooks/useMostrarMas'
import { TablaLista } from '@/components/ui/tabla-movil'

const STATUSES = ESTADOS_PIEZA
const TYPES = TIPOS_PIEZA
const STATUS_COLORS: Record<string, string> = {
  idea: 'bg-muted/60 text-foreground',
  guionizado: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
  grabado: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  editando: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/30',
  editado: 'bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-500/30',
  publicado: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
}

// Columnas conmutables de la tabla (# y Reel/Idea van siempre). El orden aquí
// también es el orden del selector de columnas.
type ColKey =
  | 'editor'
  | 'solution_explanation'
  | 'solution_link'
  | 'reference_reel_url'
  | 'reference_transcript'
  | 'our_reel_url'
  | 'script'
  | 'testimonio'
  | 'status'
  | 'price'
  | 'publish_date'
  | 'created_at'
const COLUMNS: { key: ColKey; label: string }[] = [
  { key: 'editor', label: 'Editor' },
  { key: 'solution_explanation', label: 'Explicación solución' },
  { key: 'solution_link', label: 'Link solución' },
  { key: 'reference_reel_url', label: 'Reel referencia' },
  { key: 'reference_transcript', label: 'Transcripción ref.' },
  { key: 'our_reel_url', label: 'Nuestro reel' },
  { key: 'script', label: 'Guion' },
  { key: 'testimonio', label: 'Testimonio' },
  { key: 'status', label: 'Estado' },
  { key: 'price', label: 'Precio' },
  { key: 'publish_date', label: 'Fecha' },
  { key: 'created_at', label: 'Añadido' },
]
const COLS_STORAGE_KEY = 'iaw_content_cols'
const SORT_STORAGE_KEY = 'iaw_content_sort'
const defaultCols = (): Record<ColKey, boolean> =>
  Object.fromEntries(COLUMNS.map((c) => [c.key, true])) as Record<ColKey, boolean>

// Orden de la lista. Por defecto por fecha de inclusión (las nuevas arriba): así una pieza NO se
// mueve de sitio al cambiarle el estado, que es lo que despistaba al editor. El orden por pipeline
// sigue disponible para quien quiera ver el flujo idea → publicado.
type SortKey = 'created_desc' | 'created_asc' | 'pipeline' | 'publish_asc' | 'title_asc' | 'manual'
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'created_desc', label: 'Añadido: nuevo primero' },
  { value: 'created_asc', label: 'Añadido: antiguo primero' },
  { value: 'pipeline', label: 'Fase del pipeline' },
  { value: 'publish_asc', label: 'Fecha de publicación' },
  { value: 'title_asc', label: 'Título (A-Z)' },
  { value: 'manual', label: 'Manual (arrastrar con flechas)' },
]

// Los textos largos (guion y transcripción) NO viajan en la lista: aquí solo se sabe si existen y se piden al
// abrir la pieza. Con cientos de piezas eran casi todo el peso de la pantalla.
const COLUMNAS_LISTA =
  'id, title, content_type, status, link_url, publish_date, assigned_to, notes, solution_explanation, solution_link, reference_reel_url, our_reel_url, testimonio_id, price, sort_order, created_at, assignee:assigned_to(full_name)'
const PAGINA_BD = 1000

const TONO_FALTA: Record<Falta['tono'], string> = {
  pendiente: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  siguiente: 'bg-brand-500/10 text-brand-700 dark:text-brand-300',
  lista: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  curso: 'bg-orange-500/15 text-orange-800 dark:text-orange-300',
}
const FASE_BORDE: Record<string, string> = {
  idea: 'border-t-muted-foreground/50',
  guionizado: 'border-t-sky-500',
  grabado: 'border-t-amber-500',
  editando: 'border-t-orange-500',
  editado: 'border-t-brand-500',
  publicado: 'border-t-emerald-500',
}

type Content = {
  id: string
  title: string
  content_type: string
  status: string
  link_url: string | null
  publish_date: string | null
  assigned_to: string | null
  notes: string | null
  solution_explanation: string | null
  solution_link: string | null
  reference_reel_url: string | null
  reference_transcript?: string | null
  our_reel_url: string | null
  script?: string | null
  tiene_guion: boolean
  tiene_transcripcion: boolean
  testimonio_id: string | null
  price: number | null
  sort_order: number | null
  created_at?: string | null
  assignee?: { full_name: string } | null
}
type DbUser = { id: string; full_name: string }
type View = 'tabla' | 'kanban'

const statusIndex = (s: string) => {
  const i = STATUSES.findIndex((x) => x.value === s)
  return i === -1 ? 99 : i
}

export default function ContentPage() {
  const tenantId = useTenantId()
  const tenant = useTenant()
  const sesion = useSesion()
  const [items, setItems] = useState<Content[]>([])
  const [users, setUsers] = useState<DbUser[]>([])
  const [reels, setReels] = useState<ReelPropio[]>([])
  const [errorCarga, setErrorCarga] = useState(false)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>('tabla')
  const [showNew, setShowNew] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [nc, setNc] = useState({
    title: '',
    content_type: 'reel',
    link_url: '',
    publish_date: '',
    assigned_to: '',
    notes: '',
  })
  const [myId, setMyId] = useState<string | null>(null)
  const [myRole, setMyRole] = useState('')
  // Filtro por editor: '' = todos, 'none' = sin asignar, o el id del usuario.
  const [editorFilter, setEditorFilter] = useState<string>('')
  // Filtros de estado y tipo ('' = todos) + orden elegido (persistido).
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [sort, setSort] = useState<SortKey>('created_desc')
  // Visibilidad de columnas (persistida en localStorage) + popover.
  const [cols, setCols] = useState<Record<ColKey, boolean>>(defaultCols)
  const [showCols, setShowCols] = useState(false)
  const [testimonios, setTestimonios] = useState<Testimonio[]>([])

  const load = async () => {
    const supabase = createClient()
    // PostgREST corta en 1.000 filas: se pide por páginas para que los totales por fase y por mes sean reales.
    const porPaginas = async <T,>(pedir: (desde: number) => PromiseLike<{ data: unknown; error: unknown }>) => {
      const filas: T[] = []
      for (let desde = 0; ; desde += PAGINA_BD) {
        const { data, error } = await pedir(desde)
        if (error) throw error
        const pagina = (data as T[]) || []
        filas.push(...pagina)
        if (pagina.length < PAGINA_BD) return filas
      }
    }
    const idsCon = async (columna: 'script' | 'reference_transcript') =>
      new Set(
        (
          await porPaginas<{ id: string }>((desde) =>
            supabase
              .from('content_items')
              .select('id')
              .eq('tenant_id', tenantId)
              .not(columna, 'is', null)
              .neq(columna, '')
              .order('id')
              .range(desde, desde + PAGINA_BD - 1)
          )
        ).map((p) => p.id)
      )
    try {
      const [piezas, conGuion, conTranscripcion, uRes] = await Promise.all([
        porPaginas<Content>((desde) =>
          supabase
            .from('content_items')
            .select(COLUMNAS_LISTA)
            .eq('tenant_id', tenantId)
            .order('created_at', { ascending: false })
            .order('id')
            .range(desde, desde + PAGINA_BD - 1)
        ),
        idsCon('script'),
        idsCon('reference_transcript'),
        activeUserNamesQuery(supabase, tenantId),
      ])
      setItems(
        piezas.map((p) => ({ ...p, tiene_guion: conGuion.has(p.id), tiene_transcripcion: conTranscripcion.has(p.id) }))
      )
      setUsers((uRes.data as DbUser[]) || [])
      setErrorCarga(false)
      // El rendimiento solo se pide si hay algo publicado con enlace.
      if (piezas.some((p) => p.our_reel_url)) {
        const { data: reels, error } = await supabase
          .from('ig_media')
          .select('permalink, views')
          .eq('tenant_id', tenantId)
          .order('published_at', { ascending: false })
          .limit(500)
        if (!error) setReels((reels as ReelPropio[]) || [])
      }
    } catch {
      setErrorCarga(true)
    }
    setLoading(false)
    if (sesion) {
      setMyId(sesion.userId)
      setMyRole(sesion.rol ?? '')
    }
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion])
  // Enlace directo a una pieza («Ya en Contenido» lleva aquí con ?pieza=).
  useEffect(() => {
    setDetailId(new URLSearchParams(window.location.search).get('pieza'))
  }, [])
  const cerrarDetalle = () => {
    setDetailId(null)
    const url = new URL(window.location.href)
    if (url.searchParams.has('pieza')) {
      url.searchParams.delete('pieza')
      window.history.replaceState(null, '', url)
    }
  }
  // Catálogo de casos de éxito, para marcar qué testimonio lleva cada pieza.
  useEffect(() => {
    fetch(`/api/${tenant}/evergreen/testimonios`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setTestimonios((j.testimonios || []).filter((t: Testimonio) => t.active)))
      .catch(() => {})
  }, [tenant])

  // Recupera la configuración de columnas y el orden guardados.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLS_STORAGE_KEY)
      if (raw) setCols((prev) => ({ ...prev, ...JSON.parse(raw) }))
      const s = localStorage.getItem(SORT_STORAGE_KEY)
      if (s && SORTS.some((x) => x.value === s)) setSort(s as SortKey)
    } catch {
      /* noop */
    }
  }, [])
  const changeSort = (s: SortKey) => {
    setSort(s)
    try {
      localStorage.setItem(SORT_STORAGE_KEY, s)
    } catch {
      /* noop */
    }
  }
  const toggleCol = (k: ColKey) =>
    setCols((prev) => {
      const next = { ...prev, [k]: !prev[k] }
      try {
        localStorage.setItem(COLS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* noop */
      }
      return next
    })

  // Orden para ambas vistas, según lo elegido en la barra. El desempate siempre es la fecha de
  // inclusión (más reciente primero) para que la lista sea estable entre recargas.
  const sorted = useMemo(() => {
    const byCreated = (a: Content, b: Content) => (b.created_at || '').localeCompare(a.created_at || '')
    return [...items].sort((a, b) => {
      if (sort === 'manual') return (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || byCreated(a, b)
      if (sort === 'created_desc') return byCreated(a, b)
      if (sort === 'created_asc') return (a.created_at || '').localeCompare(b.created_at || '')
      if (sort === 'title_asc') return (a.title || '').localeCompare(b.title || '', 'es') || byCreated(a, b)
      if (sort === 'publish_asc') {
        const ad = a.publish_date || '9999-12-31',
          bd = b.publish_date || '9999-12-31'
        if (ad !== bd) return ad < bd ? -1 : 1
        return byCreated(a, b)
      }
      // 'pipeline': fase → fecha prevista → más reciente.
      const s = statusIndex(a.status) - statusIndex(b.status)
      if (s) return s
      const ad = a.publish_date || '9999-12-31',
        bd = b.publish_date || '9999-12-31'
      if (ad !== bd) return ad < bd ? -1 : 1
      return byCreated(a, b)
    })
  }, [items, sort])

  // Editor y formato primero: las cantidades por fase cuentan lo mismo que se ve al pulsar en ellas.
  const sinFase = useMemo(() => {
    return sorted.filter((c) => {
      if (editorFilter === 'none' ? !!c.assigned_to : editorFilter && c.assigned_to !== editorFilter) return false
      if (typeFilter && c.content_type !== typeFilter) return false
      return true
    })
  }, [sorted, editorFilter, typeFilter])
  const filtered = useMemo(
    () => (statusFilter ? sinFase.filter((c) => c.status === statusFilter) : sinFase),
    [sinFase, statusFilter]
  )
  const { visibles, restantes, mostrarMas } = useMostrarMas(
    filtered,
    `${editorFilter}|${statusFilter}|${typeFilter}|${sort}`
  )

  // Edición inline: actualización optimista + persistencia.
  const patch = (id: string, field: keyof Content, value: string | number | null) => {
    setItems((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c
        const next = { ...c, [field]: value }
        if (field === 'script') next.tiene_guion = !!value
        if (field === 'reference_transcript') next.tiene_transcripcion = !!value
        // Mantén el nombre del editor sincronizado al reasignar (para el orden/filtro/kanban).
        if (field === 'assigned_to')
          next.assignee = value ? { full_name: users.find((u) => u.id === value)?.full_name || '' } : null
        return next
      })
    )
  }
  const persist = async (id: string, field: keyof Content, value: string | number | null) => {
    const supabase = createClient()
    const { error } = await supabase
      .from('content_items')
      .update({ [field]: value })
      .eq('id', id)
    if (error) toast.error('No se pudo guardar', { description: error.message })
  }

  // Reordena manualmente: intercambia sort_order con el vecino visible (arriba/abajo) y persiste
  // ambos. Solo tiene sentido con el orden "Manual" seleccionado.
  const moveItem = async (id: string, direction: 'up' | 'down') => {
    const idx = filtered.findIndex((c) => c.id === id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (idx === -1 || swapIdx < 0 || swapIdx >= filtered.length) return
    const a = filtered[idx],
      b = filtered[swapIdx]
    const aOrder = a.sort_order ?? idx,
      bOrder = b.sort_order ?? swapIdx
    setItems((prev) =>
      prev.map((c) => {
        if (c.id === a.id) return { ...c, sort_order: bOrder }
        if (c.id === b.id) return { ...c, sort_order: aOrder }
        return c
      })
    )
    const supabase = createClient()
    const [r1, r2] = await Promise.all([
      supabase.from('content_items').update({ sort_order: bOrder }).eq('id', a.id),
      supabase.from('content_items').update({ sort_order: aOrder }).eq('id', b.id),
    ])
    if (r1.error || r2.error)
      toast.error('No se pudo reordenar', { description: r1.error?.message || r2.error?.message })
  }

  const create = async () => {
    if (!nc.title.trim()) {
      toast.error('Pon un título')
      return
    }
    const supabase = createClient()
    // Un editor solo puede crear RLS-mente piezas asignadas a sí mismo (content_editor_insert,
    // v60): si dejaba "Editor" sin elegir o elegía a otra persona, el insert lo rechazaba la
    // base de datos y la pieza no llegaba a la tabla.
    const assignedTo = myRole === 'editor' ? myId : nc.assigned_to || null
    const { error } = await supabase.from('content_items').insert({
      tenant_id: tenantId,
      title: nc.title.trim(),
      content_type: nc.content_type,
      link_url: nc.link_url || null,
      publish_date: nc.publish_date || null,
      assigned_to: assignedTo,
      notes: nc.notes || null,
      status: 'idea',
      created_by: sesion?.userId ?? null,
    })
    if (error) {
      toast.error('Error al crear', { description: error.message })
      return
    }
    toast.success('Pieza creada')
    setShowNew(false)
    setNc({ title: '', content_type: 'reel', link_url: '', publish_date: '', assigned_to: '', notes: '' })
    load()
  }

  const detailItem = detailId ? items.find((c) => c.id === detailId) || null : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Clapperboard className="w-6 h-6 text-brand-400" /> Contenido
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Pipeline editorial — idea → guionizado → grabado → editando → editado → publicado
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/${tenant}/marketing/ideas`}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <Lightbulb className="h-4 w-4" /> Ideas
          </Link>
          <div className="flex rounded-lg border border-border overflow-hidden">
            <button
              onClick={() => setView('tabla')}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm ${view === 'tabla' ? 'bg-brand-600 text-white' : 'bg-card text-muted-foreground hover:text-foreground'}`}
            >
              <Table2 className="w-4 h-4" /> Tabla
            </button>
            <button
              onClick={() => setView('kanban')}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm ${view === 'kanban' ? 'bg-brand-600 text-white' : 'bg-card text-muted-foreground hover:text-foreground'}`}
            >
              <LayoutGrid className="w-4 h-4" /> Kanban
            </button>
          </div>
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-2 whitespace-nowrap px-3 py-2 rounded-lg text-sm bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="w-4 h-4" /> Nueva pieza
          </button>
        </div>
      </div>

      {!loading && !errorCarga && (
        <div className="grid grid-cols-3 gap-2 xl:grid-cols-6" role="group" aria-label="Piezas por fase">
          {STATUSES.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => setStatusFilter((f) => (f === s.value ? '' : s.value))}
              aria-pressed={statusFilter === s.value}
              className={cn(
                'dashboard-card border-t-[3px] px-3 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-4',
                FASE_BORDE[s.value],
                statusFilter === s.value && 'bg-muted/60 ring-1 ring-brand-500'
              )}
            >
              <span className="block truncate text-xs text-muted-foreground">{s.label}</span>
              <span className="text-xl font-semibold tabular-nums text-foreground">
                {formatNumber(sinFase.filter((c) => c.status === s.value).length)}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Barra de filtros / vistas */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <Users className="w-4 h-4" />
          <select
            value={editorFilter}
            onChange={(e) => setEditorFilter(e.target.value)}
            className="text-sm rounded-lg border border-border bg-card text-foreground px-3 py-2 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500"
          >
            <option value="">Todos los editores</option>
            <option value="none">Sin asignar</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
        </div>

        {/* Estado y tipo: para aislar "solo ideas", "solo grabados", etc. */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-sm rounded-lg border border-border bg-card text-foreground px-3 py-2 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500"
        >
          <option value="">Todos los estados</option>
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="text-sm rounded-lg border border-border bg-card text-foreground px-3 py-2 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500"
        >
          <option value="">Todos los formatos</option>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        {/* Orden: por defecto por fecha de inclusión, para que nada salte al cambiar de estado. */}
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <ArrowDownUp className="w-4 h-4" />
          <select
            value={sort}
            onChange={(e) => changeSort(e.target.value as SortKey)}
            title="Con el orden por fase, una pieza cambia de sitio al cambiarle el estado"
            className="text-sm rounded-lg border border-border bg-card text-foreground px-3 py-2 focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500"
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {(statusFilter || typeFilter || editorFilter) && (
          <button
            onClick={() => {
              setStatusFilter('')
              setTypeFilter('')
              setEditorFilter('')
            }}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            Limpiar filtros
          </button>
        )}

        {view === 'tabla' && (
          <div className="relative">
            <button
              onClick={() => setShowCols((s) => !s)}
              className="flex items-center gap-1.5 text-sm rounded-lg border border-border bg-card text-foreground px-3 py-2 hover:bg-card/70"
            >
              <SlidersHorizontal className="w-4 h-4" /> Columnas
              <span className="text-xs text-muted-foreground">
                ({COLUMNS.filter((c) => cols[c.key]).length}/{COLUMNS.length})
              </span>
            </button>
            {showCols && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShowCols(false)} />
                <div className="absolute left-0 mt-2 z-40 w-56 dashboard-card p-2 shadow-xl">
                  <p className="text-2xs uppercase tracking-wider text-muted-foreground px-2 py-1">Mostrar columnas</p>
                  {COLUMNS.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm text-foreground"
                    >
                      <input
                        type="checkbox"
                        checked={!!cols[col.key]}
                        onChange={() => toggleCol(col.key)}
                        className="accent-brand-500"
                      />
                      {col.label}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <span className="text-xs text-muted-foreground ml-auto">
          {filtered.length} pieza{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {loading ? (
        <Skeleton className="h-64" />
      ) : errorCarga ? (
        <div role="alert" className="dashboard-card flex flex-wrap items-center gap-3 p-5 text-sm">
          No se pudieron cargar las piezas.
          <button
            onClick={() => void load()}
            className="font-semibold text-brand-600 hover:underline dark:text-brand-300"
          >
            Reintentar
          </button>
        </div>
      ) : view === 'kanban' ? (
        <KanbanView reels={reels} items={filtered} users={users} patch={patch} persist={persist} onOpen={setDetailId} />
      ) : (
        <>
          <TableView
            items={visibles}
            total={filtered.length}
            hayFiltros={!!(editorFilter || statusFilter || typeFilter)}
            reels={reels}
            users={users}
            cols={cols}
            testimonios={testimonios}
            patch={patch}
            persist={persist}
            onOpen={setDetailId}
            onMove={sort === 'manual' ? moveItem : undefined}
          />
          {restantes > 0 && (
            <button
              onClick={mostrarMas}
              className="w-full rounded-lg border border-border py-2.5 text-sm font-medium hover:bg-muted"
            >
              Mostrar más ({formatNumber(restantes)})
            </button>
          )}
          {cols.price && <MonthlyPriceSummary items={filtered} />}
        </>
      )}

      {/* Tarjeta de detalle: leer/editar TODO el reel */}
      {detailItem && (
        <DetailCard
          key={detailItem.id}
          reels={reels}
          item={detailItem}
          users={users}
          testimonios={testimonios}
          patch={patch}
          persist={persist}
          onClose={cerrarDetalle}
        />
      )}

      <Dialog open={showNew} onOpenChange={(o) => !o && setShowNew(false)}>
        <DialogContent className="w-full max-w-md gap-3 p-5">
          <DialogHeader>
            <DialogTitle className="text-foreground font-semibold">Nueva pieza de contenido</DialogTitle>
          </DialogHeader>
          <input
            value={nc.title}
            onChange={(e) => setNc({ ...nc, title: e.target.value })}
            placeholder="Título"
            className={cls}
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={nc.content_type}
              onChange={(e) => setNc({ ...nc, content_type: e.target.value })}
              className={cls}
            >
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={nc.publish_date}
              onChange={(e) => setNc({ ...nc, publish_date: e.target.value })}
              className={cls}
            />
          </div>
          <input
            value={nc.link_url}
            onChange={(e) => setNc({ ...nc, link_url: e.target.value })}
            placeholder="Enlace (Drive, etc.)"
            className={cls}
          />
          {myRole === 'editor' ? (
            <p className="text-xs text-muted-foreground">
              Se te asignará a ti la pieza ({users.find((u) => u.id === myId)?.full_name || 'tú'}).
            </p>
          ) : (
            <select
              value={nc.assigned_to}
              onChange={(e) => setNc({ ...nc, assigned_to: e.target.value })}
              className={cls}
            >
              <option value="">— asignar editor —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          )}
          <textarea
            value={nc.notes}
            onChange={(e) => setNc({ ...nc, notes: e.target.value })}
            rows={2}
            placeholder="Notas"
            className={cls}
          />
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setShowNew(false)} className="px-3 py-2 text-sm text-muted-foreground">
              Cancelar
            </button>
            <button onClick={create} className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg">
              Crear
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Lo que falta para avanzar o, si está publicado en la cuenta conectada, cómo ha funcionado. */
function SiguientePaso({ pieza, reels }: { pieza: Content; reels: ReelPropio[] }) {
  const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
  const falta = queFalta(pieza)
  if (falta)
    return (
      <span className={cn(base, TONO_FALTA[falta.tono])}>
        {falta.tono === 'lista' && <Check className="h-3 w-3" />}
        {falta.texto}
      </span>
    )
  const r = pieza.status === 'publicado' ? rendimientoPropio(pieza.our_reel_url, reels) : null
  if (!r) return <span className="text-xs text-muted-foreground">Sin datos de rendimiento</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {r.multiplo != null && (
        <span
          title="Comparado con la mediana de visualizaciones de tu cuenta"
          className={cn(base, r.multiplo >= 1 ? TONO_FALTA.lista : 'bg-muted text-muted-foreground')}
        >
          {r.multiplo >= 1 && <TrendingUp className="h-3 w-3" />}
          {formatNumber(r.multiplo, { maximumFractionDigits: 1 })}× lo normal
        </span>
      )}
      {formatNumber(r.views, { notation: 'compact', maximumFractionDigits: 1 })} visualizaciones
    </span>
  )
}

type EditProps = {
  items: Content[]
  reels: ReelPropio[]
  users: DbUser[]
  patch: (id: string, field: keyof Content, value: string | number | null) => void
  persist: (id: string, field: keyof Content, value: string | number | null) => void
  onOpen: (id: string) => void
}

// Suma el precio de las piezas por mes (fecha de publicación si existe, si no fecha de alta), para
// llevar el pago a editores por pieza. Se agrupa de más reciente a más antiguo.
function MonthlyPriceSummary({ items }: { items: Content[] }) {
  const byMonth = useMemo(() => {
    const map = new Map<string, number>()
    for (const c of items) {
      if (typeof c.price !== 'number' || !c.price) continue
      const date = c.publish_date || c.created_at || ''
      const month = date.slice(0, 7) // YYYY-MM
      if (!month) continue
      map.set(month, (map.get(month) || 0) + c.price)
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]))
  }, [items])

  if (byMonth.length === 0) return null
  return (
    <div className="dashboard-card bg-card/50 p-4">
      <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
        Total por mes (precio de las piezas)
      </p>
      <div className="flex flex-wrap gap-3">
        {byMonth.map(([month, total]) => (
          <div key={month} className="rounded-lg border border-border px-3 py-2 min-w-[110px]">
            <p className="text-2xs text-muted-foreground">{month}</p>
            <p className="text-sm font-semibold text-foreground">{formatCurrency(total)}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Vista tabla ───────────────────────────────────────────────────────────────
/** Con el tablero vacío: por dónde se empieza. */
function PrimeraPieza() {
  const tenant = useTenant()
  const vias = [
    ['/videos-cortos/hooks', 'Tengo un tema', 'Pide 5 hooks y elige uno'],
    ['/instagram/radar', 'Vi algo que funciona', 'Haz tu versión de una referencia'],
    ['/videos-cortos', 'Repetir lo mío', 'Parte de tus mejores reels'],
  ]
  return (
    <div className="mx-auto max-w-md space-y-3 text-left">
      <p className="text-center text-sm font-medium text-foreground">Crea tu primera pieza</p>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {vias.map(([href, titulo, detalle]) => (
          <li key={href}>
            <Link
              href={`/${tenant}${href}`}
              className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted"
            >
              <span className="text-sm font-medium text-foreground">{titulo}</span>
              <span className="text-right text-xs text-muted-foreground">{detalle}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function TableView({
  items,
  total,
  hayFiltros,
  reels,
  users,
  cols,
  testimonios,
  patch,
  persist,
  onOpen,
  onMove,
}: EditProps & {
  total: number
  hayFiltros: boolean
  cols: Record<ColKey, boolean>
  testimonios: Testimonio[]
  onMove?: (id: string, direction: 'up' | 'down') => void
}) {
  // Selector de testimonio: el editor ve de un vistazo qué caso lleva la pieza.
  const testimonioCell = (c: Content) => (
    <td className="px-2 py-1 align-middle min-w-[170px]">
      <select
        value={c.testimonio_id || ''}
        onChange={(e) => {
          const v = e.target.value || null
          patch(c.id, 'testimonio_id', v)
          persist(c.id, 'testimonio_id', v)
        }}
        className="w-full bg-transparent border border-transparent hover:border-border focus:border-brand-500 rounded px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500/60"
      >
        <option value="" className="bg-muted text-foreground">
          — sin testimonio —
        </option>
        {testimonios.map((t) => (
          <option key={t.id} value={t.id} className="bg-muted text-foreground">
            {t.name}
          </option>
        ))}
      </select>
    </td>
  )
  const cell = (id: string, field: keyof Content, value: string | null, placeholder: string, w = 'min-w-[160px]') => (
    <td className={`px-2 py-1 align-middle ${w}`}>
      <input
        defaultValue={value || ''}
        onBlur={(e) => {
          if ((e.target.value || null) !== value) {
            patch(id, field, e.target.value || null)
            persist(id, field, e.target.value || null)
          }
        }}
        placeholder={placeholder}
        className="w-full bg-transparent border border-transparent hover:border-border focus:border-brand-500 rounded px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500/60 truncate"
      />
    </td>
  )
  const linkCell = (id: string, field: keyof Content, value: string | null) => (
    <td className="px-2 py-1 align-middle min-w-[140px]">
      <div className="flex items-center gap-1">
        <input
          defaultValue={value || ''}
          onBlur={(e) => {
            if ((e.target.value || null) !== value) {
              patch(id, field, e.target.value || null)
              persist(id, field, e.target.value || null)
            }
          }}
          placeholder="https://…"
          className="w-full bg-transparent border border-transparent hover:border-border focus:border-brand-500 rounded px-2 py-1 text-sm text-sky-400 placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500/60 truncate"
        />
        {value && (
          <a
            href={value}
            target="_blank"
            rel="noreferrer"
            className="text-muted-foreground hover:text-sky-400 shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </td>
  )
  const readCell = (id: string, existe: boolean, texto: string) => (
    <td className="px-2 py-1 align-middle min-w-[130px]">
      <button
        onClick={() => onOpen(id)}
        className="block w-full rounded border border-transparent px-2 py-1 text-left text-sm hover:border-border"
      >
        <span className={existe ? 'text-foreground' : 'text-muted-foreground'}>{existe ? texto : 'Añadir…'}</span>
      </button>
    </td>
  )
  const priceCell = (c: Content) => (
    <td className="px-2 py-1 align-middle min-w-[100px]">
      <input
        type="number"
        step="0.01"
        min="0"
        defaultValue={c.price ?? ''}
        onBlur={(e) => {
          const v = e.target.value === '' ? null : parseFloat(e.target.value)
          if (v !== c.price) {
            patch(c.id, 'price', v)
            persist(c.id, 'price', v)
          }
        }}
        placeholder="0,00 €"
        className="w-full bg-transparent border border-transparent hover:border-border focus:border-brand-500 rounded px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500/60"
      />
    </td>
  )
  const editorCell = (c: Content) => (
    <td className="px-2 py-1 align-middle min-w-[150px]">
      <select
        value={c.assigned_to || ''}
        onChange={(e) => {
          const v = e.target.value || null
          patch(c.id, 'assigned_to', v)
          persist(c.id, 'assigned_to', v)
        }}
        className={`w-full text-xs rounded px-2 py-1 focus:outline-none ${c.assigned_to ? 'border border-brand-500/30 bg-brand-500/10 text-brand-300' : 'border border-border bg-muted text-muted-foreground'}`}
      >
        <option value="" className="bg-muted text-foreground">
          — sin asignar —
        </option>
        {users.map((u) => (
          <option key={u.id} value={u.id} className="bg-muted text-foreground">
            {u.full_name}
          </option>
        ))}
      </select>
    </td>
  )

  const colCount = 3 + COLUMNS.filter((c) => cols[c.key]).length

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <TablaLista className="w-full text-sm">
        <thead>
          <tr className="text-left text-2xs uppercase tracking-wider text-muted-foreground border-b border-border bg-card/50">
            <th className="px-3 py-2 font-semibold w-10">#</th>
            <th className="px-3 py-2 font-semibold">Reel / Idea</th>
            {cols.status && <th className="px-3 py-2 font-semibold">Estado</th>}
            <th className="px-3 py-2 font-semibold">Qué falta</th>
            {cols.editor && <th className="px-3 py-2 font-semibold">Editor</th>}
            {cols.solution_explanation && <th className="px-3 py-2 font-semibold">Explicación solución</th>}
            {cols.solution_link && <th className="px-3 py-2 font-semibold">Link solución</th>}
            {cols.reference_reel_url && <th className="px-3 py-2 font-semibold">Reel referencia</th>}
            {cols.reference_transcript && <th className="px-3 py-2 font-semibold">Transcripción ref.</th>}
            {cols.our_reel_url && <th className="px-3 py-2 font-semibold">Nuestro reel</th>}
            {cols.script && <th className="px-3 py-2 font-semibold">Guion</th>}
            {cols.testimonio && <th className="px-3 py-2 font-semibold">Testimonio</th>}
            {cols.price && <th className="px-3 py-2 font-semibold">Precio</th>}
            {cols.publish_date && <th className="px-3 py-2 font-semibold">Fecha</th>}
            {cols.created_at && <th className="px-3 py-2 font-semibold">Añadido</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((c, i) => (
            <tr key={c.id} className="border-b border-border/60 hover:bg-card/30">
              <td className="px-3 py-1 align-middle text-xs text-muted-foreground tabular-nums">
                {onMove ? (
                  <div className="flex items-center gap-1">
                    <span>{i + 1}</span>
                    <div className="flex flex-col -space-y-1">
                      <button
                        onClick={() => onMove(c.id, 'up')}
                        disabled={i === 0}
                        className="text-muted-foreground hover:text-brand-400 disabled:opacity-20"
                        title="Subir"
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onMove(c.id, 'down')}
                        disabled={i === total - 1}
                        className="text-muted-foreground hover:text-brand-400 disabled:opacity-20"
                        title="Bajar"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ) : (
                  i + 1
                )}
              </td>
              {/* Título prominente + botón para abrir la tarjeta completa */}
              <td className="px-2 py-1 align-middle min-w-[300px] max-w-[420px]">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onOpen(c.id)}
                    className="text-muted-foreground hover:text-brand-400 shrink-0"
                    title="Abrir tarjeta"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  {(c.our_reel_url || c.reference_reel_url) && (
                    <span className="my-1 h-11 w-9 shrink-0 overflow-hidden rounded-md bg-muted" aria-hidden="true">
                      <ExternalThumbnail
                        src={null}
                        permalink={c.our_reel_url || c.reference_reel_url}
                        className="h-full w-full object-cover"
                      />
                    </span>
                  )}
                  <input
                    defaultValue={c.title || ''}
                    onBlur={(e) => {
                      if ((e.target.value || null) !== c.title) {
                        patch(c.id, 'title', e.target.value || null)
                        persist(c.id, 'title', e.target.value || null)
                      }
                    }}
                    placeholder="(sin título)"
                    className="w-full min-w-0 bg-transparent border border-transparent hover:border-border focus:border-brand-500 rounded px-2 py-1 text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500/60 truncate"
                  />
                  <span className="text-3xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                    {TYPES.find((t) => t.value === c.content_type)?.label}
                  </span>
                </div>
              </td>
              {cols.status && (
                <td className="px-2 py-1 align-middle">
                  <select
                    value={c.status}
                    onChange={(e) => {
                      patch(c.id, 'status', e.target.value)
                      persist(c.id, 'status', e.target.value)
                    }}
                    className={`text-xs rounded px-2 py-1 ${STATUS_COLORS[c.status] || 'border border-border bg-muted text-foreground'}`}
                  >
                    {STATUSES.map((s) => (
                      <option key={s.value} value={s.value} className="bg-muted text-foreground">
                        {s.label}
                      </option>
                    ))}
                  </select>
                </td>
              )}
              <td className="px-3 py-1 align-middle">
                <SiguientePaso pieza={c} reels={reels} />
              </td>
              {cols.editor && editorCell(c)}
              {cols.solution_explanation &&
                cell(c.id, 'solution_explanation', c.solution_explanation, 'Qué resuelve…', 'min-w-[200px]')}
              {cols.solution_link && linkCell(c.id, 'solution_link', c.solution_link)}
              {cols.reference_reel_url && linkCell(c.id, 'reference_reel_url', c.reference_reel_url)}
              {cols.reference_transcript && readCell(c.id, c.tiene_transcripcion, 'Ver texto')}
              {cols.our_reel_url && linkCell(c.id, 'our_reel_url', c.our_reel_url)}
              {cols.script && readCell(c.id, c.tiene_guion, 'Ver guion')}
              {cols.testimonio && testimonioCell(c)}
              {cols.price && priceCell(c)}
              {cols.publish_date && (
                <td className="px-2 py-1 align-middle">
                  <input
                    type="date"
                    defaultValue={c.publish_date || ''}
                    onBlur={(e) => {
                      patch(c.id, 'publish_date', e.target.value || null)
                      persist(c.id, 'publish_date', e.target.value || null)
                    }}
                    className="text-xs rounded border border-border bg-muted text-foreground px-2 py-1"
                  />
                </td>
              )}
              {/* Fecha de inclusión: solo lectura, es el criterio de orden por defecto. */}
              {cols.created_at && (
                <td className="px-3 py-1 align-middle text-xs text-muted-foreground whitespace-nowrap">
                  {c.created_at
                    ? new Date(c.created_at).toLocaleDateString('es-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        year: '2-digit',
                      })
                    : '—'}
                </td>
              )}
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={colCount} className="text-center text-muted-foreground py-10">
                {hayFiltros ? 'Ninguna pieza con esos filtros.' : <PrimeraPieza />}
              </td>
            </tr>
          )}
        </tbody>
      </TablaLista>
    </div>
  )
}

// ── Vista kanban ───────────────────────────────────────────────────────────────
function KanbanView({ items, reels, users, patch, persist, onOpen }: EditProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-4">
      {STATUSES.map((col) => {
        const cards = items.filter((c) => c.status === col.value)
        return (
          <div key={col.value} className="bg-card/50 border border-border rounded-lg p-3">
            <div className="flex items-center justify-between mb-3">
              <span
                className={`text-xs font-semibold px-2 py-1 rounded ${STATUS_COLORS[col.value] || 'bg-muted/60 text-foreground'}`}
              >
                {col.label}
              </span>
              <span className="text-xs text-muted-foreground">{cards.length}</span>
            </div>
            <div className="space-y-2">
              {cards.map((c) => (
                <div
                  key={c.id}
                  onClick={() => onOpen(c.id)}
                  className="group card-interactive dashboard-card p-3 space-y-2 hover:bg-card/80"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm text-foreground leading-snug group-hover:text-foreground">
                      {c.title || '(sin título)'}
                    </p>
                    <span className="text-3xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                      {TYPES.find((t) => t.value === c.content_type)?.label}
                    </span>
                  </div>
                  {c.notes && (
                    <p className="text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap">{c.notes}</p>
                  )}
                  <SiguientePaso pieza={c} reels={reels} />
                  {c.publish_date && <p className="text-xs text-muted-foreground">📅 {c.publish_date}</p>}
                  {c.our_reel_url && (
                    <a
                      onClick={(e) => e.stopPropagation()}
                      href={c.our_reel_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-brand-400 hover:text-brand-300 inline-flex items-center gap-1"
                    >
                      Nuestro reel <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {/* Editor asignado — editable en la propia tarjeta */}
                  <select
                    onClick={(e) => e.stopPropagation()}
                    value={c.assigned_to || ''}
                    onChange={(e) => {
                      const v = e.target.value || null
                      patch(c.id, 'assigned_to', v)
                      persist(c.id, 'assigned_to', v)
                    }}
                    className={`w-full text-xs rounded px-2 py-1 focus:outline-none ${c.assigned_to ? 'border border-brand-500/30 bg-brand-500/10 text-brand-300' : 'border border-border bg-muted text-muted-foreground'}`}
                  >
                    <option value="" className="bg-muted text-foreground">
                      ✎ sin asignar
                    </option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id} className="bg-muted text-foreground">
                        ✎ {u.full_name}
                      </option>
                    ))}
                  </select>
                  <select
                    onClick={(e) => e.stopPropagation()}
                    value={c.status}
                    onChange={(e) => {
                      patch(c.id, 'status', e.target.value)
                      persist(c.id, 'status', e.target.value)
                    }}
                    className={`w-full text-xs rounded px-2 py-1 ${STATUS_COLORS[c.status] || 'border border-border bg-muted text-foreground'}`}
                  >
                    {STATUSES.map((s) => (
                      <option key={s.value} value={s.value} className="bg-muted text-foreground">
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              {cards.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">—</p>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Un paso de la pieza: cerrado enseña su resumen; abierto, sus campos ────────
function PasoDePieza({
  paso,
  numero,
  resumen,
  abierto,
  onAlternar,
  children,
}: {
  paso: PasoPieza
  numero: number
  resumen: React.ReactNode
  abierto: boolean
  onAlternar: () => void
  children: React.ReactNode
}) {
  return (
    <li className="border-b border-border py-1 last:border-b-0">
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={abierto}
        aria-controls={`paso-${paso.clave}`}
        className="flex min-h-11 w-full items-start gap-3 rounded-md py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <span
          className={cn(
            'mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
            paso.estado === 'hecho' && 'bg-emerald-600 text-white',
            paso.estado === 'ahora' && 'bg-foreground text-background',
            paso.estado === 'pendiente' && 'border border-border text-muted-foreground'
          )}
        >
          {paso.estado === 'hecho' ? <Check className="h-3.5 w-3.5" aria-label="Hecho" /> : numero}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-foreground">
              {paso.titulo}
              {paso.estado === 'ahora' && <span className="sr-only"> (ahora toca este paso)</span>}
            </span>
            {paso.etiqueta && (
              <span
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
                  paso.tono ? TONO_FALTA[paso.tono] : 'bg-muted text-muted-foreground'
                )}
              >
                {paso.etiqueta}
              </span>
            )}
          </span>
          {!abierto && resumen && (
            <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{resumen}</span>
          )}
        </span>
        <ChevronDown
          className={cn('mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {abierto && (
        <div id={`paso-${paso.clave}`} className="space-y-3 pb-3 pl-9 pt-1">
          {children}
        </div>
      )}
    </li>
  )
}

// ── Tarjeta de detalle: la pieza en cinco pasos ────────────────────────────────
function DetailCard({
  item,
  reels,
  users,
  testimonios,
  patch,
  persist,
  onClose,
}: {
  item: Content
  reels: ReelPropio[]
  users: DbUser[]
  testimonios: Testimonio[]
  patch: (id: string, field: keyof Content, value: string | number | null) => void
  persist: (id: string, field: keyof Content, value: string | null) => void
  onClose: () => void
}) {
  const tenant = useTenant()
  // Guion y transcripción se piden al abrir. Hasta tenerlos no se pinta su campo: uno vacío podría guardarse
  // encima del texto real.
  const [textos, setTextos] = useState<{ script: string | null; reference_transcript: string | null } | null>(null)
  const [falloTextos, setFalloTextos] = useState(false)
  const [escribiendo, setEscribiendo] = useState(false)
  const [version, setVersion] = useState(0)
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    let vigente = true
    setFalloTextos(false)
    void createClient()
      .from('content_items')
      .select('script, reference_transcript')
      .eq('id', item.id)
      .single()
      .then(({ data, error }) => {
        if (!vigente) return
        if (error || !data) setFalloTextos(true)
        else setTextos(data)
      })
    return () => {
      vigente = false
    }
  }, [item.id, intento])
  const campoTexto = (label: string, key: 'script' | 'reference_transcript', rows: number, placeholder: string) => (
    <div>
      <label htmlFor={`pieza-${key}`} className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">
        {label}
      </label>
      {textos ? (
        <textarea
          // El guion que escribe la IA llega con el campo ya pintado: hay que volver a montarlo para que se vea.
          key={`${key}-${version}`}
          id={`pieza-${key}`}
          defaultValue={textos[key] || ''}
          onBlur={(e) => {
            const v = e.target.value || null
            if (v !== textos[key]) {
              setTextos({ ...textos, [key]: v })
              patch(item.id, key, v)
              persist(item.id, key, v)
            }
          }}
          rows={rows}
          placeholder={placeholder}
          readOnly={key === 'script' && escribiendo}
          className={cls + ' whitespace-pre-wrap'}
        />
      ) : falloTextos ? (
        <p role="alert" className="text-sm text-muted-foreground">
          No se pudo cargar el texto.{' '}
          <button onClick={() => setIntento((n) => n + 1)} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      ) : (
        <Skeleton className="h-24" />
      )}
    </div>
  )
  // Con el gancho elegido, el resto del guion se puede pedir. Si ya hay texto escrito no se ofrece: no se sustituye.
  const ganchoSolo = textos ? (textos.script?.trim() ? soloGancho(textos.script) : item.title?.trim() || null) : null
  const escribirGuion = async () => {
    if (!ganchoSolo) return
    setEscribiendo(true)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/instagram/script`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gancho: ganchoSolo, largo: item.content_type === 'video_largo' }),
      })
      const json = await r.json().catch(() => ({}))
      const guion = json.draft ? componerGuion(ganchoSolo, json.draft.script || '', json.draft.caption) : null
      if (!r.ok || !guion) throw new Error(json.error || 'Vuelve a intentarlo en un momento')
      // Se escribe solo si nadie tocó el guion mientras tanto.
      const antes = textos?.script ?? null
      const q = createClient().from('content_items').update({ script: guion }).eq('id', item.id)
      const { data, error } = await (antes === null ? q.is('script', null) : q.eq('script', antes)).select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) throw new Error('El guion ha cambiado mientras se escribía. Ciérrala y vuelve a abrirla.')
      setTextos((t) => t && { ...t, script: guion })
      setVersion((n) => n + 1)
      patch(item.id, 'script', guion)
    } catch (e) {
      toast.error('No se pudo escribir el guion', { description: e instanceof Error ? e.message : '' })
    } finally {
      setEscribiendo(false)
    }
  }
  const testimonio = item.testimonio_id ? testimonios.find((t) => t.id === item.testimonio_id) : undefined

  const field = (label: string, key: keyof Content, rows: number, placeholder: string) => (
    <div>
      <label className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">{label}</label>
      <textarea
        defaultValue={(item[key] as string) || ''}
        onBlur={(e) => {
          const v = e.target.value || null
          if (v !== item[key]) {
            patch(item.id, key, v)
            persist(item.id, key, v)
          }
        }}
        rows={rows}
        placeholder={placeholder}
        className={cls + ' whitespace-pre-wrap'}
      />
    </div>
  )
  const linkField = (label: string, key: keyof Content) => (
    <div>
      <label className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">{label}</label>
      <div className="flex items-center gap-2">
        <input
          defaultValue={(item[key] as string) || ''}
          onBlur={(e) => {
            const v = e.target.value || null
            if (v !== item[key]) {
              patch(item.id, key, v)
              persist(item.id, key, v)
            }
          }}
          placeholder="https://…"
          className={cls + ' text-sky-400'}
        />
        {item[key] && (
          <a
            href={item[key] as string}
            target="_blank"
            rel="noreferrer"
            className="text-muted-foreground hover:text-sky-400 shrink-0"
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        )}
      </div>
    </div>
  )

  const pasos = pasosDePieza(item)
  const [abiertos, setAbiertos] = useState<ReadonlySet<ClavePaso>>(() => new Set([pasoActual(item)]))
  const alternar = (clave: ClavePaso) =>
    setAbiertos((prev) => {
      const sig = new Set(prev)
      if (!sig.delete(clave)) sig.add(clave)
      return sig
    })
  const [leyendo, setLeyendo] = useState(false)
  // Con otro vídeo, lo que se iba a aprobar ya no es lo que hay: el paso «Publicar» se carga de nuevo.
  const [subidas, setSubidas] = useState(0)
  const editor = users.find((u) => u.id === item.assigned_to)?.full_name
  const gancho = partesDeReferencia(textos?.reference_transcript)[0]?.texto
  const segundos = segundosDeGuion(textos?.script)
  const fecha = item.publish_date
    ? new Date(`${item.publish_date}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
    : null
  const resumenes: Record<ClavePaso, React.ReactNode> = {
    referencia: gancho ? `«${gancho}»` : item.reference_reel_url || 'Un vídeo que ya funcionó, para partir de él.',
    guion: textos?.script
      ? `«${tituloDeGuion(textos.script, null)}»${segundos ? ` · unos ${segundos} segundos` : ''}`
      : 'Lo que se dice en la pieza.',
    video: editor ? `Lo edita ${editor}` : 'Sin editor asignado',
    publicar: item.our_reel_url || (fecha ? `Sale el ${fecha}` : 'Sin fecha de publicación'),
    resultado:
      item.status === 'publicado' && item.our_reel_url
        ? null
        : 'Cuando se publique, se compara con el resto de tus reels.',
  }
  const selectorEditor = (
    <div>
      <label className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">Editor asignado</label>
      <select
        value={item.assigned_to || ''}
        onChange={(e) => {
          const v = e.target.value || null
          patch(item.id, 'assigned_to', v)
          persist(item.id, 'assigned_to', v)
        }}
        className={cls}
      >
        <option value="">— sin asignar —</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.full_name}
          </option>
        ))}
      </select>
    </div>
  )
  const aMano = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">
          Fecha de publicación
        </label>
        <input
          type="date"
          defaultValue={item.publish_date || ''}
          onBlur={(e) => {
            const v = e.target.value || null
            if (v !== item.publish_date) {
              patch(item.id, 'publish_date', v)
              persist(item.id, 'publish_date', v)
            }
          }}
          className={cls}
        />
      </div>
      {linkField('Enlace publicado', 'our_reel_url')}
    </div>
  )
  const contenidos: Record<ClavePaso, React.ReactNode> = {
    referencia: (
      <>
        {linkField('Enlace de la referencia', 'reference_reel_url')}
        {campoTexto('Transcripción de la referencia', 'reference_transcript', 6, 'Transcripción…')}
      </>
    ),
    guion: (
      <>
        {campoTexto('Guion', 'script', 10, 'Escribe o pega el guion…')}
        {ganchoSolo && DE_VIDEO.has(item.content_type) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 basis-52 text-xs text-muted-foreground">
              La IA sigue desde «{ganchoSolo}». Repásalo: donde ponga [dato], falta algo tuyo.
            </p>
            <button
              type="button"
              onClick={() => void escribirGuion()}
              disabled={escribiendo}
              className="min-h-9 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {escribiendo ? 'Escribiendo…' : 'Escribir el resto con IA'}
            </button>
          </div>
        )}
        {segundos && !ganchoSolo && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Unos {segundos} segundos hablando a ritmo normal.</p>
            <button
              type="button"
              onClick={() => setLeyendo(true)}
              className="min-h-9 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-muted"
            >
              Leer para grabar
            </button>
          </div>
        )}
        {leyendo && textos?.script && <LeerGuion guion={textos.script} onCerrar={() => setLeyendo(false)} />}
      </>
    ),
    video: DE_VIDEO.has(item.content_type) ? (
      <VideoDePieza
        tenant={tenant}
        piezaId={item.id}
        titulo={item.title}
        alSubir={() => {
          setSubidas((n) => n + 1)
          // Subir lo grabado es decir que está grabado. Una pieza que ya iba más adelante no retrocede.
          if (statusIndex(item.status) >= statusIndex('grabado')) return
          patch(item.id, 'status', 'grabado')
          persist(item.id, 'status', 'grabado')
        }}
        alTerminar={
          statusIndex(item.status) < statusIndex('editado')
            ? () => {
                patch(item.id, 'status', 'editado')
                persist(item.id, 'status', 'editado')
                setAbiertos(new Set(['publicar']))
              }
            : undefined
        }
      >
        {selectorEditor}
      </VideoDePieza>
    ) : (
      selectorEditor
    ),
    publicar: !redesDe(item.content_type).length ? (
      aMano
    ) : (
      <>
        {textos ? (
          <PublicarPieza
            key={subidas}
            tenant={tenant}
            piezaId={item.id}
            tipo={item.content_type}
            tituloInicial={item.title || ''}
            textoInicial={textoDeGuion(textos.script)}
            diaPrevisto={item.publish_date}
            alPublicar={(enlace) => {
              // El servidor ya lo ha guardado: aquí solo se refleja.
              patch(item.id, 'status', 'publicado')
              patch(item.id, 'publish_date', new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }))
              if (enlace && (!item.our_reel_url || enlace.includes('instagram.com')))
                patch(item.id, 'our_reel_url', enlace)
            }}
            alProgramar={(dia) => {
              patch(item.id, 'publish_date', dia)
              persist(item.id, 'publish_date', dia)
            }}
          />
        ) : (
          <Skeleton className="h-24" />
        )}
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9">
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            Fecha prevista y enlace, si se publica a mano
          </summary>
          <div className="pt-2">{aMano}</div>
        </details>
      </>
    ),
    resultado:
      item.status === 'publicado' && item.our_reel_url ? (
        <SiguientePaso pieza={item} reels={reels} />
      ) : (
        <p className="text-sm text-muted-foreground">{resumenes.resultado}</p>
      ),
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="w-full max-w-2xl p-0 max-h-[90vh] overflow-y-auto focus-visible:shadow-none!"
        // Sin esto el foco caía en el título y lo dejaba seleccionado: una tecla lo borraba.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
        // Los campos guardan al salir de ellos: cerrar con Escape sin esto perdía lo último escrito.
        onEscapeKeyDown={() => (document.activeElement as HTMLElement | null)?.blur()}
      >
        <DialogTitle className="sr-only">Detalle de la pieza</DialogTitle>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5 pr-14">
          <div className="min-w-0 flex-1 basis-56">
            <input
              aria-label="Título de la pieza"
              defaultValue={item.title || ''}
              onBlur={(e) => {
                const v = e.target.value || null
                if (v !== item.title) {
                  patch(item.id, 'title', v)
                  persist(item.id, 'title', v)
                }
              }}
              placeholder="(sin título)"
              className="w-full border-b border-transparent bg-transparent text-lg font-semibold text-foreground focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500/60"
            />
            <p className="mt-1 text-sm text-muted-foreground">
              {[
                TYPES.find((t) => t.value === item.content_type)?.label,
                editor,
                fecha && `${item.status === 'publicado' ? 'salió' : 'sale'} el ${fecha}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <select
            aria-label="Estado de la pieza"
            value={item.status}
            onChange={(e) => {
              patch(item.id, 'status', e.target.value)
              persist(item.id, 'status', e.target.value)
              setAbiertos(new Set([pasoActual({ ...item, status: e.target.value })]))
            }}
            className={`min-h-11 rounded-md px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9 ${STATUS_COLORS[item.status] || 'border border-border bg-muted text-foreground'}`}
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value} className="bg-muted text-foreground">
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <ol className="px-5 pt-1">
          {pasos.map((paso, i) => (
            <PasoDePieza
              key={paso.clave}
              paso={paso}
              numero={i + 1}
              resumen={resumenes[paso.clave]}
              abierto={abiertos.has(paso.clave)}
              onAlternar={() => alternar(paso.clave)}
            >
              {contenidos[paso.clave]}
            </PasoDePieza>
          ))}
        </ol>

        {/* Mientras es una idea, las notas son el punto de partida: se ven sin abrir nada. */}
        <details className="group border-t border-border px-5 pb-5" open={item.status === 'idea' && !!item.notes}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            Más datos: notas, solución y testimonio
          </summary>
          <div className="space-y-4 pt-2">
            {field('La idea / notas', 'notes', 5, 'Descripción completa de la idea…')}
            {field('Explicación de la solución', 'solution_explanation', 3, 'Qué problema resuelve y cómo…')}
            {linkField('Link de la solución', 'solution_link')}

            {/* Testimonio de la pieza: el editor coge de aquí la foto, la historia y el vídeo. */}
            <div>
              <label className="block text-2xs uppercase tracking-wider text-muted-foreground mb-1">
                Testimonio que lleva
              </label>
              <select
                value={item.testimonio_id || ''}
                onChange={(e) => {
                  const v = e.target.value || null
                  patch(item.id, 'testimonio_id', v)
                  persist(item.id, 'testimonio_id', v)
                }}
                className={cls}
              >
                <option value="">— sin testimonio —</option>
                {testimonios.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.sector ? ` — ${t.sector}` : ''}
                  </option>
                ))}
              </select>

              {testimonio && (
                <div className="mt-2 rounded-lg border border-brand-500/25 bg-brand-600/5 p-3">
                  <div className="flex gap-3">
                    {testimonio.photoUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={testimonio.photoUrl}
                        alt={testimonio.name}
                        className="w-28 h-20 object-cover rounded border border-border shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground">
                        {testimonio.name}
                        {!testimonio.hasRevenue && (
                          <span className="ml-1.5 text-3xs font-normal text-amber-400">sin cifras</span>
                        )}
                        {testimonio.kind === 'cliente' && (
                          <span className="ml-1.5 text-3xs font-normal text-muted-foreground">cliente, no alumno</span>
                        )}
                      </p>
                      {testimonio.cifra && testimonio.hasRevenue && (
                        <p className="text-2xs text-brand-300 mt-0.5">{testimonio.cifra}</p>
                      )}
                      {testimonio.hook && <p className="text-2xs text-muted-foreground mt-0.5">{testimonio.hook}</p>}
                    </div>
                  </div>
                  <div className="text-2xs text-muted-foreground space-y-1 mt-2 leading-relaxed">
                    {testimonio.puntoA && (
                      <p>
                        <span className="text-foreground/70 font-medium">Antes:</span> {testimonio.puntoA}
                      </p>
                    )}
                    {testimonio.puntoB && (
                      <p>
                        <span className="text-foreground/70 font-medium">Ahora:</span> {testimonio.puntoB}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-2.5">
                    <Link
                      href={`/${tenant}/recursos/testimonios/${testimonio.id}`}
                      className="text-2xs text-brand-300 hover:underline"
                    >
                      Ver ficha completa
                    </Link>
                    {testimonio.youtubeUrl && (
                      <a
                        href={testimonio.youtubeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-2xs text-sky-400 hover:underline flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" /> Vídeo original
                      </a>
                    )}
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(testimonioPitch(testimonio))
                        toast.success('Testimonio copiado')
                      }}
                      className="text-2xs text-muted-foreground hover:text-foreground ml-auto"
                    >
                      Copiar historia
                    </button>
                    {!testimonio.youtubeUrl && (
                      <p className="text-3xs text-amber-400/90 mt-2">
                        Este testimonio todavía no tiene el vídeo cargado: añádelo desde su ficha.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </details>
      </DialogContent>
    </Dialog>
  )
}

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500'
