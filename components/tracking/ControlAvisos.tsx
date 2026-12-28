'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Estado, FilaFicha, Persona, Tabla, useFicha, type Tono } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { EventoInterno, Plataforma } from '@/lib/conversiones/catalogo'
import type { Control, FilaRegistro } from '@/lib/conversiones/control'
import { NOMBRE_PLATAFORMA } from '@/lib/tracking/sitios'
import { cn, formatNumber } from '@/lib/utils'
import { pedir } from './guardar'

const PLATAFORMAS: Plataforma[] = ['meta', 'tiktok', 'google_ads']
const QUE: Record<EventoInterno, string> = {
  lead: 'Dejó sus datos',
  lead_cualificado: 'Dejó sus datos',
  agenda: 'Reservó',
  asistencia: 'Asistió',
  oferta: 'Recibió la oferta',
  venta: 'Compró',
}
const POR_QUE: Record<string, string> = {
  no_cualificado: 'No encaja',
  sin_dato_de_cualificacion: 'No se sabe si encaja',
  organico: 'No vino de un anuncio',
  sin_rastro: 'No se sabe de dónde vino',
  utm_sin_rellenar: 'Enlace del anuncio mal puesto',
  pago_sin_identificar: 'Anuncio sin plataforma reconocida',
  facebook_sin_prueba: 'Facebook, sin saber si fue anuncio',
  contacto_de_prueba: 'Es una prueba',
  paso_apagado: 'Paso apagado',
  reserva_abierta: 'Reserva sin completar',
  plataforma_sin_conectar: 'Plataforma sin conectar',
  mas_de_7_dias: 'Más de 7 días',
  consentimiento_denegado: 'No dio permiso',
}

function estadoDe(f: FilaRegistro): { tono: Tono; texto: string } {
  const a = f.dueno ? NOMBRE_PLATAFORMA[f.dueno] : ''
  if (f.estado === 'enviado') return { tono: 'marca', texto: `Enviado a ${a}` }
  if (f.estado === 'fallido') return { tono: 'ambar', texto: `${a} lo ha rechazado` }
  if (f.estado === 'pendiente') return { tono: 'marca', texto: `Sale a ${a} esta noche` }
  if (f.estado === 'saldria') return { tono: 'marca', texto: `Saldría a ${a}` }
  return { tono: 'gris', texto: POR_QUE[f.motivo ?? ''] ?? 'No se envía' }
}

function Seccion({
  titulo,
  detalle,
  accion,
  children,
}: {
  titulo: string
  detalle: string
  accion?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{titulo}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{detalle}</p>
        </div>
        {accion}
      </div>
      {children}
    </section>
  )
}

const FILTROS = { todos: 'Todos', salen: 'Se envían', no: 'No se envían' } as const
const PASO = 15

/** De quién es cada persona, qué hay que arreglar y qué ha salido. Decide con la misma lógica que el envío. */
export function ControlAvisos({ tenant, version, activo }: { tenant: string; version: number; activo: boolean }) {
  const [c, setC] = useState<Control | null | undefined>(undefined)
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>('todos')
  const [ver, setVer] = useState(PASO)
  const ficha = useFicha()
  useEffect(() => {
    const ac = new AbortController()
    pedir<Control>(
      `/api/${tenant}/evergreen/settings/integraciones/conversiones?vista=control`,
      'GET',
      undefined,
      ac.signal
    ).then(setC, () => !ac.signal.aborted && setC((x) => x ?? null))
    return () => ac.abort()
  }, [tenant, version])

  if (c === undefined) return <Skeleton className="h-72 w-full rounded-xl" />
  if (c === null)
    return (
      <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
        No se ha podido leer el registro de avisos. Recarga la página para volver a intentarlo.
      </p>
    )

  const nadie = c.reparto.nadie
  const reparto = [
    ...PLATAFORMAS.map((p) => ({
      id: p as string,
      texto: `Anuncio de ${NOMBRE_PLATAFORMA[p]}`,
      n: c.reparto[p],
      destino: `Solo a ${NOMBRE_PLATAFORMA[p]}`,
      tono: 'marca' as Tono,
    })),
    {
      id: 'organico',
      texto: 'Bio, publicaciones, buscador o directo',
      n: nadie.organico + nadie.sin_rastro,
      destino: 'A nadie',
      tono: 'gris' as Tono,
    },
    {
      id: 'duda',
      texto: 'Parece un anuncio, pero no se sabe cuál',
      n: nadie.utm_sin_rellenar + nadie.pago_sin_identificar + nadie.facebook_sin_prueba,
      destino: 'A nadie',
      tono: 'ambar' as Tono,
    },
  ]
  const sale = (f: FilaRegistro) => f.estado !== 'no'
  const filas = c.registro.filter((f) => filtro === 'todos' || sale(f) === (filtro === 'salen'))

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Seccion
          titulo="De quién es cada persona"
          detalle="Se la queda el anuncio que la trajo, aunque luego entre por otro lado."
        >
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {reparto.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className={cn('min-w-0 flex-1', r.n === 0 && 'text-muted-foreground')}>{r.texto}</span>
                <span className={cn('tabular-nums', r.n === 0 ? 'text-muted-foreground' : 'font-medium')}>
                  {formatNumber(r.n)}
                </span>
                <span className="flex w-32 justify-end">
                  <Estado tono={r.n === 0 ? 'gris' : r.tono}>{r.destino}</Estado>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {formatNumber(c.personas30d)} personas que han dejado sus datos en 30 días.
          </p>
        </Seccion>
        <Seccion titulo="Salud de la medición" detalle="Lo que hay que arreglar, y cómo.">
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {c.salud.length === 0 && (
              <li className="px-3 py-3 text-muted-foreground">Todavía no hay personas que revisar.</li>
            )}
            {c.salud.map((r) => (
              <li key={r.id} className="flex gap-3 px-3 py-3">
                <span
                  aria-hidden
                  className={cn(
                    'mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full',
                    r.tono === 'ambar'
                      ? 'bg-[hsl(var(--serie-4))]'
                      : r.tono === 'marca'
                        ? 'bg-brand-500'
                        : 'bg-muted-foreground'
                  )}
                />
                <div className="min-w-0">
                  <p className="font-medium">{r.titulo}</p>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">{r.detalle}</p>
                  {r.solucion && (
                    <details className="mt-1.5 text-xs">
                      <summary className="cursor-pointer text-brand-400 hover:underline">Cómo se arregla</summary>
                      <p className="mt-1.5">{r.solucion}</p>
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Seccion>
      </div>

      <Seccion
        titulo="Registro de avisos"
        detalle={
          activo
            ? 'Últimos 7 días: qué se ha enviado, qué no y por qué.'
            : 'Últimos 7 días. El envío está apagado: esto es lo que saldría.'
        }
        accion={
          <Select
            value={filtro}
            onValueChange={(v) => {
              setFiltro(v as keyof typeof FILTROS)
              setVer(PASO)
            }}
          >
            <SelectTrigger className="w-40" aria-label="Qué avisos ver">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FILTROS).map(([k, t]) => (
                <SelectItem key={k} value={k}>
                  {t} · {formatNumber(c.registro.filter((f) => k === 'todos' || sale(f) === (k === 'salen')).length)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      >
        {filas.length === 0 ? (
          <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">No hay avisos en 7 días.</p>
        ) : (
          <Tabla columnas={['Persona', 'Qué hizo', 'Cuándo', 'Anuncio', 'Aviso']} minimo="min-w-[760px]">
            {filas.slice(0, ver).map((f) => {
              const e = estadoDe(f)
              const href = ficha(f.contactId, 'attribution')
              return (
                <FilaFicha key={`${f.evento}-${f.contactId}-${f.en}`} href={href}>
                  <td className="p-3">
                    <Persona href={href} nombre={f.nombre} />
                  </td>
                  <td className="p-3 text-muted-foreground">{QUE[f.evento]}</td>
                  <td className="whitespace-nowrap p-3 tabular-nums text-muted-foreground">
                    {new Date(f.en).toLocaleString('es-ES', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="p-3 text-muted-foreground">
                    {f.dueno ? (f.campana ?? NOMBRE_PLATAFORMA[f.dueno]) : '—'}
                  </td>
                  <td className="p-3">
                    <Estado tono={e.tono}>{e.texto}</Estado>
                    {f.estado === 'fallido' && f.motivo && (
                      <span className="mt-1 block max-w-xs text-xs text-muted-foreground">
                        {f.motivo.slice(0, 120)}
                      </span>
                    )}
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        )}
        {filas.length > ver && (
          <Button variant="outline" size="sm" onClick={() => setVer(ver + 30)}>
            Ver más
          </Button>
        )}
      </Seccion>
    </>
  )
}
