'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  CircleDashed,
  Download,
  Gift,
  Info,
  Plug,
  RefreshCw,
  Star,
  Users,
  Wallet,
} from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import {
  DEFINICIONES_KPI,
  SIN_COHORTE,
  type ConectorOrigenPanel,
  type EstadoConectorOrigen,
  type FilaCohorteKpi,
} from '@/lib/students/kpis'

type RespuestaPanel = {
  ok: true
  filas: FilaCohorteKpi[]
  conectores: ConectorOrigenPanel[]
  truncada: boolean
  generado_en: string
  total_alumnos: number
}

const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_ICONO =
  'inline-flex h-11 w-11 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9'

const CLASE_ESTADO: Record<EstadoConectorOrigen, string> = {
  conectado: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  credenciales: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  incompleto: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  sin_conexion: 'border-border bg-muted text-muted-foreground',
  manual: 'border-brand-500/40 bg-brand-500/10 text-brand-300',
}

const numero = (v: number | null, decimales = 2) =>
  v === null ? null : v.toLocaleString('es-ES', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })

const porcentaje = (v: number | null) =>
  v === null ? null : `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`

const media = (v: number | null) => (v === null ? null : `${numero(v, 2)} / 5`)

function Metrica({
  etiqueta,
  valor,
  base,
  destacada = false,
}: {
  etiqueta: string
  valor: string | null
  base: string
  destacada?: boolean
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${destacada ? 'border-brand-500/40 bg-brand-500/5' : 'border-border bg-card'}`}
    >
      <p className="text-xs font-medium text-muted-foreground">{etiqueta}</p>
      {valor === null ? (
        <p className="mt-1 text-base font-semibold text-muted-foreground">Sin datos</p>
      ) : (
        <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{valor}</p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">{base}</p>
    </div>
  )
}

function CargandoPanel() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Cargando panel de KPIs">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-7 w-20" />
            <Skeleton className="mt-2 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-4 h-40 w-full" />
      </div>
    </div>
  )
}

export default function KpisCohortePage() {
  const tenant = useTenant()
  const [datos, setDatos] = useState<RespuestaPanel | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [seleccion, setSeleccion] = useState<string | null>(null)
  const [guardandoPrioridad, setGuardandoPrioridad] = useState(false)
  const [descargando, setDescargando] = useState<string | null>(null)

  const recargar = useCallback(() => setRecarga((n) => n + 1), [])

  useEffect(() => {
    let cancelado = false
    setCargando(true)
    setError('')
    fetch(`/api/${tenant}/evergreen/students/kpis`)
      .then(async (res) => {
        const j = await res.json().catch(() => ({}))
        if (cancelado) return
        if (!res.ok || !j.ok) {
          setDatos(null)
          setError(j.error || 'No se pudo cargar el panel de KPIs.')
          return
        }
        const panel = j as RespuestaPanel
        setDatos(panel)
        setSeleccion((prev) =>
          prev && panel.filas.some((f) => f.clave === prev) ? prev : (panel.filas[0]?.clave ?? null)
        )
      })
      .catch(() => {
        if (cancelado) return
        setDatos(null)
        setError('Error de conexión. Inténtalo de nuevo.')
      })
      .finally(() => {
        if (!cancelado) setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [tenant, recarga])

  const descargarCsv = async (clave?: string) => {
    const id = clave ?? 'todas'
    setDescargando(id)
    try {
      const url = `/api/${tenant}/evergreen/students/kpis/export${clave ? `?cohorte=${encodeURIComponent(clave)}` : ''}`
      const res = await fetch(url)
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        toast.error(j.error || 'No se pudo exportar el CSV.')
        return
      }
      const blob = await res.blob()
      const enlace = document.createElement('a')
      const objectUrl = URL.createObjectURL(blob)
      const nombre = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]
      enlace.href = objectUrl
      enlace.download = nombre || 'kpis-cohortes.csv'
      document.body.appendChild(enlace)
      enlace.click()
      enlace.remove()
      URL.revokeObjectURL(objectUrl)
      if (res.headers.get('X-Exportacion-Truncada') === '1') {
        toast.warning('CSV descargado, pero la lectura se truncó: puede faltar alguna cohorte.')
      } else {
        toast.success('CSV descargado')
      }
    } catch {
      toast.error('Error de conexión al exportar el CSV.')
    } finally {
      setDescargando(null)
    }
  }

  const moverConector = async (indice: number, direccion: -1 | 1) => {
    if (!datos || guardandoPrioridad) return
    const destino = indice + direccion
    if (destino < 0 || destino >= datos.conectores.length) return
    const orden = [...datos.conectores]
    const movido = orden[indice]
    orden[indice] = orden[destino]
    orden[destino] = movido
    setGuardandoPrioridad(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/kpis/connectors`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prioridad: orden.map((c) => c.platform) }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.ok) {
        toast.error(j.error || 'No se pudo guardar la prioridad de conectores.')
        return
      }
      toast.success('Prioridad de conectores guardada')
      setDatos((prev) =>
        prev
          ? {
              ...prev,
              conectores: orden.map((c, i) => ({ ...c, prioridad: i + 1 })),
            }
          : prev
      )
    } catch {
      toast.error('Error de conexión al guardar la prioridad.')
    } finally {
      setGuardandoPrioridad(false)
    }
  }

  const fila = datos?.filas.find((f) => f.clave === seleccion) ?? null

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <BarChart3 className="h-6 w-6 shrink-0 text-brand-400" aria-hidden="true" /> KPIs por cohorte
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Resultado de cada programa y cohorte: activación, avance, éxito, riesgo, satisfacción, calidad, referidos e
            ingresos. Sin base no hay porcentaje: las celdas sin datos dicen «Sin datos», no cero.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/${tenant}/students`} className={CLASE_BOTON}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Alumnos
          </Link>
          <button type="button" onClick={recargar} disabled={cargando} className={CLASE_BOTON}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {cargando ? 'Actualizando…' : 'Actualizar'}
          </button>
          <button
            type="button"
            onClick={() => descargarCsv()}
            disabled={cargando || descargando !== null || !datos || datos.filas.length === 0}
            className={CLASE_BOTON_PRIMARIO}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {descargando === 'todas' ? 'Exportando…' : 'Exportar todo (CSV)'}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300"
        >
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error} No se muestran KPIs a cero como si no hubiera datos.
          </span>
          <button type="button" onClick={recargar} className={CLASE_BOTON}>
            Reintentar
          </button>
        </div>
      )}

      {cargando && !datos ? (
        <CargandoPanel />
      ) : !datos ? null : (
        <>
          {datos.truncada && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              La lectura se ha truncado por el límite de filas. Los KPIs pueden estar incompletos.
            </div>
          )}

          {datos.filas.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
              Aún no hay alumnos con formación en esta subcuenta. No se muestran KPIs a cero.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <label className="block w-full max-w-sm text-sm">
                  <span className="text-xs font-medium text-muted-foreground">Cohorte seleccionada</span>
                  <select
                    value={seleccion ?? ''}
                    onChange={(e) => setSeleccion(e.target.value)}
                    className="mt-1 min-h-11 w-full truncate rounded-md border border-border bg-card px-2.5 py-2 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm"
                  >
                    {datos.filas.map((f) => (
                      <option key={f.clave} value={f.clave}>
                        {f.programa} · {f.cohorte ?? SIN_COHORTE} ({f.alumnos} {f.alumnos === 1 ? 'alumno' : 'alumnos'})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-muted-foreground">
                    {datos.filas.length} {datos.filas.length === 1 ? 'cohorte' : 'cohortes'} · {datos.total_alumnos}{' '}
                    {datos.total_alumnos === 1 ? 'alumno' : 'alumnos'} · Generado{' '}
                    {new Date(datos.generado_en).toLocaleString('es-ES')}
                  </p>
                  {fila && (
                    <button
                      type="button"
                      onClick={() => descargarCsv(fila.clave)}
                      disabled={descargando !== null}
                      className={CLASE_BOTON}
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {descargando === fila.clave ? 'Exportando…' : 'CSV de esta cohorte'}
                    </button>
                  )}
                </div>
              </div>

              {fila && (
                <>
                  <section aria-labelledby="kpi-participacion">
                    <h2
                      id="kpi-participacion"
                      className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground"
                    >
                      <Users className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                      Participación y resultado · {fila.programa} · {fila.cohorte ?? SIN_COHORTE}
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                      <Metrica
                        etiqueta="Activación"
                        valor={porcentaje(fila.activacion)}
                        base={
                          fila.con_acceso > 0
                            ? `${fila.activados} de ${fila.con_acceso} con acceso entregado`
                            : 'Sin alumnos con acceso entregado'
                        }
                        destacada
                      />
                      <Metrica
                        etiqueta="Avance"
                        valor={porcentaje(fila.avance)}
                        base={`${fila.con_avance} de ${fila.alumnos} con algún hito de avance`}
                      />
                      <Metrica
                        etiqueta="Éxito"
                        valor={porcentaje(fila.exito)}
                        base={`${fila.exitos} de ${fila.alumnos} con primer resultado o etapa terminal`}
                      />
                      <Metrica
                        etiqueta="En riesgo"
                        valor={porcentaje(fila.riesgo)}
                        base={`${fila.en_riesgo} de ${fila.alumnos} con alertas de seguimiento`}
                      />
                      <Metrica
                        etiqueta="Recuperación"
                        valor={porcentaje(fila.recuperacion)}
                        base={
                          fila.en_riesgo > 0
                            ? `${fila.recuperados} de ${fila.en_riesgo} en riesgo con contacto «Reactivado»`
                            : 'Sin alumnos en riesgo'
                        }
                      />
                    </div>
                  </section>

                  <section aria-labelledby="kpi-calidad">
                    <h2 id="kpi-calidad" className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Star className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                      Satisfacción y calidad
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <Metrica
                        etiqueta="Satisfacción"
                        valor={media(fila.satisfaccion)}
                        base={`${fila.resenas_recibidas} ${fila.resenas_recibidas === 1 ? 'reseña recibida' : 'reseñas recibidas'}`}
                      />
                      <Metrica
                        etiqueta="NPS"
                        valor={fila.nps === null ? null : String(fila.nps)}
                        base={`${fila.nps_respuestas} ${fila.nps_respuestas === 1 ? 'respuesta' : 'respuestas'} en la ficha del alumno`}
                      />
                      <Metrica
                        etiqueta="Calidad de clases"
                        valor={media(fila.calidad_clases)}
                        base={`${fila.valoraciones_clases} ${fila.valoraciones_clases === 1 ? 'valoración' : 'valoraciones'}`}
                      />
                      <Metrica
                        etiqueta="Calidad de profesores"
                        valor={media(fila.calidad_profesores)}
                        base={`${fila.valoraciones_profesores} ${fila.valoraciones_profesores === 1 ? 'valoración' : 'valoraciones'}`}
                      />
                    </div>
                  </section>

                  <section aria-labelledby="kpi-negocio">
                    <h2 id="kpi-negocio" className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Wallet className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                      Referidos e ingresos
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      <div className="rounded-xl border border-border bg-card p-4">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                          <Gift className="h-3.5 w-3.5" aria-hidden="true" /> Referidos
                        </p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
                          {fila.referidos_registrados}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {fila.referidos_activos} con venta · {fila.referidos_pagados} pagados
                        </p>
                      </div>
                      <Metrica
                        etiqueta="Ingresos"
                        valor={fila.ingresos === null ? null : `${numero(fila.ingresos, 2)} €`}
                        base="Importe bruto de las ventas de alumnos de la cohorte (sin canceladas)"
                      />
                      <Metrica
                        etiqueta="Alumnos"
                        valor={String(fila.alumnos)}
                        base={`${fila.con_acceso} con acceso entregado`}
                      />
                    </div>
                  </section>
                </>
              )}

              <section aria-labelledby="tabla-cohortes" className="rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
                  <h2 id="tabla-cohortes" className="text-sm font-semibold text-foreground">
                    Todas las cohortes
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Pulsa una cohorte para ver sus tarjetas arriba. Referidos R/A/P: registrados / con venta / pagados.
                  </p>
                  <p className="w-full text-xs text-muted-foreground">
                    Desliza la tabla en horizontal para ver todas las columnas.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th scope="col" className="w-[220px] min-w-[220px] px-2.5 py-3 font-medium">
                          Cohorte
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Alumnos
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Activación
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Avance
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Éxito
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Riesgo
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Recuperación
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Satisfacción
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          NPS
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Clases
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Profesores
                        </th>
                        <th
                          scope="col"
                          className="whitespace-nowrap px-2.5 py-3 text-right font-medium"
                          title="Registrados / con venta / pagados"
                        >
                          Referidos R/A/P
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          Ingresos
                        </th>
                        <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-medium">
                          CSV
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {datos.filas.map((f) => (
                        <tr
                          key={f.clave}
                          className={`border-b border-border/60 last:border-b-0 ${
                            f.clave === seleccion ? 'bg-brand-500/5' : ''
                          }`}
                        >
                          <td className="w-[220px] min-w-[220px] px-2.5 py-2 align-top">
                            <button
                              type="button"
                              onClick={() => setSeleccion(f.clave)}
                              aria-pressed={f.clave === seleccion}
                              className="flex min-h-11 w-full flex-col items-start justify-center rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
                            >
                              <span className="font-medium text-foreground">{f.programa}</span>
                              <span className="text-xs text-muted-foreground">{f.cohorte ?? SIN_COHORTE}</span>
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{f.alumnos}</td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {porcentaje(f.activacion) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {porcentaje(f.avance) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {porcentaje(f.exito) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {porcentaje(f.riesgo) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {porcentaje(f.recuperacion) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {media(f.satisfaccion) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {f.nps === null ? <span className="text-muted-foreground">Sin datos</span> : f.nps}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {media(f.calidad_clases) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {media(f.calidad_profesores) ?? <span className="text-muted-foreground">Sin datos</span>}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {f.referidos_registrados} / {f.referidos_activos} / {f.referidos_pagados}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                            {f.ingresos === null ? (
                              <span className="text-muted-foreground">Sin datos</span>
                            ) : (
                              `${numero(f.ingresos, 2)} €`
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => descargarCsv(f.clave)}
                              disabled={descargando !== null}
                              aria-label={`Descargar CSV de ${f.programa} · ${f.cohorte ?? SIN_COHORTE}`}
                              className={CLASE_BOTON_ICONO}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          <section aria-labelledby="conectores-origen" className="rounded-xl border border-border bg-card">
            <div className="border-b border-border p-4">
              <h2 id="conectores-origen" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Plug className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                Conectores de origen por prioridad
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                La prioridad se guarda por subcuenta. El estado se lee de las claves configuradas en Configuración →
                Integraciones; aquí no se guardan ni se muestran secretos. Si un origen no está conectado, todo sigue
                funcionando con enlaces manuales, hub e importación CSV.
              </p>
            </div>
            <ul className="divide-y divide-border">
              {datos.conectores.map((c, i) => (
                <li key={c.platform} className="flex flex-wrap items-start gap-x-4 gap-y-3 p-4">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-bold tabular-nums text-foreground"
                      aria-label={`Prioridad ${c.prioridad}`}
                    >
                      {c.prioridad}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moverConector(i, -1)}
                        disabled={i === 0 || guardandoPrioridad}
                        aria-label={`Subir ${c.etiqueta}`}
                        title={`Subir ${c.etiqueta}`}
                        className={CLASE_BOTON_ICONO}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moverConector(i, 1)}
                        disabled={i === datos.conectores.length - 1 || guardandoPrioridad}
                        aria-label={`Bajar ${c.etiqueta}`}
                        title={`Bajar ${c.etiqueta}`}
                        className={CLASE_BOTON_ICONO}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{c.etiqueta}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-2xs ${CLASE_ESTADO[c.estado]}`}>
                        {c.estado === 'conectado' && (
                          <CheckCircle2 className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        )}
                        {c.estado === 'manual' && <Info className="mr-1 inline h-3 w-3" aria-hidden="true" />}
                        {c.estado === 'sin_conexion' && (
                          <CircleDashed className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        )}
                        {c.estado === 'incompleto' && (
                          <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden="true" />
                        )}
                        {c.estado === 'credenciales' && <Info className="mr-1 inline h-3 w-3" aria-hidden="true" />}
                        {c.estado_etiqueta}
                      </span>
                      <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-2xs text-muted-foreground">
                        {c.formaciones} {c.formaciones === 1 ? 'formación' : 'formaciones'}
                      </span>
                      {(c.con_contrato || c.estado !== 'manual') && (
                        <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-2xs text-muted-foreground">
                          {c.con_contrato ? 'Con contrato' : 'Sin contrato todavía'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{c.descripcion}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {c.estado !== 'manual' && c.estado !== 'conectado' && c.estado !== 'credenciales' && (
                        <span className="text-amber-300">
                          Faltan claves: {c.claves_faltantes.join(', ') || 'revisar integración'}
                        </span>
                      )}
                      {c.estado === 'credenciales' && (
                        <span>Sin conector de origen con contrato todavía: se usan enlaces manuales, hub y CSV.</span>
                      )}
                      {c.webhook_listo !== null && (
                        <span>Webhook entrante: {c.webhook_listo ? 'configurado' : 'pendiente'}</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <details className="rounded-xl border border-border bg-card p-4">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9">
              <Info className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
              Cómo se calcula cada KPI
            </summary>
            <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
              {DEFINICIONES_KPI.map((d) => (
                <li key={d.clave}>
                  <span className="font-medium text-foreground">{d.etiqueta}:</span> {d.detalle}
                </li>
              ))}
              <li>
                Las ventas canceladas no cuentan como alumnos ni como ingresos. Los porcentajes sin base se muestran
                como «Sin datos» y el CSV deja la celda vacía.
              </li>
            </ul>
          </details>
        </>
      )}
    </div>
  )
}
