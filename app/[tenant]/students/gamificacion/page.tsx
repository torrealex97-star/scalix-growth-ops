'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  TONO,
  Tabla,
  useFicha,
} from '@/components/cobros/tabla'
import { Aviso, BarraFila, Iniciales, Plegado, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { ConfiguracionPuntos } from '@/components/students/gamificacion/ConfiguracionPuntos'
import { FichaProgreso } from '@/components/students/gamificacion/FichaProgreso'
import { Insignias } from '@/components/students/gamificacion/Insignias'
import { MisionDialog } from '@/components/students/gamificacion/MisionDialog'
import { Podio } from '@/components/students/gamificacion/Podio'
import { Button } from '@/components/ui/button'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import { INSIGNIAS_CATALOGO, rachaCortada } from '@/lib/students/gamificacion'
import type { AlumnoGamificacion, CargaGamificacionAdmin, MisionAdmin } from '@/lib/students/gamificacion-servidor'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber, formatPercent } from '@/lib/utils'

type Datos = Extract<CargaGamificacionAdmin, { ok: true }>
type Filtro = 'todos' | 'cortada' | 'sin_resultado'

const tieneInsignia = (a: AlumnoGamificacion, id: string) => a.insignias.some((i) => i.id === id && i.ganada)

const PASA: Record<Filtro, (a: AlumnoGamificacion) => boolean> = {
  todos: () => true,
  cortada: rachaCortada,
  sin_resultado: (a) => !tieneInsignia(a, 'primer_resultado'),
}

const POR_PAGINA = 50

export default function GamificacionPage() {
  const tenant = useTenant()
  const ficha = useFicha()
  const [datos, setDatos] = useState<Datos | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [dialogo, setDialogo] = useState<{ abierto: boolean; mision: MisionAdmin | null }>({
    abierto: false,
    mision: null,
  })
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [q, setQ] = useState('')
  const [limite, setLimite] = useState(POR_PAGINA)
  const [abierto, setAbierto] = useState<string | null>(null)

  const recargar = useCallback(() => setRecarga((n) => n + 1), [])

  useEffect(() => {
    const ac = new AbortController()
    setCargando(true)
    setError('')
    fetch(`/api/${tenant}/evergreen/students/gamification`, { signal: ac.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}))
        if (ac.signal.aborted) return
        if (!res.ok || !j.ok) setError(j.error || 'No se pudo cargar la gamificación.')
        else setDatos(j as Datos)
      })
      .catch(() => {
        if (!ac.signal.aborted) setError('Error de conexión. Inténtalo de nuevo.')
      })
      .finally(() => {
        if (!ac.signal.aborted) setCargando(false)
      })
    return () => ac.abort()
  }, [tenant, recarga])

  const borrarMision = async (mision: MisionAdmin) => {
    if (!window.confirm(`¿Borrar la misión «${mision.title}»? Se retirarán sus puntos.`)) return
    setOcupado(`mision:${mision.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/gamification/missions/${mision.id}`, {
        method: 'DELETE',
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo borrar la misión.')
        return
      }
      toast.success('Misión borrada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const alternarCompletada = async (alumno: AlumnoGamificacion, mision: MisionAdmin, completada: boolean) => {
    const clave = `comp:${alumno.formation_id}:${mision.id}`
    setOcupado(clave)
    try {
      const res = completada
        ? await fetch(
            `/api/${tenant}/evergreen/students/gamification/completions?missionId=${encodeURIComponent(
              mision.id
            )}&formationId=${encodeURIComponent(alumno.formation_id)}`,
            { method: 'DELETE' }
          )
        : await fetch(`/api/${tenant}/evergreen/students/gamification/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ missionId: mision.id, formationId: alumno.formation_id }),
          })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo actualizar la misión del cliente.')
        return
      }
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const alumnos = useMemo(
    () => [...(datos?.alumnos ?? [])].sort((a, b) => b.puntos - a.puntos || a.alumno.localeCompare(b.alumno, 'es')),
    [datos]
  )
  const activas = (datos?.misiones ?? []).filter((m) => m.active)
  const n = (f: Filtro) => alumnos.filter(PASA[f]).length
  const cortadas = n('cortada')
  const max = alumnos[0]?.puntos ?? 0
  const hayAvance = alumnos.some((a) => a.puntos > 0 || a.insignias.some((i) => i.ganada))
  const vistos = alumnos.filter(
    (a) => PASA[filtro](a) && (!q.trim() || normalizeText(a.alumno).includes(normalizeText(q)))
  )
  const cambiarFiltro = (f: Filtro) => {
    setFiltro(f)
    setLimite(POR_PAGINA)
  }
  const nuevaMision = () => setDialogo({ abierto: true, mision: null })
  const seleccionado = alumnos.find((a) => a.formation_id === abierto) ?? null

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href={`/${tenant}/students`}
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Volver a Clientes
          </Link>
          <h1 className="text-2xl font-bold text-foreground">Gamificación</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Quién avanza y quién se ha parado?</p>
        </div>
        {datos && (
          <div className="flex flex-wrap items-center gap-2">
            <Estado tono={datos.config.activa ? 'verde' : 'gris'}>
              {datos.config.activa ? 'Activa · los clientes la ven' : 'Desactivada · los clientes no la ven'}
            </Estado>
            <Button onClick={nuevaMision}>
              <Plus className="h-4 w-4" aria-hidden /> Nueva misión
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-400"
        >
          {error}
          <Button size="sm" variant="outline" onClick={recargar} disabled={cargando}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Reintentar
          </Button>
        </div>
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

      {datos && (
        <>
          {datos.truncada && (
            <p className="text-xs text-muted-foreground">Hay más clientes de los que se muestran en esta vista.</p>
          )}

          {cortadas > 0 && (
            <Aviso
              titulo={cortadas === 1 ? '1 cliente cortó su racha' : `${cortadas} clientes cortaron su racha`}
              accion={
                <button
                  type="button"
                  onClick={() => cambiarFiltro('cortada')}
                  className="text-sm text-brand-400 hover:underline"
                >
                  Ver quiénes son →
                </button>
              }
            >
              {cortadas === 1
                ? 'Venía varios días seguidos y hoy está a cero.'
                : 'Venían varios días seguidos y hoy están a cero.'}
            </Aviso>
          )}

          {!hayAvance ? (
            <PrimerPaso
              titulo="Todavía nadie tiene puntos"
              accion={datos.misiones.length === 0 && <Button onClick={nuevaMision}>Crear la primera misión</Button>}
            >
              Se suman solos cuando un cliente entra a su hub, avanza en los módulos o va a clase. Una misión sencilla
              (presentarse, compartir un avance) es la forma más rápida de que empiecen.
            </PrimerPaso>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
              <Tarjeta
                titulo="Hasta dónde han llegado"
                nota={`${alumnos.length} ${alumnos.length === 1 ? 'cliente' : 'clientes'}`}
              >
                <ul className="mt-5 space-y-3.5">
                  {INSIGNIAS_CATALOGO.map((i) => {
                    const tienen = alumnos.filter((a) => tieneInsignia(a, i.id)).length
                    const pct = (tienen / alumnos.length) * 100
                    return (
                      <BarraFila key={i.id} etiqueta={<span title={i.descripcion}>{i.nombre}</span>} pct={pct}>
                        <b className="text-foreground">{formatNumber(tienen)}</b> · {formatPercent(pct, 0)}
                      </BarraFila>
                    )
                  })}
                </ul>
                <p className="mt-4 text-xs text-muted-foreground">Una persona puede tener varias insignias.</p>
              </Tarjeta>
              <Tarjeta titulo="En cabeza" nota="por puntos">
                <Podio
                  alumnos={alumnos.slice(0, 3).map((a) => ({ id: a.formation_id, nombre: a.alumno, puntos: a.puntos }))}
                  onAbrir={setAbierto}
                />
              </Tarjeta>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Chips<Filtro>
              etiqueta="Filtrar clientes"
              valor={filtro}
              onCambio={cambiarFiltro}
              opciones={[
                { key: 'todos', label: 'Todos', n: alumnos.length },
                { key: 'cortada', label: 'Racha cortada', n: cortadas },
                { key: 'sin_resultado', label: 'Sin primer resultado', n: n('sin_resultado') },
              ]}
            />
            <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente" className="w-full sm:w-64" />
          </div>

          <Tabla columnas={['Cliente', 'Puntos', 'Racha', 'Insignias', 'Misiones', '']} minimo="min-w-[840px]">
            {vistos.length === 0 && (
              <FilaVacia columnas={6}>
                {alumnos.length === 0
                  ? 'Sin datos: aún no hay clientes con formación y hub.'
                  : 'Nadie coincide con lo que buscas.'}
              </FilaVacia>
            )}
            {vistos.slice(0, limite).map((a) => {
              const abrir = () => setAbierto(a.formation_id)
              const contacto = ficha(a.contact_id, 'alumno')
              return (
                <FilaFicha key={a.formation_id} href={null} onAbrir={abrir}>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <Iniciales nombre={a.alumno} />
                      <Persona
                        href={null}
                        onAbrir={abrir}
                        nombre={a.alumno}
                        detalle={[a.programa, a.cohorte].filter(Boolean).join(' · ')}
                      />
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <b className="w-10 tabular-nums text-foreground">{formatNumber(a.puntos)}</b>
                      <span className="h-1.5 w-28 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${max > 0 ? (a.puntos / max) * 100 : 0}%`, background: TONO.marca }}
                        />
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    {rachaCortada(a) ? (
                      <Estado tono="ambar">Cortada</Estado>
                    ) : a.racha_actual > 0 ? (
                      `${a.racha_actual} ${a.racha_actual === 1 ? 'día' : 'días'}`
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="p-3">
                    <Insignias insignias={a.insignias} />
                  </td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    {activas.length > 0
                      ? `${activas.filter((m) => a.misiones_completadas.includes(m.id)).length} de ${activas.length}`
                      : '—'}
                  </td>
                  <td className="p-3 text-right">
                    <MenuFila
                      etiqueta={`Más de ${a.alumno}`}
                      acciones={[
                        { texto: activas.length > 0 ? 'Marcar misiones' : 'Ver su avance', onClick: abrir },
                        !!contacto && { texto: 'Ver su ficha completa', href: contacto },
                      ]}
                    />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
          {vistos.length > limite && (
            <div className="text-center">
              <Button variant="outline" size="sm" onClick={() => setLimite((l) => l + POR_PAGINA)}>
                Ver más ({vistos.length - limite})
              </Button>
            </div>
          )}

          <Plegado
            titulo="Misiones"
            resumen={
              datos.misiones.length === 0
                ? 'Ninguna todavía'
                : `${activas.length} ${activas.length === 1 ? 'activa' : 'activas'} · hasta ${formatNumber(activas.reduce((t, m) => t + m.points, 0))} puntos`
            }
          >
            <div className="px-4 pb-4">
              {datos.misiones.length === 0 && (
                <p className="py-3 text-sm text-muted-foreground">
                  Una misión es algo concreto que pides a tus clientes y que da puntos al hacerlo.
                </p>
              )}
              <ul className="divide-y divide-border">
                {datos.misiones.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{m.title}</p>
                      <p className="text-xs text-muted-foreground">
                        +{m.points} puntos{m.active ? '' : ' · desactivada'}
                        {m.description ? ` · ${m.description}` : ''}
                      </p>
                    </div>
                    <MenuFila
                      etiqueta={`Más de ${m.title}`}
                      acciones={[
                        { texto: 'Editar', onClick: () => setDialogo({ abierto: true, mision: m }) },
                        {
                          texto: 'Borrar',
                          onClick: () => borrarMision(m),
                          peligro: true,
                          disabled: ocupado === `mision:${m.id}`,
                        },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </Plegado>

          <ConfiguracionPuntos tenant={tenant} inicial={datos.config} onGuardada={recargar} />
        </>
      )}

      <FichaProgreso
        alumno={seleccionado}
        misiones={activas}
        contacto={seleccionado && ficha(seleccionado.contact_id, 'alumno')}
        ocupado={ocupado}
        onAlternar={alternarCompletada}
        onCerrar={() => setAbierto(null)}
      />
      <MisionDialog
        tenant={tenant}
        abierto={dialogo.abierto}
        mision={dialogo.mision}
        onClose={() => setDialogo({ abierto: false, mision: null })}
        onGuardada={recargar}
      />
    </div>
  )
}
