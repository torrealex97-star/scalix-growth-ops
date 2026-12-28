'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ChevronDown, KeyRound, Plus, RefreshCw } from 'lucide-react'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  type AccionFila,
  type Tono,
} from '@/components/cobros/tabla'
import { CuentasApifyPanel } from '@/components/colaboraciones/CuentasApifyPanel'
import { FormularioBusqueda } from '@/components/colaboraciones/FormularioBusqueda'
import { ProspectoDetalle, type ProspectoDetalleDatos } from '@/components/colaboraciones/ProspectoDetalle'
import {
  BarraFila,
  EmbudoCinta,
  Iniciales,
  Plegado,
  PrimerPaso,
  Tarjeta,
  parteDe,
} from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchBox } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import type { CuentaApifyPublica } from '@/lib/colaboraciones/apify-cuentas'
import {
  CANALES_CONTACTO,
  CANAL_CONTACTO_LABEL,
  ESTADOS_PROSPECTO,
  ESTADO_PROSPECTO_LABEL,
  PLATAFORMAS_COLAB,
  PLATAFORMA_LABEL,
  TIPOS_COLABORADOR,
  TIPO_LABEL,
  type EstadoProspecto,
  type PlataformaColab,
  type TipoColaborador,
} from '@/lib/colaboraciones/tipos'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { formatNumber, haceDias } from '@/lib/utils'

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

const ROLES_PERMITIDOS = ['admin', 'director', 'manager', 'marketing', 'setter']

const TONO_ESTADO: Record<EstadoProspecto, Tono> = {
  nuevo: 'gris',
  cualificado: 'gris',
  contactado: 'gris',
  respondido: 'marca',
  reunion: 'marca',
  ganado: 'verde',
  descartado: 'gris',
}

const JOB_ESTADO_LABEL: Record<JobBusqueda['estado'], string> = {
  pendiente: 'En cola',
  procesando: 'Procesando',
  completada: 'Completada',
  fallida: 'Fallida',
  abortada: 'Abortada',
}

const TONO_JOB: Record<JobBusqueda['estado'], Tono> = {
  pendiente: 'gris',
  procesando: 'marca',
  completada: 'gris',
  fallida: 'rojo',
  abortada: 'gris',
}

/** Los dos estados anteriores a escribir a la persona. El servidor los admite juntos. */
const POR_ESCRIBIR = 'nuevo,cualificado'
/** Con menos escritas, el porcentaje de respuesta cambia demasiado con una sola persona. */
const MUESTRA_CORTA = 10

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

const ultimoPaso = (p: ProspectoDetalleDatos) => p.alta_at ?? p.reunion_at ?? p.respondido_at ?? p.fecha_contacto

function fechaPaso(iso: string | null): string {
  if (!iso) return '—'
  return Date.now() - new Date(iso).getTime() > 7 * 86_400_000 ? formatoFecha(iso) : haceDias(iso)
}

const filtroClass =
  'min-h-10 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

function SelectorEstado({
  prospecto,
  disabled,
  onCambio,
}: {
  prospecto: ProspectoDetalleDatos
  disabled: boolean
  onCambio: (e: EstadoProspecto) => void
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Estado de ${prospecto.nombre}: ${ESTADO_PROSPECTO_LABEL[prospecto.estado]}. Cambiar`}
          className="inline-flex items-center gap-1 rounded-md disabled:opacity-60"
        >
          <Estado tono={TONO_ESTADO[prospecto.estado]}>{ESTADO_PROSPECTO_LABEL[prospecto.estado]}</Estado>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-1">
        {ESTADOS_PROSPECTO.map((e) => (
          <button
            key={e}
            type="button"
            aria-pressed={e === prospecto.estado}
            onClick={() => {
              setAbierto(false)
              if (e !== prospecto.estado) onCambio(e)
            }}
            className="block w-full rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted aria-pressed:text-brand-400"
          >
            {ESTADO_PROSPECTO_LABEL[e]}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export default function BuscarColaboracionesPage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const permitido = !!sesion?.rol && ROLES_PERMITIDOS.includes(sesion.rol)
  const puedeAlta = sesion?.rol === 'admin' || sesion?.rol === 'director'
  const esSetter = sesion?.rol === 'setter'

  const [datos, setDatos] = useState<DatosListado | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filtros, setFiltros] = useState<FiltrosListado>(FILTROS_INICIALES)
  const [busqueda, setBusqueda] = useState('')
  const [detalle, setDetalle] = useState<ProspectoDetalleDatos | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [cuentasAbierto, setCuentasAbierto] = useState(false)
  const [formAbierto, setFormAbierto] = useState(false)
  const [estadosAbierto, setEstadosAbierto] = useState(false)
  const primeraCarga = useRef(true)
  const pedido = useRef<AbortController | null>(null)

  const cargar = useCallback(
    async (reconciliar = false) => {
      if (!permitido) return
      pedido.current?.abort()
      const ac = new AbortController()
      pedido.current = ac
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
          signal: ac.signal,
        })
        const payload = (await res.json().catch(() => null)) as (DatosListado & { error?: string }) | null
        if (!res.ok || !payload || payload.error) {
          throw new Error(payload?.error || `HTTP ${res.status}`)
        }
        if (ac.signal.aborted) return
        setDatos(payload)
        setError(null)
      } catch (e) {
        if (ac.signal.aborted) return
        setError(e instanceof Error ? e.message : 'No se pudo leer la búsqueda de colaboraciones')
      } finally {
        if (pedido.current === ac) setCargando(false)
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

  useEffect(() => () => pedido.current?.abort(), [])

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

  const cambiarEstado = (estado: string) => setFiltros((f) => ({ ...f, estado }))
  const contestan = porPlataforma
    .filter((f) => f.contactados > 0)
    .map((f) => ({ ...f, tasa: (f.respondidos / f.contactados) * 100 }))
    .sort((a, b) => b.tasa - a.tasa)
  const mejorTasa = Math.max(1, ...contestan.map((f) => f.tasa))
  const filtrosPuestos = [
    filtros.plataforma !== 'todas',
    filtros.tipo !== 'todos',
    filtros.canal !== 'todos',
    filtros.pais.trim() !== '',
    filtros.conEmail,
    filtros.orden !== 'recientes',
  ].filter(Boolean).length
  const otrosEstados = ESTADOS_PROSPECTO.filter((e) => ['reunion', 'ganado', 'descartado'].includes(e))
  const enOtroEstado = otrosEstados.find((e) => e === filtros.estado)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Buscar colaboraciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿A quién escribo hoy y quién acaba entrando?</p>
        </div>
        <div className="flex items-center gap-2">
          <MenuFila
            etiqueta="Más opciones"
            className="h-9 w-9 border border-border bg-card"
            acciones={[
              ...(esSetter
                ? []
                : [
                    {
                      texto: `Cuentas de Apify (${cuentasActivas})`,
                      onClick: () => setCuentasAbierto(true),
                      disabled: !datos,
                    },
                  ]),
              { texto: 'Actualizar', onClick: () => void cargar(true), disabled: cargando },
            ]}
          />
          <Button onClick={abrirNuevaBusqueda} disabled={esSetter && datos !== null && !datos.configurado}>
            <Plus className="h-4 w-4" aria-hidden /> Nueva búsqueda
          </Button>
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
            {esSetter ? (
              <p className="mt-2 text-xs text-muted-foreground">
                La conexión la gestiona dirección: avísales para que conecten una cuenta.
              </p>
            ) : (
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
            )}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-400"
        >
          No se pudo leer la búsqueda de colaboraciones: {error}. No se muestran cifras parciales.
          <Button size="sm" variant="outline" onClick={() => void cargar(true)}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Reintentar
          </Button>
        </div>
      )}

      {formAbierto && (
        <FormularioBusqueda
          tenant={tenant}
          configurado={Boolean(datos?.configurado)}
          cuentasActivas={cuentasActivas}
          onOcultar={() => setFormAbierto(false)}
          onLanzada={() => {
            setFormAbierto(false)
            void cargar(true)
          }}
        />
      )}

      {!datos && cargando && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {datos && !error && total === 0 && datos.configurado && !formAbierto && (
        <PrimerPaso
          titulo={datos.jobs.length > 0 ? 'Tus búsquedas aún no han traído a nadie' : 'Todavía no has buscado a nadie'}
          accion={<Button onClick={abrirNuevaBusqueda}>Abrir nueva búsqueda</Button>}
        >
          Elige una plataforma, un tema y un país. Los perfiles que encuentre aparecerán aquí para que decidas a quién
          escribir.
        </PrimerPaso>
      )}

      {datos && !error && total > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
            <Tarjeta titulo="De encontrada a colaboradora" nota="todas tus búsquedas">
              <EmbudoCinta
                etapas={[
                  { nombre: 'Perfiles', valor: totales.total, detalle: 'encontrados' },
                  {
                    nombre: 'Escritas',
                    valor: totales.contactados,
                    detalle: parteDe(totales.contactados, totales.total, 'del total'),
                  },
                  {
                    nombre: 'Responden',
                    valor: totales.respondidos,
                    detalle: parteDe(totales.respondidos, totales.contactados, 'de escritas'),
                  },
                  {
                    nombre: 'Reunión',
                    valor: totales.reuniones,
                    detalle: parteDe(totales.reuniones, totales.contactados, 'de escritas'),
                  },
                  {
                    nombre: 'Entraron',
                    valor: totales.altas,
                    detalle: parteDe(totales.altas, totales.contactados, 'de escritas'),
                  },
                ]}
              />
            </Tarjeta>
            <Tarjeta titulo="Dónde contestan más" nota="de cada 100 escritas">
              {contestan.length === 0 ? (
                <p className="py-14 text-center text-sm text-muted-foreground">Aún no has escrito a nadie.</p>
              ) : (
                <>
                  <ul className="mt-5 space-y-3.5">
                    {contestan.map((f) => (
                      <BarraFila
                        key={f.plataforma}
                        etiqueta={PLATAFORMA_LABEL[f.plataforma]}
                        pct={(f.tasa / mejorTasa) * 100}
                        apagada={f.contactados < MUESTRA_CORTA}
                      >
                        <b className="text-foreground">{Math.round(f.tasa)}</b> · {formatNumber(f.respondidos)} de{' '}
                        {formatNumber(f.contactados)}
                      </BarraFila>
                    ))}
                  </ul>
                  {contestan.some((f) => f.contactados < MUESTRA_CORTA) && (
                    <p className="mt-4 text-xs text-muted-foreground">
                      En gris, con menos de {MUESTRA_CORTA} escritas: tómalo con calma.
                    </p>
                  )}
                </>
              )}
            </Tarjeta>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Chips
                etiqueta="Filtrar por estado"
                valor={filtros.estado}
                onCambio={cambiarEstado}
                opciones={[
                  { key: 'todos', label: 'Todas', n: total },
                  {
                    key: POR_ESCRIBIR,
                    label: 'Por escribir',
                    n: (conteos.nuevo ?? 0) + (conteos.cualificado ?? 0),
                  },
                  { key: 'contactado', label: 'Escritas', n: conteos.contactado ?? 0 },
                  { key: 'respondido', label: 'Responden', n: conteos.respondido ?? 0 },
                ]}
              />
              <Popover open={estadosAbierto} onOpenChange={setEstadosAbierto}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs ${
                      enOtroEstado
                        ? 'border-brand-600 bg-brand-600 font-medium text-white'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {enOtroEstado
                      ? `${ESTADO_PROSPECTO_LABEL[enOtroEstado]} (${conteos[enOtroEstado] ?? 0})`
                      : 'Más estados'}
                    <ChevronDown className="h-3 w-3" aria-hidden />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-48 p-1">
                  {otrosEstados.map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => {
                        setEstadosAbierto(false)
                        cambiarEstado(e)
                      }}
                      className="flex w-full justify-between rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted"
                    >
                      {ESTADO_PROSPECTO_LABEL[e]}
                      <span className="tabular-nums text-muted-foreground">{conteos[e] ?? 0}</span>
                    </button>
                  ))}
                </PopoverContent>
              </Popover>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <SearchBox
                value={busqueda}
                onChange={setBusqueda}
                placeholder="Nombre, usuario o nicho"
                className="min-w-0 flex-1 sm:w-64"
              />
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline">
                    Filtros{filtrosPuestos > 0 && ` (${filtrosPuestos})`}
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 space-y-2.5 p-3">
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
                  <select
                    value={filtros.orden}
                    onChange={(e) => setFiltros((f) => ({ ...f, orden: e.target.value }))}
                    aria-label="Ordenar"
                    className={filtroClass}
                  >
                    <option value="recientes">Más recientes primero</option>
                    <option value="nombre">Por nombre</option>
                    <option value="seguidores">Más seguidores primero</option>
                  </select>
                  <label className="flex min-h-9 items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={filtros.conEmail}
                      onChange={(e) => setFiltros((f) => ({ ...f, conEmail: e.target.checked }))}
                      className="h-4 w-4 accent-brand-600"
                    />
                    Solo con email
                  </label>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {(hayFiltrosActivos || totalFiltrado > datos.limiteListado) && (
            <p className="text-xs text-muted-foreground">
              {hayFiltrosActivos &&
                `${formatNumber(totalFiltrado)} con estos filtros, de ${formatNumber(total)} en total. `}
              {totalFiltrado > datos.limiteListado &&
                `Se muestran ${formatNumber(datos.limiteListado)}: afina con los filtros. `}
              {hayFiltrosActivos && (
                <button type="button" onClick={limpiarFiltros} className="text-brand-400 hover:underline">
                  Limpiar filtros
                </button>
              )}
            </p>
          )}

          <Tabla
            columnas={['Perfil', 'Seguidores', 'Nicho y país', 'Cómo escribirle', 'Estado', 'Último paso', '']}
            minimo="min-w-[980px]"
          >
            {datos.prospects.length === 0 && (
              <FilaVacia columnas={7}>
                No hay nadie con estos filtros. Prueba a limpiarlos o lanza otra búsqueda.
              </FilaVacia>
            )}
            {datos.prospects.map((p) => {
              const abrir = () => setDetalle(p)
              const vias = [
                p.email && { texto: 'Email', href: `mailto:${p.email}`, titulo: p.email },
                p.telefono && { texto: 'Teléfono', href: `tel:${p.telefono}`, titulo: p.telefono },
                p.url_perfil && { texto: 'Perfil', href: p.url_perfil, titulo: 'Abrir su perfil' },
              ].filter((v): v is { texto: string; href: string; titulo: string } => !!v)
              const acciones: (AccionFila | false)[] = [
                { texto: 'Abrir', onClick: abrir },
                !!p.crm_contact_id && {
                  texto: 'Ver su ficha en Contactos',
                  href: `/${tenant}/crm/contactos/${p.crm_contact_id}`,
                },
                !p.crm_contact_id && {
                  texto: 'Pasar a Contactos',
                  onClick: () => void enviarAlCrm(p),
                  disabled: guardando,
                },
                p.estado !== 'descartado' && {
                  texto: 'Descartar',
                  onClick: () => void actualizarProspecto(p.id, { estado: 'descartado' }, true),
                  peligro: true,
                  disabled: guardando,
                },
              ]
              return (
                <FilaFicha key={p.id} href={null} onAbrir={abrir}>
                  <td className="max-w-[18rem] p-3">
                    <div className="flex items-center gap-3">
                      <Iniciales nombre={p.nombre} />
                      <Persona
                        href={null}
                        onAbrir={abrir}
                        nombre={p.nombre}
                        detalle={[
                          PLATAFORMA_LABEL[p.plataforma],
                          p.handle ? `@${p.handle.replace(/^@/, '')}` : TIPO_LABEL[p.tipo],
                        ].join(' · ')}
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap p-3 tabular-nums">{formatoSeguidores(p.seguidores)}</td>
                  <td className="max-w-[14rem] p-3">
                    <span className="line-clamp-1">
                      {[p.nicho, p.pais || p.ciudad].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap p-3">
                    {vias.length === 0
                      ? '—'
                      : vias.slice(0, 2).map((v, i) => (
                          <span key={v.texto}>
                            {i > 0 && ' · '}
                            <a
                              href={v.href}
                              title={v.titulo}
                              {...(v.texto === 'Perfil' && { target: '_blank', rel: 'noopener noreferrer' })}
                              className="hover:text-brand-400 hover:underline"
                            >
                              {v.texto}
                            </a>
                          </span>
                        ))}
                  </td>
                  <td className="p-3">
                    <SelectorEstado
                      prospecto={p}
                      disabled={guardando}
                      onCambio={(estado) => void actualizarProspecto(p.id, { estado }, true)}
                    />
                  </td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">{fechaPaso(ultimoPaso(p))}</td>
                  <td className="p-3 text-right">
                    <MenuFila etiqueta={`Más de ${p.nombre}`} acciones={acciones} />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}

      {datos && datos.jobs.length > 0 && (
        <Plegado
          titulo="Búsquedas hechas"
          resumen={`Última ${fechaPaso(datos.jobs[0].created_at)}${datos.jobs[0].estado === 'completada' ? ` · ${formatNumber(datos.jobs[0].resultados)} perfiles` : ` · ${JOB_ESTADO_LABEL[datos.jobs[0].estado].toLowerCase()}`}`}
        >
          <div className="p-4 pt-0">
            <p className="pb-3 text-xs text-muted-foreground">
              Los resultados entran solos en la lista. Pulsa Actualizar en el menú de arriba para verlos.
            </p>
            <ul className="divide-y divide-border">
              {datos.jobs.map((job) => (
                <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block truncate text-foreground">
                      {[job.input_json?.palabrasClave || 'Sin tema', job.input_json?.pais].filter(Boolean).join(' · ')}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {PLATAFORMA_LABEL[job.plataforma] ?? job.plataforma} · {TIPO_LABEL[job.tipo] ?? job.tipo} ·{' '}
                      {formatoFecha(job.created_at)}
                    </span>
                  </span>
                  {job.estado === 'completada' && (
                    <span className="tabular-nums text-muted-foreground">{formatNumber(job.resultados)} perfiles</span>
                  )}
                  <Estado tono={TONO_JOB[job.estado]}>{JOB_ESTADO_LABEL[job.estado]}</Estado>
                  {job.error && <span className="w-full text-xs text-red-400">{job.error}</span>}
                </li>
              ))}
            </ul>
          </div>
        </Plegado>
      )}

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

      {!esSetter && (
        <CuentasApifyPanel
          tenant={tenant}
          open={cuentasAbierto}
          onOpenChange={setCuentasAbierto}
          cuentas={cuentas}
          onChanged={() => cargar(false)}
        />
      )}
    </div>
  )
}
