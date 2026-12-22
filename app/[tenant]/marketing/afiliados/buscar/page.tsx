'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ExternalLink, Loader2, MapPin, RefreshCw, Search, Users } from 'lucide-react'
import { useSesion, useTenant } from '@/lib/tenant-context'
import {
  ESTADOS_PROSPECTO,
  ESTADO_PROSPECTO_LABEL,
  LIMITES_COLAB,
  PLATAFORMAS_COLAB,
  PLATAFORMA_LABEL,
  TIPOS_COLABORADOR,
  TIPO_LABEL,
  type EstadoProspecto,
  type PlataformaColab,
  type TipoColaborador,
} from '@/lib/colaboraciones/tipos'

type Prospecto = {
  id: string
  job_id: string | null
  plataforma: PlataformaColab
  tipo: TipoColaborador
  nombre: string
  handle: string | null
  url_perfil: string | null
  email: string | null
  telefono: string | null
  seguidores: number | null
  nicho: string | null
  pais: string | null
  ciudad: string | null
  bio: string | null
  estado: EstadoProspecto
  email_origen: string | null
  fecha_contacto: string | null
  notas: string | null
  created_at: string
  updated_at: string
}

type JobBusqueda = {
  id: string
  plataforma: PlataformaColab
  tipo: TipoColaborador
  estado: 'pendiente' | 'procesando' | 'completada' | 'fallida' | 'abortada'
  resultados: number
  error: string | null
  input_json: { palabrasClave?: string; nicho?: string; pais?: string } | null
  created_at: string
  completed_at: string | null
}

type DatosListado = {
  configurado: boolean
  plataformas: { id: PlataformaColab; actor: string | null }[]
  prospects: Prospecto[]
  conteos: Record<string, number>
  total: number
  jobs: JobBusqueda[]
  limiteListado: number
}

const ROLES_PERMITIDOS = ['admin', 'director', 'manager', 'marketing']

const ESTADO_BADGE: Record<EstadoProspecto, string> = {
  nuevo: 'border-border bg-muted/40 text-foreground',
  cualificado: 'border-brand-500/40 bg-brand-500/10 text-brand-300',
  contactado: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  respondido: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  reunion: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  ganado: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  descartado: 'border-border bg-muted/20 text-muted-foreground',
}

const JOB_ESTADO_LABEL: Record<JobBusqueda['estado'], string> = {
  pendiente: 'En cola',
  procesando: 'Procesando',
  completada: 'Completada',
  fallida: 'Fallida',
  abortada: 'Abortada',
}

const JOB_ESTADO_BADGE: Record<JobBusqueda['estado'], string> = {
  pendiente: 'border-border bg-muted/40 text-muted-foreground',
  procesando: 'border-brand-500/40 bg-brand-500/10 text-brand-300',
  completada: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  fallida: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  abortada: 'border-border bg-muted/20 text-muted-foreground',
}

function formatoSeguidores(n: number | null): string {
  if (n === null || n === undefined) return '—'
  return new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

function formatoFecha(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' })
}

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

export default function BuscarColaboracionesPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const permitido = !!sesion?.rol && ROLES_PERMITIDOS.includes(sesion.rol)

  const [datos, setDatos] = useState<DatosListado | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [estadoFiltro, setEstadoFiltro] = useState<string>('todos')
  const [plataformaFiltro, setPlataformaFiltro] = useState<string>('todas')
  const [busqueda, setBusqueda] = useState('')

  const [form, setForm] = useState({
    tipo: 'influencer' as TipoColaborador,
    plataforma: 'instagram' as PlataformaColab,
    palabrasClave: '',
    nicho: '',
    cargo: '',
    pais: '',
    ciudad: '',
    idioma: 'es',
    seguidoresMin: '',
    seguidoresMax: '',
    limite: String(LIMITES_COLAB.resultadosDefault),
  })
  const [enviando, setEnviando] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const primeraCarga = useRef(true)

  const cargar = useCallback(
    async (reconciliar = false) => {
      if (!permitido) return
      setCargando(true)
      try {
        const params = new URLSearchParams()
        if (reconciliar) params.set('reconciliar', '1')
        if (estadoFiltro !== 'todos') params.set('estado', estadoFiltro)
        if (plataformaFiltro !== 'todas') params.set('plataforma', plataformaFiltro)
        if (busqueda.trim()) params.set('q', busqueda.trim())
        const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar?${params.toString()}`, {
          cache: 'no-store',
        })
        const payload = (await res.json().catch(() => null)) as (DatosListado & { error?: string }) | null
        if (!res.ok || !payload || payload.error) {
          throw new Error(payload?.error || `HTTP ${res.status}`)
        }
        setDatos(payload)
        setError(null)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo leer la búsqueda de colaboraciones')
      } finally {
        setCargando(false)
      }
    },
    [permitido, tenant, estadoFiltro, plataformaFiltro, busqueda]
  )

  useEffect(() => {
    if (!permitido) {
      setCargando(false)
      return
    }
    const esPrimera = primeraCarga.current
    const retraso = esPrimera ? 0 : busqueda.trim() ? 300 : 0
    primeraCarga.current = false
    const timer = setTimeout(() => {
      void cargar(esPrimera)
    }, retraso)
    return () => clearTimeout(timer)
  }, [cargar, permitido, busqueda])

  const lanzarBusqueda = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (form.palabrasClave.trim().length < 2) {
      setFormError('Escribe al menos una palabra clave o tema')
      return
    }
    setEnviando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo: form.tipo,
          plataforma: form.plataforma,
          palabrasClave: form.palabrasClave,
          nicho: form.nicho,
          cargo: form.cargo,
          pais: form.pais,
          ciudad: form.ciudad,
          idioma: form.idioma,
          seguidoresMin: form.seguidoresMin === '' ? null : Number(form.seguidoresMin),
          seguidoresMax: form.seguidoresMax === '' ? null : Number(form.seguidoresMax),
          limite: Number(form.limite),
        }),
      })
      const payload = (await res.json().catch(() => null)) as { error?: string; reutilizado?: boolean } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      toast.success(payload?.reutilizado ? 'Búsqueda ya en marcha' : 'Búsqueda lanzada en Apify')
      await cargar(true)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo lanzar la búsqueda')
    } finally {
      setEnviando(false)
    }
  }

  const actualizarProspecto = async (
    id: string,
    cambios: Record<string, unknown>,
    recargarConteos = false
  ): Promise<boolean> => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...cambios }),
      })
      const payload = (await res.json().catch(() => null)) as { error?: string; prospect?: Prospecto } | null
      if (!res.ok || !payload?.prospect) throw new Error(payload?.error || `HTTP ${res.status}`)
      setDatos((prev) =>
        prev
          ? {
              ...prev,
              prospects: prev.prospects.map((p) => (p.id === id ? (payload.prospect as Prospecto) : p)),
            }
          : prev
      )
      if (recargarConteos) await cargar(false)
      return true
    } catch (e) {
      toast.error('No se pudo guardar el cambio', { description: e instanceof Error ? e.message : String(e) })
      return false
    }
  }

  const conteos = useMemo(() => datos?.conteos ?? {}, [datos?.conteos])
  const total = datos?.total ?? 0

  if (!sesion) return null
  if (!permitido) {
    return (
      <div role="alert" className="dashboard-card p-6 text-sm text-muted-foreground">
        La búsqueda de colaboraciones es solo para el equipo de marketing y dirección.
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <Search className="h-6 w-6 text-brand-400" aria-hidden="true" />
            Buscar colaboraciones
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Encuentra influencers, empresas, podcasts, canales, trabajadores y partners por país y nicho. Los resultados
            entran en el pipeline de contacto de colaboradores.
          </p>
        </div>
        <Link
          href={`/${tenant}/settings/integraciones`}
          className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Configurar Apify
        </Link>
      </div>

      {datos && !datos.configurado && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">Apify no está configurado en esta subcuenta.</p>
            <p className="mt-1 text-muted-foreground">
              Sin el API Token no se pueden lanzar búsquedas. El pipeline vacío no significa que no haya colaboradores:
              significa que la fuente no está conectada.
            </p>
            <Link
              href={`/${tenant}/settings/integraciones`}
              className="mt-2 inline-flex text-xs font-medium text-brand-300 underline underline-offset-4"
            >
              Ir a Configuración → Integraciones
            </Link>
          </div>
        </div>
      )}

      <section className="dashboard-card p-4 sm:p-5" aria-labelledby="busqueda-titulo">
        <div className="mb-4">
          <h2 id="busqueda-titulo" className="text-sm font-semibold text-foreground">
            Nueva búsqueda
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Elige el tipo de colaborador y la plataforma. La búsqueda gasta créditos de Apify; empieza con pocos
            resultados.
          </p>
        </div>
        <form onSubmit={lanzarBusqueda} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Tipo de colaborador</span>
              <select
                value={form.tipo}
                onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value as TipoColaborador }))}
                className={inputClass}
              >
                {TIPOS_COLABORADOR.map((t) => (
                  <option key={t} value={t}>
                    {TIPO_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Plataforma</span>
              <select
                value={form.plataforma}
                onChange={(e) => setForm((f) => ({ ...f, plataforma: e.target.value as PlataformaColab }))}
                className={inputClass}
              >
                {PLATAFORMAS_COLAB.map((p) => (
                  <option key={p} value={p}>
                    {PLATAFORMA_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 md:col-span-2">
              <span className="text-xs font-medium text-foreground">Tema o palabras clave</span>
              <input
                value={form.palabrasClave}
                onChange={(e) => setForm((f) => ({ ...f, palabrasClave: e.target.value }))}
                placeholder="Ej.: bienestar femenino, nutrición, mentoría"
                className={inputClass}
                required
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Nicho</span>
              <input
                value={form.nicho}
                onChange={(e) => setForm((f) => ({ ...f, nicho: e.target.value }))}
                placeholder="Ej.: salud, fitness, finanzas"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Cargo o rol</span>
              <input
                value={form.cargo}
                onChange={(e) => setForm((f) => ({ ...f, cargo: e.target.value }))}
                placeholder="Ej.: fundadora, marketing manager"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">País</span>
              <input
                value={form.pais}
                onChange={(e) => setForm((f) => ({ ...f, pais: e.target.value }))}
                placeholder="Ej.: España, México"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Ciudad</span>
              <input
                value={form.ciudad}
                onChange={(e) => setForm((f) => ({ ...f, ciudad: e.target.value }))}
                placeholder="Ej.: Madrid"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Seguidores mínimos</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={form.seguidoresMin}
                onChange={(e) => setForm((f) => ({ ...f, seguidoresMin: e.target.value }))}
                placeholder="Ej.: 5000"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Seguidores máximos</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={form.seguidoresMax}
                onChange={(e) => setForm((f) => ({ ...f, seguidoresMax: e.target.value }))}
                placeholder="Ej.: 100000"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Idioma</span>
              <input
                value={form.idioma}
                onChange={(e) => setForm((f) => ({ ...f, idioma: e.target.value }))}
                placeholder="es"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Resultados</span>
              <input
                type="number"
                min={LIMITES_COLAB.resultadosMin}
                max={LIMITES_COLAB.resultadosMax}
                inputMode="numeric"
                value={form.limite}
                onChange={(e) => setForm((f) => ({ ...f, limite: e.target.value }))}
                className={inputClass}
              />
            </label>
          </div>

          {formError && (
            <p role="alert" className="text-sm text-rose-300">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={enviando || !datos?.configurado}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {enviando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
              Lanzar búsqueda
            </button>
            <span className="text-xs text-muted-foreground">
              El resultado llega de forma asíncrona y se añade al pipeline de abajo.
            </span>
          </div>
        </form>
      </section>

      {datos && datos.jobs.length > 0 && (
        <section className="dashboard-card overflow-hidden" aria-labelledby="buscas-titulo">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 id="buscas-titulo" className="text-sm font-semibold text-foreground">
                Búsquedas recientes
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Una búsqueda fallida se muestra como fallida, no como cero resultados.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void cargar(true)}
              disabled={cargando}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} aria-hidden="true" />
              Actualizar
            </button>
          </div>
          <div className="divide-y divide-border">
            {datos.jobs.slice(0, 6).map((job) => (
              <div key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-xs">
                <span className="font-medium text-foreground">
                  {PLATAFORMA_LABEL[job.plataforma] ?? job.plataforma}
                </span>
                <span className="text-muted-foreground">{TIPO_LABEL[job.tipo] ?? job.tipo}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {job.input_json?.palabrasClave || 'Sin tema'}
                  {job.input_json?.pais ? ` · ${job.input_json.pais}` : ''}
                </span>
                {job.estado === 'completada' && (
                  <span className="text-muted-foreground">{job.resultados} prospecto(s)</span>
                )}
                <span
                  className={`rounded-full border px-2 py-0.5 text-2xs font-medium ${JOB_ESTADO_BADGE[job.estado]}`}
                >
                  {JOB_ESTADO_LABEL[job.estado]}
                </span>
                <span className="text-muted-foreground">{formatoFecha(job.created_at)}</span>
                {job.error && <span className="w-full text-rose-300">{job.error}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="dashboard-card overflow-hidden" aria-labelledby="pipeline-titulo">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 id="pipeline-titulo" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Users className="h-4 w-4 text-brand-400" aria-hidden="true" />
              Pipeline de contacto de colaboradores
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {datos ? `${total} prospecto(s) en total` : 'Cargando…'}
              {datos && total > datos.limiteListado
                ? ` · se muestran los ${LIMITES_COLAB.maxProspectosListado} más recientes; afina con los filtros`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar nombre, handle o nicho…"
                aria-label="Buscar prospectos"
                className="w-56 rounded-lg border border-border bg-background py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
              />
            </div>
            <select
              value={plataformaFiltro}
              onChange={(e) => setPlataformaFiltro(e.target.value)}
              aria-label="Filtrar por plataforma"
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            >
              <option value="todas">Todas las plataformas</option>
              {PLATAFORMAS_COLAB.map((p) => (
                <option key={p} value={p}>
                  {PLATAFORMA_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5" aria-label="Filtrar por estado">
          <button
            type="button"
            onClick={() => setEstadoFiltro('todos')}
            className={`rounded-full border px-2.5 py-1 text-2xs font-medium transition ${
              estadoFiltro === 'todos'
                ? 'border-brand-500/50 bg-brand-500/15 text-brand-200'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            Todos · {total}
          </button>
          {ESTADOS_PROSPECTO.map((estado) => (
            <button
              key={estado}
              type="button"
              onClick={() => setEstadoFiltro(estado)}
              className={`rounded-full border px-2.5 py-1 text-2xs font-medium transition ${
                estadoFiltro === estado
                  ? ESTADO_BADGE[estado]
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {ESTADO_PROSPECTO_LABEL[estado]} · {conteos[estado] ?? 0}
            </button>
          ))}
        </div>

        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
            <span className="text-rose-300">
              No se pudo leer el pipeline de colaboradores: {error}. No se muestran cifras parciales.
            </span>
            <button
              type="button"
              onClick={() => void cargar(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        ) : !datos && cargando ? (
          <div className="p-6 text-sm text-muted-foreground">Cargando pipeline…</div>
        ) : datos && datos.prospects.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {datos.configurado
              ? 'Aún no hay prospectos con estos filtros. Lanza una búsqueda arriba para llenar el pipeline.'
              : 'Sin Apify configurado no hay búsquedas ni prospectos que mostrar.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Colaborador</th>
                  <th className="px-4 py-2 font-medium">Perfil</th>
                  <th className="px-4 py-2 font-medium">Plataforma / tipo</th>
                  <th className="px-4 py-2 font-medium">Nicho</th>
                  <th className="px-4 py-2 text-right font-medium">Seguidores</th>
                  <th className="px-4 py-2 font-medium">País</th>
                  <th className="px-4 py-2 font-medium">Email</th>
                  <th className="px-4 py-2 font-medium">Estado</th>
                  <th className="px-4 py-2 font-medium">Contacto</th>
                  <th className="px-4 py-2 font-medium">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {datos?.prospects.map((p) => (
                  <tr key={p.id} className="align-top hover:bg-muted/20">
                    <td className="max-w-[240px] px-4 py-3">
                      <p className="font-medium text-foreground">{p.nombre}</p>
                      {p.handle && <p className="text-xs text-muted-foreground">@{p.handle}</p>}
                      {p.bio && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground" title={p.bio}>
                          {p.bio}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {p.url_perfil ? (
                        <a
                          href={p.url_perfil}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-300 underline-offset-4 hover:underline"
                        >
                          Abrir perfil
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sin enlace</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs text-foreground">{PLATAFORMA_LABEL[p.plataforma] ?? p.plataforma}</p>
                      <p className="text-2xs text-muted-foreground">{TIPO_LABEL[p.tipo] ?? p.tipo}</p>
                    </td>
                    <td className="max-w-[160px] px-4 py-3 text-xs text-muted-foreground">
                      {p.nicho || '—'}
                      {p.ciudad && (
                        <span className="mt-1 flex items-center gap-1">
                          <MapPin className="h-3 w-3" aria-hidden="true" />
                          {p.ciudad}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-foreground">
                      {formatoSeguidores(p.seguidores)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{p.pais || '—'}</td>
                    <td className="px-4 py-3">
                      <input
                        key={`${p.id}-email-${p.email ?? ''}`}
                        type="email"
                        defaultValue={p.email ?? ''}
                        placeholder="Sin email"
                        aria-label={`Email de ${p.nombre}`}
                        onBlur={(e) => {
                          const valor = e.target.value.trim()
                          if (valor === (p.email ?? '')) return
                          void actualizarProspecto(p.id, { email: valor }).then((ok) => {
                            if (!ok) e.target.value = p.email ?? ''
                          })
                        }}
                        className="w-44 rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
                      />
                      <p className="mt-1 text-3xs text-muted-foreground">
                        {p.email ? (p.email_origen === 'bio' ? 'En la bio' : 'En el perfil') : 'Sin email'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={p.estado}
                        aria-label={`Estado de ${p.nombre}`}
                        onChange={(e) => {
                          const nuevo = e.target.value as EstadoProspecto
                          void actualizarProspecto(p.id, { estado: nuevo }, true)
                        }}
                        className={`rounded-full border px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/50 ${ESTADO_BADGE[p.estado]}`}
                      >
                        {ESTADOS_PROSPECTO.map((est) => (
                          <option key={est} value={est} className="bg-background text-foreground">
                            {ESTADO_PROSPECTO_LABEL[est]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                      {formatoFecha(p.fecha_contacto)}
                    </td>
                    <td className="px-4 py-3">
                      <input
                        key={`${p.id}-notas-${p.notas ?? ''}`}
                        defaultValue={p.notas ?? ''}
                        placeholder="Añadir nota…"
                        aria-label={`Notas de ${p.nombre}`}
                        onBlur={(e) => {
                          const valor = e.target.value.trim()
                          if (valor === (p.notas ?? '')) return
                          void actualizarProspecto(p.id, { notas: valor }).then((ok) => {
                            if (!ok) e.target.value = p.notas ?? ''
                          })
                        }}
                        className="w-52 rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
