'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  ArrowLeft,
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useTenant } from '@/lib/tenant-context'
import {
  agruparRecursosPorEtapa,
  ETIQUETAS_PLATAFORMA,
  ETIQUETAS_RECURSO,
  formatearFechaDia,
  PLANTILLA_CSV_FORMACIONES,
  PLATAFORMAS,
  TIPOS_RECURSO,
  type EtapaJourneyHub,
  type Plataforma,
  type TipoRecursoHub,
} from '@/lib/students/formaciones'

type AlumnoFila = {
  sale_id: string
  contacto_id: string | null
  nombre: string
  email: string | null
  producto: string | null
  fecha_venta?: string | null
  estado?: string | null
}

type Formacion = {
  id: string
  sale_id: string
  program_name: string
  edition: string | null
  cohort: string | null
  start_date: string | null
  source_platform: Plataforma
  access_url: string | null
  access_active: boolean
  hub_token: string
  hub_visible: boolean
  created_at: string
  updated_at: string
  alumno: {
    contacto_id: string | null
    nombre: string
    email: string | null
    producto: string | null
    venta_estado: string | null
  }
}

type Paso = EtapaJourneyHub & { journey: string; slug: string; is_terminal: boolean }

type Recurso = {
  id: string
  formation_id: string
  step_id: string | null
  kind: TipoRecursoHub
  title: string
  description: string | null
  url: string
  position: number
  created_at: string
}

type RespuestaListado = {
  ok: true
  formaciones: Formacion[]
  alumnos: AlumnoFila[]
  pasos: Paso[]
  progreso: { sale_id: string; step_id: string | null }[]
  muestra_completa?: boolean
  ventas_truncadas?: boolean
}

type FormFormacion = {
  saleId: string
  programName: string
  edition: string
  cohort: string
  startDate: string
  sourcePlatform: Plataforma
  accessUrl: string
  accessActive: boolean
}

const FORM_VACIO: FormFormacion = {
  saleId: '',
  programName: '',
  edition: '',
  cohort: '',
  startDate: '',
  sourcePlatform: 'otra',
  accessUrl: '',
  accessActive: true,
}

type FormRecurso = {
  kind: TipoRecursoHub
  title: string
  url: string
  description: string
  stepId: string
}

const RECURSO_VACIO: FormRecurso = {
  kind: 'enlace',
  title: '',
  url: '',
  description: '',
  stepId: '',
}

type ResultadoImport = { creadas: number; actualizadas: number; errores: { fila: number; error: string }[] }

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-brand-600 bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PELIGRO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50 sm:min-h-9'

function iniciales(nombre: string): string {
  return nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

export default function FormacionesPage() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/students/formations`

  const [datos, setDatos] = useState<RespuestaListado | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [reintento, setReintento] = useState(0)
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'con' | 'sin'>('todos')
  const [origen, setOrigen] = useState('')

  // Formación: crear / editar
  const [formAbierto, setFormAbierto] = useState(false)
  const [formEditando, setFormEditando] = useState<Formacion | null>(null)
  const [form, setForm] = useState<FormFormacion>(FORM_VACIO)
  const [guardandoForm, setGuardandoForm] = useState(false)

  // Recursos del hub
  const [recursosAbierto, setRecursosAbierto] = useState(false)
  const [recursosFormacion, setRecursosFormacion] = useState<Formacion | null>(null)
  const [recursos, setRecursos] = useState<Recurso[]>([])
  const [recursosCargando, setRecursosCargando] = useState(false)
  const [recursosError, setRecursosError] = useState(false)
  const [recursoFormAbierto, setRecursoFormAbierto] = useState(false)
  const [recursoEditando, setRecursoEditando] = useState<Recurso | null>(null)
  const [recursoForm, setRecursoForm] = useState<FormRecurso>(RECURSO_VACIO)
  const [guardandoRecurso, setGuardandoRecurso] = useState(false)

  // Importar CSV
  const [importAbierto, setImportAbierto] = useState(false)
  const [csv, setCsv] = useState('')
  const [importando, setImportando] = useState(false)
  const [resultadoImport, setResultadoImport] = useState<ResultadoImport | null>(null)

  useEffect(() => {
    setOrigen(window.location.origin)
  }, [])

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setCargando(true)
      setErrorCarga(null)
      try {
        const res = await fetch(base, { signal, cache: 'no-store' })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar las formaciones')
        setDatos(json as RespuestaListado)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setDatos(null)
        setErrorCarga((e as Error).message)
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [base]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar, reintento])

  const pasos = useMemo(() => datos?.pasos ?? [], [datos])
  const pasoActualPorVenta = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of datos?.progreso ?? []) if (p.step_id) m.set(p.sale_id, p.step_id)
    return m
  }, [datos])

  const filas = useMemo(() => {
    const formaciones = datos?.formaciones ?? []
    const alumnos = datos?.alumnos ?? []
    const filasLista: { alumno: AlumnoFila; formacion: Formacion | null }[] = []
    const vistos = new Set<string>()
    for (const f of formaciones) {
      filasLista.push({
        alumno: {
          sale_id: f.sale_id,
          contacto_id: f.alumno.contacto_id,
          nombre: f.alumno.nombre,
          email: f.alumno.email,
          producto: f.alumno.producto,
          estado: f.alumno.venta_estado,
        },
        formacion: f,
      })
      vistos.add(f.sale_id)
    }
    for (const a of alumnos) {
      if (vistos.has(a.sale_id)) continue
      filasLista.push({ alumno: a, formacion: null })
    }
    return filasLista
  }, [datos])

  const filtradas = useMemo(() => {
    const nq = normalizeText(q.trim())
    return filas.filter(({ alumno, formacion }) => {
      if (filtro === 'con' && !formacion) return false
      if (filtro === 'sin' && formacion) return false
      if (!nq) return true
      return (
        normalizeText(alumno.nombre).includes(nq) ||
        normalizeText(alumno.email ?? '').includes(nq) ||
        normalizeText(alumno.producto ?? '').includes(nq) ||
        normalizeText(formacion?.program_name ?? '').includes(nq)
      )
    })
  }, [filas, filtro, q])

  const kpis = useMemo(
    () => ({
      total: filas.length,
      con: filas.filter((f) => f.formacion).length,
      sin: filas.filter((f) => !f.formacion).length,
      activos: (datos?.formaciones ?? []).filter((f) => f.hub_visible).length,
    }),
    [filas, datos]
  )

  const abrirCrear = (saleId = '') => {
    const alumno = (datos?.alumnos ?? []).find((a) => a.sale_id === saleId)
    setFormEditando(null)
    setForm({ ...FORM_VACIO, saleId, programName: alumno?.producto ?? '' })
    setFormAbierto(true)
  }

  const abrirEditar = (f: Formacion) => {
    setFormEditando(f)
    setForm({
      saleId: f.sale_id,
      programName: f.program_name,
      edition: f.edition ?? '',
      cohort: f.cohort ?? '',
      startDate: f.start_date ?? '',
      sourcePlatform: f.source_platform,
      accessUrl: f.access_url ?? '',
      accessActive: f.access_active,
    })
    setFormAbierto(true)
  }

  const guardarFormacion = async () => {
    if (!form.saleId) {
      toast.error('Elige un alumno')
      return
    }
    if (!form.programName.trim()) {
      toast.error('Escribe el nombre de la formación')
      return
    }
    setGuardandoForm(true)
    try {
      const res = await fetch(formEditando ? `${base}/${formEditando.id}` : base, {
        method: formEditando ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar la formación')
      toast.success(formEditando ? 'Formación actualizada' : 'Formación creada')
      setFormAbierto(false)
      await cargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardandoForm(false)
    }
  }

  const copiarEnlace = async (f: Formacion) => {
    const url = `${window.location.origin}/hub/${f.hub_token}`
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Enlace del hub copiado')
    } catch {
      toast.error('No se pudo copiar el enlace. Ábrelo y cópialo de la barra del navegador.')
    }
  }

  const regenerarEnlace = async () => {
    if (!formEditando) return
    if (!confirm('El enlace actual dejará de funcionar. ¿Regenerar el enlace del hub?')) return
    setGuardandoForm(true)
    try {
      const res = await fetch(`${base}/${formEditando.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'regenerar_token' }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo regenerar el enlace')
      if (json.formacion) setFormEditando(json.formacion as Formacion)
      toast.success('Enlace regenerado')
      await cargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardandoForm(false)
    }
  }

  const eliminarFormacion = async () => {
    if (!formEditando) return
    if (!confirm('Se borrarán la formación y todos sus recursos del hub. ¿Continuar?')) return
    setGuardandoForm(true)
    try {
      const res = await fetch(`${base}/${formEditando.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo eliminar la formación')
      toast.success('Formación eliminada')
      setFormAbierto(false)
      await cargar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardandoForm(false)
    }
  }

  const cargarRecursos = useCallback(
    async (formacionId: string) => {
      setRecursosCargando(true)
      setRecursosError(false)
      try {
        const res = await fetch(`${base}/${formacionId}/resources`, { cache: 'no-store' })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar los recursos')
        setRecursos((json.recursos ?? []) as Recurso[])
      } catch (e) {
        setRecursos([])
        setRecursosError(true)
        toast.error((e as Error).message)
      } finally {
        setRecursosCargando(false)
      }
    },
    [base]
  )

  const abrirRecursos = (f: Formacion) => {
    setRecursosFormacion(f)
    setRecursosAbierto(true)
    setRecursos([])
    setRecursoEditando(null)
    setRecursoFormAbierto(false)
    setRecursoForm({ ...RECURSO_VACIO, stepId: pasoActualPorVenta.get(f.sale_id) ?? '' })
    void cargarRecursos(f.id)
  }

  const abrirNuevoRecurso = () => {
    setRecursoEditando(null)
    setRecursoForm({
      ...RECURSO_VACIO,
      stepId: recursosFormacion ? (pasoActualPorVenta.get(recursosFormacion.sale_id) ?? '') : '',
    })
    setRecursoFormAbierto(true)
  }

  const abrirEditarRecurso = (r: Recurso) => {
    setRecursoEditando(r)
    setRecursoForm({
      kind: r.kind,
      title: r.title,
      url: r.url,
      description: r.description ?? '',
      stepId: r.step_id ?? '',
    })
    setRecursoFormAbierto(true)
  }

  const guardarRecurso = async () => {
    if (!recursosFormacion) return
    if (!recursoForm.title.trim() || !recursoForm.url.trim()) {
      toast.error('El título y la URL del recurso son obligatorios')
      return
    }
    setGuardandoRecurso(true)
    try {
      const url = `${base}/${recursosFormacion.id}/resources${recursoEditando ? `/${recursoEditando.id}` : ''}`
      const res = await fetch(url, {
        method: recursoEditando ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...recursoForm,
          stepId: recursoForm.stepId || null,
          position: recursoEditando ? recursoEditando.position : undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar el recurso')
      toast.success(recursoEditando ? 'Recurso actualizado' : 'Recurso publicado')
      setRecursoFormAbierto(false)
      setRecursoEditando(null)
      await cargarRecursos(recursosFormacion.id)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGuardandoRecurso(false)
    }
  }

  const eliminarRecurso = async (r: Recurso) => {
    if (!recursosFormacion) return
    if (!confirm(`¿Eliminar el recurso «${r.title}» del hub?`)) return
    try {
      const res = await fetch(`${base}/${recursosFormacion.id}/resources/${r.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo eliminar el recurso')
      toast.success('Recurso eliminado')
      await cargarRecursos(recursosFormacion.id)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const descargarPlantilla = () => {
    const blob = new Blob([PLANTILLA_CSV_FORMACIONES], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'plantilla-formaciones.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const leerArchivoCsv = async (archivo: File | undefined | null) => {
    if (!archivo) return
    if (archivo.size > 200_000) {
      toast.error('El CSV es demasiado grande (máximo 200 KB)')
      return
    }
    setCsv(await archivo.text())
  }

  const importarCsv = async () => {
    if (!csv.trim()) {
      toast.error('Pega el CSV o elige un archivo')
      return
    }
    setImportando(true)
    setResultadoImport(null)
    try {
      const res = await fetch(`${base}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error || 'No se pudo importar el CSV')
      const resultado: ResultadoImport = {
        creadas: json.creadas ?? 0,
        actualizadas: json.actualizadas ?? 0,
        errores: json.errores ?? [],
      }
      setResultadoImport(resultado)
      if (resultado.creadas + resultado.actualizadas > 0) {
        toast.success(
          `Importación: ${resultado.creadas} creadas, ${resultado.actualizadas} actualizadas${
            resultado.errores.length ? `, ${resultado.errores.length} con error` : ''
          }`
        )
        await cargar()
      } else {
        toast.error('No se importó ninguna fila')
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setImportando(false)
    }
  }

  const gruposRecursos = useMemo(() => {
    const pasosHub: EtapaJourneyHub[] = pasos.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      position: p.position,
    }))
    return agruparRecursosPorEtapa(
      recursos.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        description: r.description,
        url: r.url,
        stepId: r.step_id,
        position: r.position,
      })),
      pasosHub
    )
  }, [recursos, pasos])

  if (cargando && !datos) {
    return (
      <div className="p-6 space-y-6">
        <div className="h-8 w-64 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="dashboard-card h-24 animate-pulse motion-reduce:animate-none" />
          ))}
        </div>
        <div className="dashboard-card h-40 animate-pulse motion-reduce:animate-none" />
      </div>
    )
  }

  if (errorCarga || !datos) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <BookOpen className="h-6 w-6 text-brand-400" /> Formaciones y hubs
          </h1>
        </div>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-400"
        >
          <span>{errorCarga ?? 'No se pudieron cargar las formaciones.'}</span>
          <button type="button" onClick={() => setReintento((n) => n + 1)} className={CLASE_BOTON}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href={`/${tenant}/students`}
            className="mb-2 inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground hover:text-foreground sm:min-h-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Volver a Alumnos
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <BookOpen className="h-6 w-6 text-brand-400" /> Formaciones y hubs
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            La ficha de cada alumno sale de su venta y contacto. Aquí defines su formación y publicas su hub privado de
            recursos con un enlace que puedes enviarle.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setCsv('')
              setResultadoImport(null)
              setImportAbierto(true)
            }}
            className={CLASE_BOTON}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Importar CSV
          </button>
          <button
            type="button"
            onClick={() => abrirCrear()}
            disabled={datos.alumnos.length === 0}
            className={CLASE_BOTON_PRIMARIO}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Nueva formación
          </button>
        </div>
      </div>

      {(datos.muestra_completa === false || datos.ventas_truncadas) && (
        <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-400">
          Muestra parcial: una lectura alcanzó el máximo de páginas. Los KPIs y el listado pueden estar incompletos.
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="dashboard-card p-4">
          <p className="text-xs text-muted-foreground">Alumnos</p>
          <p className="mt-1 text-2xl font-bold text-foreground">{kpis.total}</p>
        </div>
        <div className="dashboard-card p-4">
          <p className="text-xs text-muted-foreground">Con formación</p>
          <p className="mt-1 text-2xl font-bold text-brand-400">{kpis.con}</p>
        </div>
        <div className="dashboard-card p-4">
          <p className="text-xs text-muted-foreground">Sin formación</p>
          <p className="mt-1 text-2xl font-bold text-amber-400">{kpis.sin}</p>
        </div>
        <div className="dashboard-card p-4">
          <p className="text-xs text-muted-foreground">Hubs activos</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">{kpis.activos}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder="Buscar alumno, email, programa..."
          className="w-full sm:w-80"
        />
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { v: 'todos', label: `Todos (${kpis.total})` },
              { v: 'con', label: `Con formación (${kpis.con})` },
              { v: 'sin', label: `Sin formación (${kpis.sin})` },
            ] as const
          ).map((o) => (
            <button
              key={o.v}
              type="button"
              onClick={() => setFiltro(o.v)}
              aria-pressed={filtro === o.v}
              className={`min-h-11 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9 ${
                filtro === o.v
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {filas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/60 p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
            <Users className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-base font-semibold">Aún no hay alumnos</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Los alumnos nacen de una venta con su contacto. Registra la venta en Ventas y vuelve aquí para crear su
            formación y su hub.
          </p>
        </div>
      ) : filtradas.length === 0 ? (
        <div className="rounded-xl border border-border bg-card/60 p-8 text-center text-sm text-muted-foreground">
          No hay alumnos que coincidan con el filtro o la búsqueda.
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filtradas.map(({ alumno, formacion }) => (
            <li key={alumno.sale_id} className="dashboard-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-brand-500/30 bg-brand-500/10 text-xs font-semibold text-brand-300"
                  >
                    {iniciales(alumno.nombre) || <GraduationCap className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{alumno.nombre}</p>
                    {alumno.email && <p className="truncate text-xs text-muted-foreground">{alumno.email}</p>}
                    {alumno.producto && <p className="mt-0.5 text-xs text-muted-foreground">{alumno.producto}</p>}
                  </div>
                </div>
                {formacion ? (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-3xs font-medium ${
                      formacion.hub_visible
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${formacion.hub_visible ? 'bg-emerald-400' : 'bg-amber-400'}`}
                    />
                    {formacion.hub_visible
                      ? 'Hub activo'
                      : formacion.access_active
                        ? 'Acceso revocado'
                        : 'Hub desactivado'}
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center rounded-md border border-border bg-muted px-2 py-0.5 text-3xs font-medium text-muted-foreground">
                    Sin formación
                  </span>
                )}
              </div>

              {formacion ? (
                <>
                  <div className="mt-4 space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{formacion.program_name}</span>
                      {formacion.edition && (
                        <span className="rounded border border-border bg-card px-1.5 py-0.5 text-3xs text-muted-foreground">
                          Edición {formacion.edition}
                        </span>
                      )}
                      {formacion.cohort && (
                        <span className="rounded border border-border bg-card px-1.5 py-0.5 text-3xs text-muted-foreground">
                          Cohorte {formacion.cohort}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                      <span>Inicio: {formatearFechaDia(formacion.start_date)}</span>
                      <span>Plataforma: {ETIQUETAS_PLATAFORMA[formacion.source_platform]}</span>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => abrirEditar(formacion)} className={CLASE_BOTON}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Editar
                    </button>
                    <button type="button" onClick={() => abrirRecursos(formacion)} className={CLASE_BOTON}>
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Recursos
                    </button>
                    <button type="button" onClick={() => void copiarEnlace(formacion)} className={CLASE_BOTON}>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copiar enlace
                    </button>
                    {formacion.hub_visible && (
                      <a
                        href={`${origen}/hub/${formacion.hub_token}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={CLASE_BOTON}
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Abrir hub
                      </a>
                    )}
                  </div>
                </>
              ) : (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Sin formación asignada. Créala para enlazar su programa y publicar su hub.
                  </p>
                  <button type="button" onClick={() => abrirCrear(alumno.sale_id)} className={CLASE_BOTON_PRIMARIO}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Crear formación
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Crear / editar formación */}
      <Dialog open={formAbierto} onOpenChange={setFormAbierto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{formEditando ? 'Editar formación' : 'Nueva formación'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="form-alumno" className="block text-xs font-medium text-foreground">
                Alumno
              </label>
              <select
                id="form-alumno"
                value={form.saleId}
                onChange={(e) => {
                  const saleId = e.target.value
                  const alumno = datos.alumnos.find((a) => a.sale_id === saleId)
                  setForm((f) => ({
                    ...f,
                    saleId,
                    programName: formEditando ? f.programName : (alumno?.producto ?? f.programName),
                  }))
                }}
                disabled={!!formEditando}
                className={CLASE_INPUT}
              >
                <option value="">Elige un alumno</option>
                {datos.alumnos.map((a) => (
                  <option key={a.sale_id} value={a.sale_id}>
                    {a.nombre}
                    {a.email ? ` · ${a.email}` : ''}
                  </option>
                ))}
              </select>
              {formEditando && (
                <p className="text-2xs text-muted-foreground">
                  El alumno viene de su venta y contacto; no se cambia en una formación existente.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="form-programa" className="block text-xs font-medium text-foreground">
                Formación *
              </label>
              <input
                id="form-programa"
                value={form.programName}
                onChange={(e) => setForm((f) => ({ ...f, programName: e.target.value }))}
                maxLength={160}
                placeholder="Nombre del programa o formación"
                className={CLASE_INPUT}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="form-edicion" className="block text-xs font-medium text-foreground">
                  Edición
                </label>
                <input
                  id="form-edicion"
                  value={form.edition}
                  onChange={(e) => setForm((f) => ({ ...f, edition: e.target.value }))}
                  maxLength={120}
                  placeholder="Ej. 2026"
                  className={CLASE_INPUT}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="form-cohorte" className="block text-xs font-medium text-foreground">
                  Cohorte
                </label>
                <input
                  id="form-cohorte"
                  value={form.cohort}
                  onChange={(e) => setForm((f) => ({ ...f, cohort: e.target.value }))}
                  maxLength={120}
                  placeholder="Ej. Enero"
                  className={CLASE_INPUT}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="form-inicio" className="block text-xs font-medium text-foreground">
                  Fecha de inicio
                </label>
                <input
                  id="form-inicio"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                  className={CLASE_INPUT}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="form-plataforma" className="block text-xs font-medium text-foreground">
                  Plataforma de origen
                </label>
                <select
                  id="form-plataforma"
                  value={form.sourcePlatform}
                  onChange={(e) => setForm((f) => ({ ...f, sourcePlatform: e.target.value as Plataforma }))}
                  className={CLASE_INPUT}
                >
                  {PLATAFORMAS.map((p) => (
                    <option key={p} value={p}>
                      {ETIQUETAS_PLATAFORMA[p]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="form-acceso" className="block text-xs font-medium text-foreground">
                Enlace de acceso a la plataforma
              </label>
              <input
                id="form-acceso"
                type="url"
                inputMode="url"
                value={form.accessUrl}
                onChange={(e) => setForm((f) => ({ ...f, accessUrl: e.target.value }))}
                placeholder="https://..."
                className={CLASE_INPUT}
              />
              <p className="text-2xs text-muted-foreground">
                Debe empezar por https://. Es el botón principal del hub.
              </p>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2 sm:min-h-9">
              <input
                type="checkbox"
                checked={form.accessActive}
                onChange={(e) => setForm((f) => ({ ...f, accessActive: e.target.checked }))}
                className="h-4 w-4 accent-brand-600"
              />
              <span className="text-xs">
                <span className="block font-medium text-foreground">Acceso al hub activo</span>
                <span className="block text-muted-foreground">
                  Si lo desactivas (o el acceso de la venta está revocado), el enlace privado deja de mostrar recursos.
                </span>
              </span>
            </label>

            {formEditando && (
              <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs font-medium text-foreground">Enlace privado del hub</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    readOnly
                    aria-label="Enlace privado del hub"
                    value={`${origen}/hub/${formEditando.hub_token}`}
                    className={`${CLASE_INPUT} min-w-0 flex-1 font-mono text-xs`}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button type="button" onClick={() => void copiarEnlace(formEditando)} className={CLASE_BOTON}>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copiar
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void regenerarEnlace()}
                    disabled={guardandoForm}
                    className={CLASE_BOTON}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Regenerar enlace
                  </button>
                  <button
                    type="button"
                    onClick={() => void eliminarFormacion()}
                    disabled={guardandoForm}
                    className={CLASE_BOTON_PELIGRO}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Eliminar formación
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              <button type="button" onClick={() => setFormAbierto(false)} className={CLASE_BOTON}>
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void guardarFormacion()}
                disabled={guardandoForm}
                className={CLASE_BOTON_PRIMARIO}
              >
                {guardandoForm && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {formEditando ? 'Guardar cambios' : 'Crear formación'}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Recursos del hub */}
      <Dialog open={recursosAbierto} onOpenChange={setRecursosAbierto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Recursos del hub</DialogTitle>
          </DialogHeader>
          {recursosFormacion && (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-medium text-foreground">{recursosFormacion.alumno.nombre}</p>
                <p className="text-xs text-muted-foreground">
                  {recursosFormacion.program_name}
                  {recursosFormacion.edition ? ` · ${recursosFormacion.edition}` : ''}
                </p>
                <p className="mt-1 text-2xs text-muted-foreground">
                  Se muestran en el hub ordenados por etapa del journey y, dentro de cada etapa, por posición.
                </p>
              </div>

              {!recursoFormAbierto && (
                <button type="button" onClick={abrirNuevoRecurso} className={CLASE_BOTON_PRIMARIO}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Añadir recurso
                </button>
              )}

              {recursoFormAbierto && (
                <div className="space-y-3 rounded-lg border border-brand-500/30 bg-brand-500/5 p-3">
                  <p className="text-xs font-semibold text-foreground">
                    {recursoEditando ? 'Editar recurso' : 'Nuevo recurso'}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="rec-tipo" className="block text-xs font-medium text-foreground">
                        Tipo
                      </label>
                      <select
                        id="rec-tipo"
                        value={recursoForm.kind}
                        onChange={(e) => setRecursoForm((f) => ({ ...f, kind: e.target.value as TipoRecursoHub }))}
                        className={CLASE_INPUT}
                      >
                        {TIPOS_RECURSO.map((t) => (
                          <option key={t} value={t}>
                            {ETIQUETAS_RECURSO[t]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="rec-etapa" className="block text-xs font-medium text-foreground">
                        Etapa del journey
                      </label>
                      <select
                        id="rec-etapa"
                        value={recursoForm.stepId}
                        onChange={(e) => setRecursoForm((f) => ({ ...f, stepId: e.target.value }))}
                        className={CLASE_INPUT}
                      >
                        <option value="">Recursos generales (sin etapa)</option>
                        {pasos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.category} · {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="rec-titulo" className="block text-xs font-medium text-foreground">
                        Título *
                      </label>
                      <input
                        id="rec-titulo"
                        value={recursoForm.title}
                        onChange={(e) => setRecursoForm((f) => ({ ...f, title: e.target.value }))}
                        maxLength={160}
                        placeholder="Ej. Clase 1 · Bienvenida"
                        className={CLASE_INPUT}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="rec-url" className="block text-xs font-medium text-foreground">
                        URL del recurso *
                      </label>
                      <input
                        id="rec-url"
                        type="url"
                        inputMode="url"
                        value={recursoForm.url}
                        onChange={(e) => setRecursoForm((f) => ({ ...f, url: e.target.value }))}
                        placeholder="https://..."
                        className={CLASE_INPUT}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="rec-desc" className="block text-xs font-medium text-foreground">
                        Descripción
                      </label>
                      <Textarea
                        id="rec-desc"
                        value={recursoForm.description}
                        onChange={(e) => setRecursoForm((f) => ({ ...f, description: e.target.value }))}
                        maxLength={500}
                        rows={2}
                        placeholder="Opcional: para qué sirve este recurso"
                        className="text-base sm:text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRecursoFormAbierto(false)
                        setRecursoEditando(null)
                      }}
                      className={CLASE_BOTON}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void guardarRecurso()}
                      disabled={guardandoRecurso}
                      className={CLASE_BOTON_PRIMARIO}
                    >
                      {guardandoRecurso && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      {recursoEditando ? 'Guardar recurso' : 'Publicar recurso'}
                    </button>
                  </div>
                </div>
              )}

              {recursosCargando ? (
                <div className="space-y-2">
                  <div className="h-16 animate-pulse rounded-lg border border-border bg-muted motion-reduce:animate-none" />
                  <div className="h-16 animate-pulse rounded-lg border border-border bg-muted motion-reduce:animate-none" />
                </div>
              ) : recursosError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-400"
                >
                  <span>No se pudieron cargar los recursos.</span>
                  <button
                    type="button"
                    onClick={() => void cargarRecursos(recursosFormacion.id)}
                    className={CLASE_BOTON}
                  >
                    Reintentar
                  </button>
                </div>
              ) : recursos.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center">
                  <p className="text-sm font-medium text-foreground">Este hub aún no tiene recursos</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Añade la plataforma, grabaciones, documentos y plantillas que el alumno necesita.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {gruposRecursos.map((grupo) => (
                    <section key={grupo.id ?? 'general'}>
                      <div className="mb-2 flex items-baseline justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {grupo.nombre}
                          {grupo.categoria ? ` · ${grupo.categoria}` : ''}
                        </h3>
                        <span className="text-2xs text-muted-foreground">{grupo.recursos.length}</span>
                      </div>
                      <ul className="space-y-2">
                        {grupo.recursos.map((r) => {
                          const original = recursos.find((x) => x.id === r.id)
                          if (!original) return null
                          return (
                            <li
                              key={r.id}
                              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card p-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium text-foreground">{original.title}</span>
                                  <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                                    {ETIQUETAS_RECURSO[original.kind]}
                                  </span>
                                </div>
                                {original.description && (
                                  <p className="mt-1 text-xs text-muted-foreground">{original.description}</p>
                                )}
                                <p className="mt-1 truncate font-mono text-2xs text-muted-foreground">{original.url}</p>
                              </div>
                              <div className="flex shrink-0 flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => abrirEditarRecurso(original)}
                                  aria-label={`Editar ${original.title}`}
                                  className={`${CLASE_BOTON} px-2`}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void eliminarRecurso(original)}
                                  aria-label={`Eliminar ${original.title}`}
                                  className={`${CLASE_BOTON_PELIGRO} px-2`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Importar CSV */}
      <Dialog open={importAbierto} onOpenChange={setImportAbierto}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Importar formaciones por CSV</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Cada fila se enlaza con una venta existente por <span className="font-mono">sale_id</span> o por el email
              del contacto. Si la venta no existe, la fila se rechaza: no se inventan alumnos ni ventas. Si el alumno ya
              tiene formación, se actualiza sin cambiar su enlace privado.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={descargarPlantilla} className={CLASE_BOTON}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Descargar plantilla
              </button>
              <label className={`${CLASE_BOTON} cursor-pointer`}>
                <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Elegir archivo
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => {
                    void leerArchivoCsv(e.target.files?.[0])
                    e.currentTarget.value = ''
                  }}
                />
              </label>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="csv-texto" className="block text-xs font-medium text-foreground">
                Contenido CSV
              </label>
              <Textarea
                id="csv-texto"
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                rows={7}
                placeholder="email;formacion;edicion;cohorte;fecha_inicio;plataforma;enlace_acceso;acceso_activo"
                className="font-mono text-xs"
              />
              <p className="text-2xs text-muted-foreground">
                Acepta separador ; o ,. Cabeceras: email o sale_id, formacion, edicion, cohorte, fecha_inicio,
                plataforma, enlace_acceso, acceso_activo. Máximo 200 filas.
              </p>
            </div>
            {resultadoImport && (
              <div
                role="status"
                className={`space-y-2 rounded-lg border p-3 text-xs ${
                  resultadoImport.errores.length
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                }`}
              >
                <p className="font-medium">
                  {resultadoImport.creadas} creadas · {resultadoImport.actualizadas} actualizadas ·{' '}
                  {resultadoImport.errores.length} con error
                </p>
                {resultadoImport.errores.length > 0 && (
                  <ul className="max-h-32 space-y-1 overflow-y-auto text-foreground">
                    {resultadoImport.errores.map((er) => (
                      <li key={`${er.fila}-${er.error}`} className="text-xs">
                        Fila {er.fila}: {er.error}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              <button type="button" onClick={() => setImportAbierto(false)} className={CLASE_BOTON}>
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => void importarCsv()}
                disabled={importando}
                className={CLASE_BOTON_PRIMARIO}
              >
                {importando && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Importar CSV
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
