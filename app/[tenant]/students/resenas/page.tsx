'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla, useFicha } from '@/components/cobros/tabla'
import { Aviso, BarraFila, EmbudoCinta, Iniciales, PrimerPaso, Tarjeta, parteDe } from '@/components/marketing/graficas'
import { Estrellas } from '@/components/students/resenas/Estrellas'
import { FichaResena } from '@/components/students/resenas/FichaResena'
import { PersonasTraidas, RecompensaReferidos } from '@/components/students/resenas/Referidos'
import {
  TONO_TOCA,
  TONO_VIDEO,
  cuantos,
  type AccionesResenas,
  type DatosResenas,
  type FilaResena,
} from '@/components/students/resenas/tipos'
import { Button } from '@/components/ui/button'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import type { AlumnoResenasAdmin, ReferidoAdmin, ResenaAdmin, VideoAdmin } from '@/lib/students/resenas-servidor'
import {
  ETIQUETAS_ESTADO_VIDEO,
  enTuPagina,
  enlaceReferido,
  queTocaResena,
  resumenResenas,
} from '@/lib/students/resenas'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber, haceDias } from '@/lib/utils'

type Filtro = 'todos' | 'por_revisar' | 'sin_pedir' | 'esperando' | 'publicadas'

const PASA: Record<Filtro, (f: FilaResena) => boolean> = {
  todos: () => true,
  por_revisar: (f) => f.porRevisar,
  sin_pedir: (f) => !f.resena,
  esperando: (f) => f.resena?.status === 'solicitada',
  publicadas: (f) => enTuPagina(f.resena),
}

const POR_PAGINA = 50

export default function ResenasPage() {
  const tenant = useTenant()
  const ficha = useFicha()
  const [datos, setDatos] = useState<DatosResenas | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [recarga, setRecarga] = useState(0)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [q, setQ] = useState('')
  const [limite, setLimite] = useState(POR_PAGINA)
  const [abierta, setAbierta] = useState<string | null>(null)

  const recargar = useCallback(() => setRecarga((n) => n + 1), [])

  useEffect(() => {
    const ac = new AbortController()
    setCargando(true)
    setError('')
    fetch(`/api/${tenant}/evergreen/students/reviews`, { signal: ac.signal })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}))
        if (ac.signal.aborted) return
        if (!res.ok || !j.ok) setError(j.error || 'No se pudo cargar reseñas y referidos.')
        else setDatos(j as DatosResenas)
      })
      .catch(() => {
        if (!ac.signal.aborted) setError('Error de conexión. Inténtalo de nuevo.')
      })
      .finally(() => {
        if (!ac.signal.aborted) setCargando(false)
      })
    return () => ac.abort()
  }, [tenant, recarga])

  const copiar = async (texto: string, aviso: string) => {
    try {
      await navigator.clipboard.writeText(texto)
      toast.success(aviso)
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto a mano.')
    }
  }

  const pedirResena = async (alumno: AlumnoResenasAdmin) => {
    setOcupado(`pedir:${alumno.formation_id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formationId: alumno.formation_id }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo pedir la reseña.')
        return
      }
      toast.success(j.ya_existia ? 'Este cliente ya tiene una reseña' : 'Reseña pedida: la verá en su hub')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const moderarResena = async (r: ResenaAdmin, status: 'aprobada' | 'rechazada', publishLanding?: boolean) => {
    setOcupado(`resena:${r.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          ...(publishLanding !== undefined ? { publishLanding } : {}),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la reseña.')
        return
      }
      toast.success('Reseña actualizada')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const moderarVideo = async (v: VideoAdmin, status: 'aprobado' | 'rechazado', publishLanding?: boolean) => {
    setOcupado(`video:${v.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/reviews/videos/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          ...(publishLanding !== undefined ? { publishLanding } : {}),
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar el vídeo.')
        return
      }
      toast.success('Vídeo actualizado')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const marcarRecompensa = async (ref: ReferidoAdmin, pagado: boolean) => {
    setOcupado(`ref:${ref.id}`)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/referrals/${ref.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pagado }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo actualizar el referido.')
        return
      }
      toast.success(pagado ? 'Recompensa marcada como entregada' : 'Entrega deshecha')
      recargar()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const filas = useMemo<FilaResena[]>(() => {
    if (!datos) return []
    // Vienen de la más reciente a la más antigua: se queda la última de cada alumno.
    const ultima = new Map<string, ResenaAdmin>()
    for (const r of datos.resenas) if (!ultima.has(r.formation_id)) ultima.set(r.formation_id, r)
    const orden = { revisar: 0, hablar: 0, revisar_video: 1, publicar: 2, pedir: 3, esperando: 4 } as Record<
      string,
      number
    >
    return datos.alumnos
      .map((alumno) => {
        const resena = ultima.get(alumno.formation_id) ?? null
        const videos = datos.videos.filter((v) => v.formation_id === alumno.formation_id)
        const videoPorRevisar = videos.some((v) => v.status === 'recibido')
        return {
          alumno,
          resena,
          videos,
          toca: queTocaResena(alumno.alumno, resena, videoPorRevisar),
          porRevisar: resena?.status === 'recibida' || videoPorRevisar,
        }
      })
      .sort(
        (a, b) =>
          (orden[a.toca.clave] ?? 5) - (orden[b.toca.clave] ?? 5) ||
          a.alumno.alumno.localeCompare(b.alumno.alumno, 'es')
      )
  }, [datos])

  const cambiarFiltro = (f: Filtro) => {
    setFiltro(f)
    setLimite(POR_PAGINA)
  }
  const n = (f: Filtro) => filas.filter(PASA[f]).length
  const ultimas = filas.flatMap((f) => (f.resena ? [f.resena] : []))
  const resumen = resumenResenas(ultimas)
  const publicadas = n('publicadas')
  const conNota = ultimas.filter((r) => r.status !== 'solicitada' && r.rating !== null)
  const porNota = [5, 4, 3, 2, 1].map((nota) => ({ nota, n: conNota.filter((r) => r.rating === nota).length }))
  const maxNota = Math.max(1, ...porNota.map((p) => p.n))
  const esperanVisto = filas.filter(PASA.por_revisar)
  const masAntigua = esperanVisto
    .flatMap((f) => [
      ...(f.resena?.status === 'recibida' && f.resena.submitted_at ? [f.resena.submitted_at] : []),
      ...f.videos.filter((v) => v.status === 'recibido').map((v) => v.submitted_at),
    ])
    .sort()[0]
  const vistas = filas.filter(
    (f) => PASA[filtro](f) && (!q.trim() || normalizeText(f.alumno.alumno).includes(normalizeText(q)))
  )
  const origen = typeof window !== 'undefined' ? window.location.origin : ''
  const enlaceDe = (a: AlumnoResenasAdmin) =>
    datos && a.referral_code ? enlaceReferido(datos.config.enlace_base, a.referral_code) : null
  const acciones: AccionesResenas = { ocupado, pedirResena, moderarResena, moderarVideo, marcarRecompensa, copiar }
  const seleccionada = filas.find((f) => f.alumno.formation_id === abierta) ?? null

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
          <h1 className="text-2xl font-bold text-foreground">Reseñas y referidos</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Quién puede contar su resultado y quién trae gente?</p>
        </div>
        {n('sin_pedir') > 0 && ultimas.length > 0 && (
          <Button onClick={() => cambiarFiltro('sin_pedir')}>
            <Plus className="h-4 w-4" aria-hidden /> Pedir reseña
          </Button>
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
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {datos && (
        <>
          {datos.truncada && (
            <p className="text-xs text-muted-foreground">Hay más datos de los que se muestran en esta vista.</p>
          )}

          {esperanVisto.length > 0 && (
            <Aviso
              titulo={
                esperanVisto.length === 1
                  ? '1 cliente espera tu visto bueno'
                  : `${esperanVisto.length} clientes esperan tu visto bueno`
              }
              accion={
                <button
                  type="button"
                  onClick={() => cambiarFiltro('por_revisar')}
                  className="text-sm text-brand-400 hover:underline"
                >
                  Revisarlas →
                </button>
              }
            >
              {masAntigua ? `Lo más antiguo llegó ${haceDias(masAntigua)}.` : 'Han contestado y nadie lo ha leído.'}
            </Aviso>
          )}

          {ultimas.length === 0 ? (
            <PrimerPaso
              titulo="Todavía no has pedido ninguna reseña"
              accion={
                filas.length > 0 && <Button onClick={() => cambiarFiltro('sin_pedir')}>Elegir a quién pedírsela</Button>
              }
            >
              {filas.length > 0
                ? 'Empieza por quien ya tuvo un resultado. La reseña le aparece en su hub; no se le envía ningún mensaje, así que mándale tú el enlace.'
                : 'Aparecerán aquí tus clientes cuando tengan una formación asignada.'}
            </PrimerPaso>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
              <Tarjeta titulo="De pedida a publicada" nota="una por cliente">
                <EmbudoCinta
                  etapas={[
                    {
                      nombre: 'Pedidas',
                      valor: ultimas.length,
                      detalle: `de ${cuantos(filas.length, 'cliente', 'clientes')}`,
                    },
                    {
                      nombre: 'Contestaron',
                      valor: resumen.recibidas,
                      detalle: parteDe(resumen.recibidas, ultimas.length, 'de pedidas'),
                    },
                    {
                      nombre: 'Aprobadas',
                      valor: resumen.aprobadas,
                      detalle: parteDe(resumen.aprobadas, resumen.recibidas, 'de contestadas'),
                    },
                    {
                      nombre: 'En tu página',
                      valor: publicadas,
                      detalle: parteDe(publicadas, resumen.aprobadas, 'de aprobadas'),
                    },
                  ]}
                />
              </Tarjeta>
              <Tarjeta
                titulo="Qué nota ponen"
                nota={
                  resumen.media !== null && (
                    <>
                      <b className="text-base text-foreground">
                        {formatNumber(resumen.media, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </b>{' '}
                      de media
                    </>
                  )
                }
              >
                {conNota.length === 0 ? (
                  <p className="py-14 text-center text-sm text-muted-foreground">
                    Sin datos: aún ningún cliente ha enviado su reseña.
                  </p>
                ) : (
                  <ul className="mt-5 space-y-3.5">
                    {porNota.map((p) => (
                      <BarraFila key={p.nota} etiqueta={<Estrellas nota={p.nota} />} pct={(p.n / maxNota) * 100}>
                        <b className="text-foreground">{p.n}</b> {p.n === 1 ? 'cliente' : 'clientes'}
                      </BarraFila>
                    ))}
                  </ul>
                )}
              </Tarjeta>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Chips<Filtro>
              etiqueta="Filtrar clientes"
              valor={filtro}
              onCambio={cambiarFiltro}
              opciones={[
                { key: 'todos', label: 'Todos', n: filas.length },
                { key: 'por_revisar', label: 'Por revisar', n: n('por_revisar') },
                { key: 'sin_pedir', label: 'Sin pedir', n: n('sin_pedir') },
                { key: 'esperando', label: 'Esperando', n: n('esperando') },
                { key: 'publicadas', label: 'En tu página', n: publicadas },
              ]}
            />
            <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente" className="w-full sm:w-64" />
          </div>

          <Tabla
            columnas={['Cliente', 'Reseña', 'Lo que dice', 'Vídeo', 'Ha traído', 'Qué toca', '']}
            minimo="min-w-[980px]"
          >
            {vistas.length === 0 && (
              <FilaVacia columnas={7}>
                {filas.length === 0 ? 'Todavía no hay clientes con formación.' : 'Nadie coincide con lo que buscas.'}
              </FilaVacia>
            )}
            {vistas.slice(0, limite).map((f) => {
              const { alumno: a, resena: r } = f
              const abrir = () => setAbierta(a.formation_id)
              const video = f.videos[0]
              const compraron = a.referidos_activos + a.referidos_pagados
              const traidos = compraron + a.referidos_registrados
              const enlace = enlaceDe(a)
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
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {!r ? (
                      'Sin pedir'
                    ) : r.status === 'solicitada' ? (
                      `Pedida ${haceDias(r.requested_at)}`
                    ) : r.rating !== null ? (
                      <Estrellas nota={r.rating} />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="max-w-[18rem] p-3">
                    {r && r.status !== 'solicitada' && (r.title || r.body) ? (
                      <span className="line-clamp-1" title={r.body ?? undefined}>
                        «{r.title || r.body}»
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="p-3">
                    {video ? (
                      <Estado tono={TONO_VIDEO[video.status]}>
                        {video.status === 'recibido' ? 'Por revisar' : ETIQUETAS_ESTADO_VIDEO[video.status]}
                      </Estado>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    {traidos === 0
                      ? '—'
                      : compraron === 0
                        ? `${traidos} · aún no`
                        : `${traidos} · ${compraron === 1 ? 'compró 1' : `compraron ${compraron}`}`}
                  </td>
                  <td className="p-3">
                    {f.toca.clave === 'pedir' ? (
                      <button
                        type="button"
                        onClick={() => pedirResena(a)}
                        disabled={ocupado === `pedir:${a.formation_id}`}
                        className="rounded-[5px] hover:brightness-125 disabled:opacity-50"
                      >
                        <Estado tono="marca">Pedir reseña</Estado>
                      </button>
                    ) : (
                      <Estado tono={TONO_TOCA[f.toca.clave]}>{f.toca.texto}</Estado>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    <MenuFila
                      etiqueta={`Más de ${a.alumno}`}
                      acciones={[
                        { texto: 'Abrir', onClick: abrir },
                        !!ficha(a.contact_id) && {
                          texto: 'Ver su ficha completa',
                          href: ficha(a.contact_id, 'alumno') ?? undefined,
                        },
                        {
                          texto: 'Copiar enlace del hub',
                          onClick: () => copiar(`${origen}/hub/${a.hub_token}`, 'Enlace del hub copiado'),
                        },
                        !!enlace && {
                          texto: 'Copiar enlace para recomendar',
                          onClick: () => copiar(enlace, 'Enlace copiado'),
                        },
                      ]}
                    />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
          {vistas.length > limite && (
            <div className="text-center">
              <Button variant="outline" size="sm" onClick={() => setLimite((l) => l + POR_PAGINA)}>
                Ver más ({vistas.length - limite})
              </Button>
            </div>
          )}

          <PersonasTraidas referidos={datos.referidos} acciones={acciones} />
          <RecompensaReferidos tenant={tenant} inicial={datos.config} onGuardada={recargar} />
        </>
      )}

      <FichaResena
        fila={seleccionada}
        origen={origen}
        enlace={seleccionada && enlaceDe(seleccionada.alumno)}
        contacto={seleccionada && ficha(seleccionada.alumno.contact_id, 'alumno')}
        acciones={acciones}
        onCerrar={() => setAbierta(null)}
      />
    </div>
  )
}
