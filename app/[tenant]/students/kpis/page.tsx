'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Download, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Estado, FilaFicha, MenuFila, Persona, TONO, Tabla, type Tono } from '@/components/cobros/tabla'
import { Aviso, BarraFila, Plegado, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { formatCurrency } from '@/lib/utils'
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

const TONO_ESTADO: Record<EstadoConectorOrigen, Tono> = {
  conectado: 'verde',
  credenciales: 'gris',
  incompleto: 'ambar',
  sin_conexion: 'gris',
  manual: 'gris',
}

const numero = (v: number | null, decimales = 2) =>
  v === null ? null : v.toLocaleString('es-ES', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })

const porcentaje = (v: number | null) =>
  v === null ? null : `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`

const media = (v: number | null) => (v === null ? null : `${numero(v, 2)} / 5`)

const cuantos = (n: number, uno: string, varios: string) => (n === 0 ? null : `${n} ${n === 1 ? uno : varios}`)

function CargandoPanel() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Cargando panel de KPIs">
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
    </div>
  )
}

/** Una nota con cuántas opiniones la sostienen. Sin opiniones no hay nota: no es un cero. */
function Nota({ texto, valor, base }: { texto: string; valor: string | null; base: string | null }) {
  return (
    <div className="flex items-baseline gap-3 text-sm">
      <dt>
        {texto}
        {base && <span className="ml-2 text-xs text-muted-foreground">{base}</span>}
      </dt>
      <dd className={`ml-auto tabular-nums ${valor === null ? 'text-muted-foreground' : 'font-semibold'}`}>
        {valor ?? 'Sin datos'}
      </dd>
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

  const camino = fila
    ? [
        {
          k: 'Han entrado',
          pct: fila.activacion,
          n: fila.activados,
          de: fila.con_acceso,
          vacio: 'Sin accesos',
        },
        { k: 'Avanzan', pct: fila.avance, n: fila.con_avance, de: fila.alumnos },
        { k: 'Con resultado', pct: fila.exito, n: fila.exitos, de: fila.alumnos },
      ]
    : []

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">KPIs por cohorte</h1>
          <p className="mt-1 text-sm text-muted-foreground">Si los clientes entran, avanzan y consiguen resultados</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={recargar} disabled={cargando}>
            <RefreshCw /> {cargando ? 'Actualizando…' : 'Actualizar'}
          </Button>
          <Button
            variant="outline"
            onClick={() => descargarCsv()}
            disabled={cargando || descargando !== null || !datos || datos.filas.length === 0}
          >
            <Download /> {descargando === 'todas' ? 'Exportando…' : 'Exportar todo (CSV)'}
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar los KPIs"
            accion={
              <Button variant="outline" onClick={recargar}>
                Reintentar
              </Button>
            }
          >
            {error}
          </Aviso>
        </div>
      )}

      {cargando && !datos ? (
        <CargandoPanel />
      ) : !datos ? null : (
        <>
          {datos.truncada && (
            <div role="status">
              <Aviso titulo="Puede faltar alguna cohorte">
                Hay demasiados clientes para leerlos todos de una vez: estas cifras pueden quedarse cortas.
              </Aviso>
            </div>
          )}

          {datos.filas.length === 0 ? (
            <PrimerPaso
              titulo="Aún no hay clientes con formación"
              accion={
                <Button asChild>
                  <Link href={`/${tenant}/students/formaciones`}>Ir a Formaciones y hubs</Link>
                </Button>
              }
            >
              Cuando crees la formación de tus clientes, aquí verás qué cohortes avanzan y cuáles se quedan paradas.
            </PrimerPaso>
          ) : (
            <>
              {fila && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">
                        {fila.programa}{' '}
                        <span className="font-normal text-muted-foreground">· {fila.cohorte ?? SIN_COHORTE}</span>
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {fila.alumnos === 1 ? '1 cliente' : `${fila.alumnos} clientes`} ·{' '}
                        {fila.con_acceso === 1 ? '1 con acceso entregado' : `${fila.con_acceso} con acceso entregado`}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => descargarCsv(fila.clave)}
                      disabled={descargando !== null}
                    >
                      <Download /> {descargando === fila.clave ? 'Exportando…' : 'CSV de esta cohorte'}
                    </Button>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Tarjeta titulo="Hasta dónde llegan">
                      <ul className="mt-5 space-y-4">
                        {camino.map((c) => (
                          <BarraFila key={c.k} etiqueta={c.k} pct={c.pct ?? 0}>
                            {c.pct === null ? (c.vacio ?? 'Sin datos') : `${c.n} de ${c.de}`}
                          </BarraFila>
                        ))}
                      </ul>
                      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4">
                        {[
                          {
                            k: 'Activos en 48 h',
                            pct: fila.activacion_48h,
                            n: fila.activados_48h,
                            de: fila.con_base_48h,
                          },
                          {
                            k: 'Activos en 7 días',
                            pct: fila.activacion_7d,
                            n: fila.activados_7d,
                            de: fila.con_base_7d,
                          },
                        ].map((m) => (
                          <div key={m.k}>
                            <p className="text-xs text-muted-foreground">{m.k}</p>
                            <p
                              className={`mt-1 text-sm tabular-nums ${m.pct === null ? 'text-muted-foreground' : 'font-semibold'}`}
                            >
                              {porcentaje(m.pct) ?? 'Sin datos'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {m.pct === null ? 'Sin base suficiente' : `${m.n} de ${m.de}`}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="mt-6 flex items-start gap-3 border-t border-border pt-4 text-sm">
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                          style={{ background: fila.en_riesgo > 0 ? TONO.ambar : TONO.verde }}
                          aria-hidden
                        />
                        <p>
                          {fila.en_riesgo === 0 ? (
                            'Nadie en riesgo ahora mismo.'
                          ) : (
                            <>
                              <strong>
                                {fila.en_riesgo} de {fila.alumnos}
                              </strong>{' '}
                              en riesgo.{' '}
                              {fila.recuperados === 0
                                ? 'Ninguno ha vuelto todavía.'
                                : `${fila.recuperados} ${fila.recuperados === 1 ? 'ha vuelto' : 'han vuelto'} tras escribirles.`}{' '}
                              <Link href={`/${tenant}/students/atencion`} className="text-brand-400 hover:underline">
                                Ver a quién escribir
                              </Link>
                            </>
                          )}
                        </p>
                      </div>
                    </Tarjeta>
                    <Tarjeta titulo="Qué opinan y qué aportan">
                      <dl className="mt-5 space-y-3">
                        <Nota
                          texto="Reseñas"
                          valor={media(fila.satisfaccion)}
                          base={cuantos(fila.resenas_recibidas, 'reseña', 'reseñas')}
                        />
                        <Nota
                          texto="Clases"
                          valor={media(fila.calidad_clases)}
                          base={cuantos(fila.valoraciones_clases, 'valoración', 'valoraciones')}
                        />
                        <Nota
                          texto="Profesores"
                          valor={media(fila.calidad_profesores)}
                          base={cuantos(fila.valoraciones_profesores, 'valoración', 'valoraciones')}
                        />
                        <Nota
                          texto="Lo recomendarían (NPS)"
                          valor={fila.nps === null ? null : String(fila.nps)}
                          base={cuantos(fila.nps_respuestas, 'respuesta', 'respuestas')}
                        />
                      </dl>
                      <dl className="mt-4 space-y-3 border-t border-border pt-4">
                        <Nota
                          texto="Vendido"
                          valor={fila.ingresos === null ? null : formatCurrency(fila.ingresos)}
                          base="sin canceladas"
                        />
                        <Nota
                          texto="Referidos"
                          valor={String(fila.referidos_registrados)}
                          base={
                            fila.referidos_registrados > 0
                              ? `${fila.referidos_activos} con venta · ${fila.referidos_pagados} pagados`
                              : null
                          }
                        />
                      </dl>
                    </Tarjeta>
                  </div>
                </div>
              )}

              <section aria-labelledby="tabla-cohortes" className="space-y-3">
                <h2 id="tabla-cohortes" className="text-sm font-semibold text-foreground">
                  Todas las cohortes
                </h2>
                <Tabla
                  columnas={[
                    'Cohorte',
                    'Clientes',
                    'Han entrado',
                    'Activos 48 h',
                    'Activos 7 días',
                    'Avanzan',
                    'Con resultado',
                    'En riesgo',
                    'NPS',
                    'Vendido',
                    '',
                  ]}
                  minimo="min-w-[1050px]"
                >
                  {datos.filas.map((f) => (
                    <FilaFicha
                      key={f.clave}
                      href={null}
                      onAbrir={() => setSeleccion(f.clave)}
                      aria-selected={f.clave === seleccion}
                      className={f.clave === seleccion ? 'bg-foreground/[0.04]' : ''}
                    >
                      <td className="max-w-64 p-3">
                        <Persona
                          href={null}
                          onAbrir={() => setSeleccion(f.clave)}
                          nombre={f.programa}
                          detalle={f.cohorte ?? SIN_COHORTE}
                        />
                      </td>
                      <td className="p-3 tabular-nums">{f.alumnos}</td>
                      <td className="p-3 tabular-nums">
                        {porcentaje(f.activacion) ?? <span className="text-muted-foreground">Sin datos</span>}
                      </td>
                      <td
                        className="p-3 tabular-nums"
                        title={
                          f.activacion_48h === null
                            ? 'Sin base madura de 48 h'
                            : `${f.activados_48h} de ${f.con_base_48h}`
                        }
                      >
                        {porcentaje(f.activacion_48h) ?? <span className="text-muted-foreground">Sin datos</span>}
                      </td>
                      <td
                        className="p-3 tabular-nums"
                        title={
                          f.activacion_7d === null
                            ? 'Sin base madura de 7 días'
                            : `${f.activados_7d} de ${f.con_base_7d}`
                        }
                      >
                        {porcentaje(f.activacion_7d) ?? <span className="text-muted-foreground">Sin datos</span>}
                      </td>
                      {[f.avance, f.exito, f.riesgo].map((v, i) => (
                        <td key={i} className="p-3 tabular-nums">
                          {porcentaje(v) ?? <span className="text-muted-foreground">Sin datos</span>}
                        </td>
                      ))}
                      <td className="p-3 tabular-nums">
                        {f.nps ?? <span className="text-muted-foreground">Sin datos</span>}
                      </td>
                      <td className="p-3 tabular-nums">
                        {f.ingresos === null ? (
                          <span className="text-muted-foreground">Sin datos</span>
                        ) : (
                          formatCurrency(f.ingresos)
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <MenuFila
                          etiqueta={`Acciones de ${f.programa} · ${f.cohorte ?? SIN_COHORTE}`}
                          acciones={[
                            {
                              texto: 'Descargar CSV',
                              onClick: () => void descargarCsv(f.clave),
                              disabled: descargando !== null,
                            },
                          ]}
                        />
                      </td>
                    </FilaFicha>
                  ))}
                </Tabla>
              </section>
            </>
          )}

          <Plegado id="conectores-origen" titulo="De dónde llegan las formaciones" resumen="Orden y conexión">
            <p className="px-4 pt-3 text-xs text-muted-foreground">
              Si un cliente está en varias plataformas, manda la primera de la lista. Sin conexión todo sigue
              funcionando con enlaces y CSV.{' '}
              <Link href={`/${tenant}/settings/integraciones`} className="text-brand-400 hover:underline">
                Conectar plataformas
              </Link>
            </p>
            <ul className="divide-y divide-border">
              {datos.conectores.map((c, i) => (
                <li key={c.platform} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <span
                    className="w-4 text-sm tabular-nums text-muted-foreground"
                    aria-label={`Prioridad ${c.prioridad}`}
                  >
                    {c.prioridad}
                  </span>
                  <div className="min-w-0 flex-1 basis-52">
                    <h3 className="text-sm font-medium text-foreground">{c.etiqueta}</h3>
                    <p className="text-xs text-muted-foreground">
                      {c.formaciones === 1 ? '1 formación' : `${c.formaciones} formaciones`}
                      {c.webhook_listo !== null && (
                        <span> · Webhook entrante: {c.webhook_listo ? 'configurado' : 'pendiente'}</span>
                      )}
                    </p>
                  </div>
                  <Estado tono={TONO_ESTADO[c.estado]}>{c.estado_etiqueta}</Estado>
                  <div className="flex items-center">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => moverConector(i, -1)}
                      disabled={i === 0 || guardandoPrioridad}
                      aria-label={`Subir ${c.etiqueta}`}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => moverConector(i, 1)}
                      disabled={i === datos.conectores.length - 1 || guardandoPrioridad}
                      aria-label={`Bajar ${c.etiqueta}`}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Plegado>

          <Plegado titulo="Cómo se calcula cada KPI">
            <ul className="space-y-2 p-4 text-xs text-muted-foreground">
              {DEFINICIONES_KPI.map((d) => (
                <li key={d.clave}>
                  <span className="font-medium text-foreground">{d.etiqueta}:</span> {d.detalle}
                </li>
              ))}
              <li>
                Las ventas canceladas no cuentan como clientes ni como ingresos. Sin base se dice «Sin datos» y el CSV
                deja la celda vacía.
              </li>
            </ul>
          </Plegado>
        </>
      )}
    </div>
  )
}
