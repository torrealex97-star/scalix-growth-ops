'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Filter,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { useSesion, useTenant } from '@/lib/tenant-context'
import {
  CANALES_CONTACTO,
  CANAL_CONTACTO_LABEL,
  ESTADOS_PROSPECTO,
  ESTADO_PROSPECTO_LABEL,
  LIMITES_COLAB,
  PLATAFORMAS_COLAB,
  PLATAFORMA_LABEL,
  TIPOS_COLABORADOR,
  TIPO_LABEL,
  type CanalContacto,
  type EstadoProspecto,
  type PlataformaColab,
  type TipoColaborador,
} from '@/lib/colaboraciones/tipos'
import { ProspectoDetalle, type ProspectoDetalleDatos } from '@/components/colaboraciones/ProspectoDetalle'
import { CuentasApifyPanel } from '@/components/colaboraciones/CuentasApifyPanel'
import type { CuentaApifyPublica } from '@/lib/colaboraciones/apify-cuentas'

type FilaMetrica = {
  plataforma: PlataformaColab
  estado: string
  total: number
  contactados: number
  respondidos: number
  reuniones: number
  altas: number
  descartados: number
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
}

type DatosListado = {
  configurado: boolean
  hayCuentasApify: boolean
  cuentasApify: CuentaApifyPublica[]
  prospects: ProspectoDetalleDatos[]
  metricas: FilaMetrica[]
  conteos: Record<string, number>
  total: number
  totalFiltrado: number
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

type FiltrosListado = {
  estado: string
  plataforma: string
  tipo: string
  canal: string
  pais: string
  conEmail: boolean
  orden: string
}

const FILTROS_INICIALES: FiltrosListado = {
  estado: 'todos',
  plataforma: 'todas',
  tipo: 'todos',
  canal: 'todos',
  pais: '',
  conEmail: false,
  orden: 'recientes',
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

function porcentaje(parte: number, total: number): string | null {
  if (!total) return null
  return `${Math.round((parte / total) * 100)}%`
}

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

const filtroClass =
  'min-h-10 rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

const labelClass = 'flex flex-col gap-1.5'

export default function BuscarColaboracionesPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const permitido = !!sesion?.rol && ROLES_PERMITIDOS.includes(sesion.rol)
  const puedeAlta = sesion?.rol === 'admin' || sesion?.rol === 'director'

  const [datos, setDatos] = useState<DatosListado | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filtros, setFiltros] = useState<FiltrosListado>(FILTROS_INICIALES)
  const [busqueda, setBusqueda] = useState('')
  const [detalle, setDetalle] = useState<ProspectoDetalleDatos | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [cuentasAbierto, setCuentasAbierto] = useState(false)
  const [formAbierto, setFormAbierto] = useState(true)
  const [masFiltros, setMasFiltros] = useState(false)
  const formAutoCerrado = useRef(false)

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
        if (filtros.estado !== 'todos') params.set('estado', filtros.estado)
        if (filtros.plataforma !== 'todas') params.set('plataforma', filtros.plataforma)
        if (filtros.tipo !== 'todos') params.set('tipo', filtros.tipo)
        if (filtros.canal !== 'todos') params.set('canal', filtros.canal)
        if (filtros.pais.trim()) params.set('pais', filtros.pais.trim())
        if (filtros.conEmail) params.set('conEmail', '1')
        if (filtros.orden !== 'recientes') params.set('orden', filtros.orden)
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
        if (!formAutoCerrado.current && (payload.total > 0 || payload.jobs.length > 0)) {
          formAutoCerrado.current = true
          setFormAbierto(false)
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo leer la búsqueda de colaboraciones')
      } finally {
        setCargando(false)
      }
    },
    [permitido, tenant, filtros, busqueda]
  )

  useEffect(() => {
    if (!permitido) {
      setCargando(false)
      return
    }
    const esPrimera = primeraCarga.current
    primeraCarga.current = false
    const timer = setTimeout(
      () => {
        void cargar(esPrimera)
      },
      esPrimera ? 0 : 250
    )
    return () => clearTimeout(timer)
  }, [cargar, permitido])

  const lanzarBusqueda = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (form.palabrasClave.trim().length < 2) {
      setFormError('Escribe al menos una palabra clave o tema')
      return
    }
    const min = form.seguidoresMin === '' ? null : Number(form.seguidoresMin)
    const max = form.seguidoresMax === '' ? null : Number(form.seguidoresMax)
    if (min !== null && max !== null && min > max) {
      setFormError('El mínimo de seguidores no puede superar al máximo')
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
          seguidoresMin: min,
          seguidoresMax: max,
          limite: Number(form.limite) || LIMITES_COLAB.resultadosDefault,
        }),
      })
      const payload = (await res.json().catch(() => null)) as { error?: string; reutilizado?: boolean } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      toast.success(payload?.reutilizado ? 'Búsqueda ya en marcha' : 'Búsqueda lanzada en Apify')
      setFormAbierto(false)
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
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...cambios }),
      })
      const payload = (await res.json().catch(() => null)) as {
        error?: string
        prospect?: ProspectoDetalleDatos
      } | null
      if (!res.ok || !payload?.prospect) throw new Error(payload?.error || `HTTP ${res.status}`)
      const actualizado = payload.prospect
      setDatos((prev) =>
        prev ? { ...prev, prospects: prev.prospects.map((p) => (p.id === id ? actualizado : p)) } : prev
      )
      setDetalle((prev) => (prev?.id === id ? actualizado : prev))
      if (recargarConteos) await cargar(false)
      return true
    } catch (e) {
      toast.error('No se pudo guardar el cambio', { description: e instanceof Error ? e.message : String(e) })
      return false
    } finally {
      setGuardando(false)
    }
  }

  const enviarAlCrm = async (prospecto: ProspectoDetalleDatos): Promise<boolean> => {
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'al_crm', prospectoId: prospecto.id }),
      })
      const payload = (await res.json().catch(() => null)) as {
        error?: string
        contactId?: string
        creado?: boolean
      } | null
      if (!res.ok || payload?.error || !payload?.contactId) {
        throw new Error(payload?.error || `HTTP ${res.status}`)
      }
      const contactId = payload.contactId
      const actualizado = { ...prospecto, crm_contact_id: contactId }
      setDetalle(actualizado)
      setDatos((prev) =>
        prev
          ? {
              ...prev,
              prospects: prev.prospects.map((p) => (p.id === prospecto.id ? { ...p, crm_contact_id: contactId } : p)),
            }
          : prev
      )
      toast.success(payload.creado ? 'Contacto creado en el CRM' : 'Contacto enlazado con el CRM')
      return true
    } catch (e) {
      toast.error('No se pudo llevar al CRM', { description: e instanceof Error ? e.message : String(e) })
      return false
    } finally {
      setGuardando(false)
    }
  }

  const darDeAltaColaborador = async (
    prospecto: ProspectoDetalleDatos,
    alta: { email: string; porcentaje: string; notas: string }
  ): Promise<boolean> => {
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboradores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: alta.email,
          fullName: prospecto.nombre,
          defaultCommissionPercent: alta.porcentaje ? Number(alta.porcentaje) : undefined,
          notes: alta.notas || undefined,
        }),
      })
      const payload = (await res.json().catch(() => null)) as {
        error?: string
        ok?: boolean
        colaborador?: { id?: string }
      } | null
      if (!res.ok || payload?.error || !payload?.ok || !payload?.colaborador?.id) {
        throw new Error(payload?.error || `HTTP ${res.status}`)
      }
      const colaboradorId = payload.colaborador.id
      const patch = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: prospecto.id, colaborador_id: colaboradorId, estado: 'ganado' }),
      })
      const patchPayload = (await patch.json().catch(() => null)) as {
        error?: string
        prospect?: ProspectoDetalleDatos
      } | null
      if (!patch.ok || !patchPayload?.prospect) {
        throw new Error(
          `Colaborador invitado, pero no se pudo enlazar el prospecto: ${patchPayload?.error || `HTTP ${patch.status}`}`
        )
      }
      setDetalle(patchPayload.prospect)
      setDatos((prev) =>
        prev
          ? {
              ...prev,
              prospects: prev.prospects.map((p) =>
                p.id === prospecto.id ? (patchPayload.prospect as ProspectoDetalleDatos) : p
              ),
            }
          : prev
      )
      toast.success('Colaborador invitado y prospecto marcado como ganado')
      await cargar(false)
      return true
    } catch (e) {
      toast.error('No se pudo dar de alta', { description: e instanceof Error ? e.message : String(e) })
      return false
    } finally {
      setGuardando(false)
    }
  }

  const totales = useMemo(() => {
    const base = { total: 0, contactados: 0, respondidos: 0, reuniones: 0, altas: 0, descartados: 0 }
    for (const f of datos?.metricas ?? []) {
      base.total += f.total
      base.contactados += f.contactados
      base.respondidos += f.respondidos
      base.reuniones += f.reuniones
      base.altas += f.altas
      base.descartados += f.descartados
    }
    return base
  }, [datos?.metricas])

  const porPlataforma = useMemo(() => {
    const mapa = new Map<
      PlataformaColab,
      { total: number; contactados: number; respondidos: number; reuniones: number; altas: number; descartados: number }
    >()
    for (const f of datos?.metricas ?? []) {
      const actual = mapa.get(f.plataforma) ?? {
        total: 0,
        contactados: 0,
        respondidos: 0,
        reuniones: 0,
        altas: 0,
        descartados: 0,
      }
      actual.total += f.total
      actual.contactados += f.contactados
      actual.respondidos += f.respondidos
      actual.reuniones += f.reuniones
      actual.altas += f.altas
      actual.descartados += f.descartados
      mapa.set(f.plataforma, actual)
    }
    return PLATAFORMAS_COLAB.map((plataforma) => ({
      plataforma,
      ...(mapa.get(plataforma) ?? { total: 0, contactados: 0, respondidos: 0, reuniones: 0, altas: 0, descartados: 0 }),
    })).filter((x) => x.total > 0)
  }, [datos?.metricas])

  const conteos = useMemo(() => datos?.conteos ?? {}, [datos?.conteos])
  const total = datos?.total ?? 0
  const totalFiltrado = datos?.totalFiltrado ?? datos?.prospects.length ?? 0
  const cuentas = useMemo(() => datos?.cuentasApify ?? [], [datos?.cuentasApify])
  const cuentasActivas = cuentas.filter((c) => c.estado === 'activa' && !c.indescifrable).length
  const hayAvanzados = Boolean(
    form.nicho.trim() ||
    form.cargo.trim() ||
    form.ciudad.trim() ||
    form.seguidoresMin ||
    form.seguidoresMax ||
    form.idioma !== 'es'
  )

  const abrirNuevaBusqueda = () => {
    setFormAbierto(true)
    setTimeout(() => {
      document.getElementById('busqueda-colab')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }
  const hayFiltrosActivos =
    filtros.estado !== 'todos' ||
    filtros.plataforma !== 'todas' ||
    filtros.tipo !== 'todos' ||
    filtros.canal !== 'todos' ||
    filtros.pais.trim() !== '' ||
    filtros.conEmail ||
    filtros.orden !== 'recientes' ||
    busqueda.trim() !== ''

  const limpiarFiltros = () => {
    setFiltros(FILTROS_INICIALES)
    setBusqueda('')
  }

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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCuentasAbierto(true)}
            disabled={!datos}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
            Cuentas de Apify
            <span className="rounded-full border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
              {cuentasActivas}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void cargar(true)}
            disabled={cargando}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} aria-hidden="true" />
            Actualizar
          </button>
        </div>
      </div>

      {datos && !datos.configurado && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              {datos.hayCuentasApify
                ? 'No hay ninguna cuenta de Apify activa en esta subcuenta.'
                : 'Apify no está configurado en esta subcuenta.'}
            </p>
            <p className="mt-1 text-muted-foreground">
              Sin una cuenta activa no se pueden lanzar búsquedas. El pipeline vacío no significa que no haya
              colaboradores: significa que la fuente no está conectada.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setCuentasAbierto(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Conectar cuenta de Apify
              </button>
              <Link
                href={`/${tenant}/settings/integraciones`}
                className="text-xs font-medium text-brand-300 underline underline-offset-4"
              >
                Abrir Configuración → Integraciones
              </Link>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm"
        >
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
      )}

      <section id="busqueda-colab" className="dashboard-card scroll-mt-24 p-4 sm:p-5" aria-labelledby="busqueda-titulo">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="busqueda-titulo" className="text-sm font-semibold text-foreground">
              Nueva búsqueda
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Elige el tipo de colaborador y la plataforma. La búsqueda gasta créditos de Apify; empieza con pocos
              resultados.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFormAbierto((v) => !v)}
            aria-expanded={formAbierto}
            aria-controls="busqueda-form"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted/40"
          >
            {formAbierto ? 'Ocultar' : 'Abrir búsqueda'}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${formAbierto ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
        {formAbierto && (
          <form id="busqueda-form" onSubmit={lanzarBusqueda} className="mt-4 space-y-5">
            <fieldset className="space-y-3">
              <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Qué buscar
              </legend>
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
                  <span className="text-2xs text-muted-foreground">
                    Obligatorio. Cuanto más concreto, mejor encaje.
                  </span>
                </label>
                <label className={masFiltros ? 'flex flex-col gap-1.5 md:col-span-1 xl:col-span-2' : 'hidden'}>
                  <span className="text-xs font-medium text-foreground">Nicho</span>
                  <input
                    value={form.nicho}
                    onChange={(e) => setForm((f) => ({ ...f, nicho: e.target.value }))}
                    placeholder="Ej.: salud, fitness, finanzas"
                    className={inputClass}
                  />
                </label>
                <label className={masFiltros ? 'flex flex-col gap-1.5 md:col-span-1 xl:col-span-2' : 'hidden'}>
                  <span className="text-xs font-medium text-foreground">Cargo o rol</span>
                  <input
                    value={form.cargo}
                    onChange={(e) => setForm((f) => ({ ...f, cargo: e.target.value }))}
                    placeholder="Ej.: fundadora, marketing manager"
                    className={inputClass}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Dónde y a quién
              </legend>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <label className="flex flex-col gap-1.5 xl:col-span-2">
                  <span className="text-xs font-medium text-foreground">País</span>
                  <input
                    value={form.pais}
                    onChange={(e) => setForm((f) => ({ ...f, pais: e.target.value }))}
                    placeholder="Ej.: España, México"
                    className={inputClass}
                  />
                </label>
                <label className={masFiltros ? labelClass : 'hidden'}>
                  <span className="text-xs font-medium text-foreground">Ciudad</span>
                  <input
                    value={form.ciudad}
                    onChange={(e) => setForm((f) => ({ ...f, ciudad: e.target.value }))}
                    placeholder="Ej.: Madrid"
                    className={inputClass}
                  />
                </label>
                <label className={masFiltros ? labelClass : 'hidden'}>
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
                <label className={masFiltros ? labelClass : 'hidden'}>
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
                <label className={masFiltros ? labelClass : 'hidden'}>
                  <span className="text-xs font-medium text-foreground">Idioma</span>
                  <input
                    value={form.idioma}
                    onChange={(e) => setForm((f) => ({ ...f, idioma: e.target.value }))}
                    placeholder="es"
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1.5 xl:col-span-2">
                  <span className="text-xs font-medium text-foreground">Cuántos resultados quieres</span>
                  <input
                    type="number"
                    min={LIMITES_COLAB.resultadosMin}
                    max={LIMITES_COLAB.resultadosMax}
                    inputMode="numeric"
                    value={form.limite}
                    onChange={(e) => setForm((f) => ({ ...f, limite: e.target.value }))}
                    className={inputClass}
                  />
                  <span className="text-2xs text-muted-foreground">
                    Entre {LIMITES_COLAB.resultadosMin} y {LIMITES_COLAB.resultadosMax} por búsqueda.
                  </span>
                </label>
              </div>
            </fieldset>

            <button
              type="button"
              onClick={() => setMasFiltros((v) => !v)}
              aria-expanded={masFiltros}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              {masFiltros
                ? 'Ocultar filtros avanzados'
                : `Más filtros (nicho, cargo, ciudad, seguidores, idioma)${hayAvanzados ? ' ·' : ''}`}
              {!masFiltros && hayAvanzados && (
                <span className="h-1.5 w-1.5 rounded-full bg-brand-400" aria-hidden="true" />
              )}
            </button>

            {formError && (
              <p role="alert" className="text-sm text-rose-300">
                {formError}
              </p>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <button
                type="submit"
                disabled={enviando || !datos?.configurado}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {enviando ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                Lanzar búsqueda
              </button>
              <span className="max-w-xl text-xs text-muted-foreground">
                {cuentasActivas > 0
                  ? `Se usará la cuenta activa con menos uso reciente (${cuentasActivas} disponible(s)). Si falla o agota créditos, se prueba con la siguiente. El resultado se añade al pipeline.`
                  : 'El resultado llega de forma asíncrona y se añade al pipeline de abajo.'}
              </span>
            </div>
          </form>
        )}
      </section>

      {datos && !error && (
        <section aria-labelledby="metricas-titulo" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="metricas-titulo" className="text-sm font-semibold text-foreground">
                Contabilidad del pipeline
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Totales de toda la subcuenta. Las tasas solo se calculan si hay base suficiente.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {[
              { label: 'Prospectos', value: totales.total, detail: 'en el pipeline' },
              {
                label: 'Contactados',
                value: totales.contactados,
                detail: porcentaje(totales.contactados, totales.total)
                  ? `${porcentaje(totales.contactados, totales.total)} del total`
                  : 'sin base',
              },
              {
                label: 'Respondidos',
                value: totales.respondidos,
                detail: porcentaje(totales.respondidos, totales.contactados)
                  ? `${porcentaje(totales.respondidos, totales.contactados)} de contactados`
                  : 'sin base',
              },
              {
                label: 'Reuniones',
                value: totales.reuniones,
                detail: porcentaje(totales.reuniones, totales.respondidos)
                  ? `${porcentaje(totales.reuniones, totales.respondidos)} de respondidos`
                  : 'sin base',
              },
              {
                label: 'Altas colaborador',
                value: totales.altas,
                detail: porcentaje(totales.altas, totales.contactados)
                  ? `${porcentaje(totales.altas, totales.contactados)} de contactados`
                  : 'sin base',
              },
              {
                label: 'Descartados',
                value: totales.descartados,
                detail: porcentaje(totales.descartados, totales.total)
                  ? `${porcentaje(totales.descartados, totales.total)} del total`
                  : 'sin base',
              },
            ].map((kpi) => (
              <div key={kpi.label} className="dashboard-card p-4">
                <p className="text-xs text-muted-foreground">{kpi.label}</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-foreground">{kpi.value}</p>
                <p className="mt-1 text-2xs text-muted-foreground">{kpi.detail}</p>
              </div>
            ))}
          </div>

          {porPlataforma.length > 0 && (
            <div className="dashboard-card overflow-hidden">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-foreground">Por plataforma</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Cada etapa cuenta a quien llegó ahí, aunque después haya avanzado o se haya descartado.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      <th className="px-4 py-2 font-medium">Plataforma</th>
                      <th className="px-4 py-2 text-right font-medium">Prospectos</th>
                      <th className="px-4 py-2 text-right font-medium">Contactados</th>
                      <th className="px-4 py-2 text-right font-medium">Respondidos</th>
                      <th className="px-4 py-2 text-right font-medium">Reuniones</th>
                      <th className="px-4 py-2 text-right font-medium">Altas</th>
                      <th className="px-4 py-2 text-right font-medium">Descartados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {porPlataforma.map((f) => (
                      <tr key={f.plataforma} className="hover:bg-muted/20">
                        <td className="px-4 py-2 font-medium text-foreground">{PLATAFORMA_LABEL[f.plataforma]}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.total}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.contactados}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.respondidos}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.reuniones}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.altas}</td>
                        <td className="px-4 py-2 text-right font-mono text-xs">{f.descartados}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {datos && datos.jobs.length > 0 && (
        <section className="dashboard-card overflow-hidden" aria-labelledby="buscas-titulo">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 id="buscas-titulo" className="text-sm font-semibold text-foreground">
                Búsquedas recientes
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Una búsqueda fallida se muestra como fallida, no como cero resultados. El resultado entra solo en el
                pipeline; pulsa Actualizar para verlo en pantalla.
              </p>
            </div>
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
              {datos
                ? hayFiltrosActivos
                  ? `${totalFiltrado} prospecto(s) con los filtros activos · ${total} en total en la subcuenta`
                  : `${total} prospecto(s) en total en la subcuenta`
                : 'Cargando…'}
              {datos && totalFiltrado > datos.limiteListado
                ? ` · se muestran los ${LIMITES_COLAB.maxProspectosListado} más recientes; afina con los filtros`
                : ''}
            </p>
          </div>
        </div>

        <div className="space-y-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1.5" aria-label="Filtrar por estado (totales generales de la subcuenta)">
            <button
              type="button"
              onClick={() => setFiltros((f) => ({ ...f, estado: 'todos' }))}
              title={`Total general de la subcuenta: ${total} prospecto(s)`}
              className={`inline-flex min-h-9 items-center rounded-full border px-2.5 py-1 text-2xs font-medium transition ${
                filtros.estado === 'todos'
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
                onClick={() => setFiltros((f) => ({ ...f, estado: estado }))}
                className={`inline-flex min-h-9 items-center rounded-full border px-2.5 py-1 text-2xs font-medium transition ${
                  filtros.estado === estado
                    ? ESTADO_BADGE[estado]
                    : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {ESTADO_PROSPECTO_LABEL[estado]} · {conteos[estado] ?? 0}
              </button>
            ))}
          </div>
          <p className="text-2xs text-muted-foreground">
            Los contadores por estado son totales generales de la subcuenta y no cambian con los filtros.
          </p>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <div className="relative sm:col-span-2 lg:col-span-2">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar nombre, handle, nicho o bio…"
                aria-label="Buscar prospectos"
                className="min-h-10 w-full rounded-lg border border-border bg-background py-2 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
              />
            </div>
            <select
              value={filtros.plataforma}
              onChange={(e) => setFiltros((f) => ({ ...f, plataforma: e.target.value }))}
              aria-label="Filtrar por plataforma"
              className={filtroClass}
            >
              <option value="todas">Todas las plataformas</option>
              {PLATAFORMAS_COLAB.map((p) => (
                <option key={p} value={p}>
                  {PLATAFORMA_LABEL[p]}
                </option>
              ))}
            </select>
            <select
              value={filtros.tipo}
              onChange={(e) => setFiltros((f) => ({ ...f, tipo: e.target.value }))}
              aria-label="Filtrar por tipo de colaborador"
              className={filtroClass}
            >
              <option value="todos">Todos los tipos</option>
              {TIPOS_COLABORADOR.map((t) => (
                <option key={t} value={t}>
                  {TIPO_LABEL[t]}
                </option>
              ))}
            </select>
            <select
              value={filtros.canal}
              onChange={(e) => setFiltros((f) => ({ ...f, canal: e.target.value }))}
              aria-label="Filtrar por canal de contacto"
              className={filtroClass}
            >
              <option value="todos">Todos los canales</option>
              {CANALES_CONTACTO.map((c) => (
                <option key={c} value={c}>
                  {CANAL_CONTACTO_LABEL[c]}
                </option>
              ))}
            </select>
            <input
              value={filtros.pais}
              onChange={(e) => setFiltros((f) => ({ ...f, pais: e.target.value }))}
              placeholder="País…"
              aria-label="Filtrar por país"
              className={filtroClass}
            />
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={filtros.conEmail}
                  onChange={(e) => setFiltros((f) => ({ ...f, conEmail: e.target.checked }))}
                  className="h-4 w-4 rounded border-border accent-brand-500"
                />
                Solo con email
              </label>
              <select
                value={filtros.orden}
                onChange={(e) => setFiltros((f) => ({ ...f, orden: e.target.value }))}
                aria-label="Ordenar prospectos"
                className={filtroClass}
              >
                <option value="recientes">Más recientes</option>
                <option value="nombre">Por nombre</option>
                <option value="seguidores">Más seguidores</option>
              </select>
              {hayFiltrosActivos && (
                <button
                  type="button"
                  onClick={limpiarFiltros}
                  className="inline-flex min-h-9 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpiar filtros
                </button>
              )}
              {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
            </div>
          </div>
        </div>

        {!datos && cargando ? (
          <div className="p-6 text-sm text-muted-foreground">Cargando pipeline…</div>
        ) : datos && datos.prospects.length === 0 ? (
          <div className="space-y-3 p-8 text-center text-sm text-muted-foreground">
            <p>
              {datos.configurado
                ? hayFiltrosActivos
                  ? 'No hay prospectos con estos filtros. Prueba a limpiarlos o lanza otra búsqueda.'
                  : 'Aún no hay prospectos. Lanza una búsqueda para llenar el pipeline.'
                : 'Sin una cuenta de Apify activa no hay búsquedas ni prospectos que mostrar.'}
            </p>
            {datos.configurado && hayFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40"
              >
                Limpiar filtros
              </button>
            )}
            {datos.configurado && !hayFiltrosActivos && (
              <button
                type="button"
                onClick={abrirNuevaBusqueda}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Abrir nueva búsqueda
              </button>
            )}
          </div>
        ) : datos ? (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Colaborador</th>
                    <th className="px-4 py-2 font-medium">Contacto</th>
                    <th className="px-4 py-2 font-medium">Nicho / país</th>
                    <th className="px-4 py-2 text-right font-medium">Seguidores</th>
                    <th className="px-4 py-2 font-medium">Estado</th>
                    <th className="px-4 py-2 font-medium">Último avance</th>
                    <th className="px-4 py-2 text-right font-medium">Ficha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {datos.prospects.map((p) => (
                    <tr key={p.id} className="align-top hover:bg-muted/20">
                      <td className="max-w-[280px] px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setDetalle(p)}
                          className="text-left font-medium text-foreground underline-offset-4 hover:text-brand-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
                        >
                          {p.nombre}
                        </button>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                          <span>{PLATAFORMA_LABEL[p.plataforma]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{TIPO_LABEL[p.tipo]}</span>
                          {p.handle && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>@{p.handle}</span>
                            </>
                          )}
                        </p>
                        {p.bio && (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground" title={p.bio}>
                            {p.bio}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {p.email ? (
                          <a
                            href={`mailto:${p.email}`}
                            title={p.email}
                            className="inline-flex max-w-[190px] items-center gap-1 text-brand-300 underline-offset-4 hover:underline"
                          >
                            <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="min-w-0 truncate">{p.email}</span>
                          </a>
                        ) : (
                          <span className="text-muted-foreground">Sin email</span>
                        )}
                        <p className="mt-1 flex flex-wrap gap-1.5 text-2xs text-muted-foreground">
                          {p.url_perfil && <span className="text-emerald-300">Con perfil</span>}
                          {p.telefono && <span>Teléfono</span>}
                          {p.crm_contact_id && <span className="text-brand-300">En CRM</span>}
                          {p.colaborador_id && <span className="text-emerald-300">Colaborador</span>}
                        </p>
                      </td>
                      <td className="max-w-[180px] px-4 py-3 text-xs text-muted-foreground">
                        <p>{p.nicho || '—'}</p>
                        <p className="text-2xs">{p.pais || p.ciudad || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-foreground">
                        {formatoSeguidores(p.seguidores)}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={p.estado}
                          aria-label={`Estado de ${p.nombre}`}
                          onChange={(e) =>
                            void actualizarProspecto(p.id, { estado: e.target.value as EstadoProspecto }, true)
                          }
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
                        {p.alta_at
                          ? `Alta ${formatoFecha(p.alta_at)}`
                          : p.reunion_at
                            ? `Reunión ${formatoFecha(p.reunion_at)}`
                            : p.respondido_at
                              ? `Resp. ${formatoFecha(p.respondido_at)}`
                              : p.fecha_contacto
                                ? `Cont. ${formatoFecha(p.fecha_contacto)}`
                                : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setDetalle(p)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/10 px-3 py-1.5 text-xs font-medium text-brand-300 transition hover:bg-brand-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
                        >
                          Gestionar
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-border lg:hidden">
              {datos.prospects.map((p) => (
                <div key={p.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setDetalle(p)}
                        className="text-left text-sm font-semibold text-foreground underline-offset-4 hover:text-brand-300 hover:underline"
                      >
                        {p.nombre}
                      </button>
                      <p className="mt-0.5 text-2xs text-muted-foreground">
                        {PLATAFORMA_LABEL[p.plataforma]} · {TIPO_LABEL[p.tipo]}
                        {p.handle ? ` · @${p.handle}` : ''}
                      </p>
                      <p className="mt-0.5 text-2xs text-muted-foreground">
                        {p.nicho || 'Sin nicho'} · {formatoSeguidores(p.seguidores)} seg. · {p.pais || '—'}
                      </p>
                    </div>
                    <select
                      value={p.estado}
                      aria-label={`Estado de ${p.nombre}`}
                      onChange={(e) =>
                        void actualizarProspecto(p.id, { estado: e.target.value as EstadoProspecto }, true)
                      }
                      className={`shrink-0 rounded-full border px-2 py-1 text-2xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/50 ${ESTADO_BADGE[p.estado]}`}
                    >
                      {ESTADOS_PROSPECTO.map((est) => (
                        <option key={est} value={est} className="bg-background text-foreground">
                          {ESTADO_PROSPECTO_LABEL[est]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {p.bio && <p className="line-clamp-2 text-xs text-muted-foreground">{p.bio}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {p.email && (
                      <a
                        href={`mailto:${p.email}`}
                        className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-2xs text-brand-300"
                      >
                        <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 break-all">{p.email}</span>
                      </a>
                    )}
                    {p.url_perfil && (
                      <a
                        href={p.url_perfil}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-2xs text-foreground"
                      >
                        Perfil
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetalle(p)}
                      className="ml-auto inline-flex min-h-9 items-center rounded-lg bg-primary px-3 py-1.5 text-2xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Gestionar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>

      <ProspectoDetalle
        key={detalle?.id ?? 'sin-detalle'}
        tenant={tenant}
        prospecto={detalle}
        puedeAltaColaborador={puedeAlta}
        guardando={guardando}
        onClose={() => setDetalle(null)}
        onUpdate={(cambios) => (detalle ? actualizarProspecto(detalle.id, cambios, true) : Promise.resolve(false))}
        onAlCrm={() => (detalle ? enviarAlCrm(detalle) : Promise.resolve(false))}
        onAltaColaborador={(alta) => (detalle ? darDeAltaColaborador(detalle, alta) : Promise.resolve(false))}
      />

      <CuentasApifyPanel
        tenant={tenant}
        open={cuentasAbierto}
        onOpenChange={setCuentasAbierto}
        cuentas={cuentas}
        onChanged={() => cargar(false)}
      />
    </div>
  )
}
