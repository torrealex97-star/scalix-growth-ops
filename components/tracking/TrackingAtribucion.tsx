'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronRight, Globe, Plus, Users, Workflow } from 'lucide-react'
import { toast } from 'sonner'
import { Estado } from '@/components/cobros/tabla'
import { AudienciasPanel } from '@/components/integrations/AudienciasPanel'
import { brandFor } from '@/components/integrations/brands'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import type { Plataforma } from '@/lib/conversiones/catalogo'
import {
  NOMBRE_PLATAFORMA,
  TIPOS_EVENTO,
  diagnostico,
  dominioVisible,
  estadoPlataforma,
  estadoWeb,
  type Destino,
  type EstadoVisible,
} from '@/lib/tracking/sitios'
import { cn, formatNumber } from '@/lib/utils'
import { ControlAvisos } from './ControlAvisos'
import { FichaEnvio } from './FichaEnvio'
import { FichaHerramienta } from './FichaHerramienta'
import { FichaPerfil } from './FichaPerfil'
import { FichaPlataforma, pasosDe } from './FichaPlataforma'
import { FichaWeb, NuevaWeb } from './FichaWeb'
import { guardarAjustes, pedir, type Clave, type Conversiones, type Webs } from './guardar'
import { Ficha } from './piezas'

type Abierta = Destino | { tipo: 'audiencias' } | { tipo: 'perfil' } | { tipo: 'herramienta' }
type Audiencias = { activo: boolean; listas: number }
/** undefined = cargando · null = no se pudo leer. */
type Datos = {
  webs?: Webs | null
  conv?: Conversiones | null
  ajustes?: Record<string, Clave> | null
  aud?: Audiencias | null
}

const PLATAFORMAS: Plataforma[] = ['meta', 'tiktok', 'google_ads']

function Logo({ id }: { id: Plataforma }) {
  const marca = brandFor(id)
  if (!marca) return null
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-foreground" aria-hidden>
      <path d={marca.path} />
    </svg>
  )
}

/** Una pieza del mapa. Se pulsa entera y abre sus ajustes. */
function Pieza({
  icono,
  titulo,
  detalle,
  estado,
  onAbrir,
}: {
  icono: ReactNode
  titulo: string
  detalle: string
  estado?: EstadoVisible
  onAbrir: () => void
}) {
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="group flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border text-muted-foreground">
        {icono}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{titulo}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {estado?.tono === 'gris' ? estado.texto : detalle}
        </span>
      </span>
      {estado && estado.tono !== 'gris' && <Estado tono={estado.tono}>{estado.texto}</Estado>}
      <ChevronRight
        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </button>
  )
}

/** Hilos entre una columna y el centro: azul si pasa algo por ahí, a trazos si no. Las filas miden todas igual. */
function Hilos({ vivos, hacia }: { vivos: boolean[]; hacia: 'centro' | 'fuera' }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
      className="h-full w-full max-lg:hidden"
      fill="none"
    >
      {vivos.map((vivo, i) => {
        const y = ((i + 0.5) / vivos.length) * 100
        return (
          <path
            key={i}
            d={hacia === 'centro' ? `M0 ${y} C60 ${y} 40 50 100 50` : `M0 50 C60 50 40 ${y} 100 ${y}`}
            vectorEffect="non-scaling-stroke"
            strokeWidth={vivo ? 1.75 : 1}
            strokeDasharray={vivo ? undefined : '3 4'}
            stroke={vivo ? 'hsl(var(--brand-500))' : 'hsl(var(--foreground) / 0.25)'}
          />
        )
      })}
    </svg>
  )
}

/** Unión vertical para el móvil, donde el mapa se lee de arriba abajo. */
const Union = ({ vivo }: { vivo: boolean }) => (
  <span
    aria-hidden
    className={cn('mx-auto h-6 border-l lg:hidden', vivo ? 'border-brand-500' : 'border-dashed border-foreground/25')}
  />
)

function Columna({ titulo, accion, children }: { titulo: string; accion?: ReactNode; children: ReactNode[] }) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-2 flex h-9 items-center justify-between gap-2 lg:mb-0">
        <h2 className="text-sm font-medium">{titulo}</h2>
        {accion}
      </div>
      <div className="flex flex-1 flex-col max-lg:gap-2">
        {children.map((c, i) => (
          <div key={i} className="flex flex-1 items-center lg:py-1.5">
            {c}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Lo medido en 7 días, por tipo. Es recuento de acciones, no de personas: por eso no es un embudo con porcentajes. */
function Medido({ porTipo }: { porTipo: Webs['porTipo'] }) {
  const total = (id: string) => porTipo.find((x) => x.id === id)?.total ?? null
  const tope = Math.max(1, ...TIPOS_EVENTO.map((t) => total(t.id) ?? 0))
  return (
    <dl className="space-y-3">
      {TIPOS_EVENTO.map((t) => {
        const n = total(t.id)
        return (
          <div key={t.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <dt className="text-muted-foreground">{t.etiqueta}</dt>
              <dd className="font-medium tabular-nums">{n === null ? 'Sin dato' : formatNumber(n)}</dd>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
              <div
                className="h-full rounded-full bg-brand-500"
                style={{ width: n ? `${Math.max(2, (n / tope) * 100)}%` : 0 }}
              />
            </div>
          </div>
        )
      })}
    </dl>
  )
}

/**
 * Integraciones › Tracking y atribución. Un mapa: de dónde llegan los datos, qué se mide y a qué anuncios se avisa.
 * Cada pieza abre sus ajustes al lado, sin salir. Cada fuente se lee una vez al abrir y se cancela al salir.
 */
export function TrackingAtribucion({ tenant }: { tenant: string }) {
  const [d, setD] = useState<Datos>({})
  const [guardando, setGuardando] = useState(false)
  const [cambios, setCambios] = useState(0)
  const [abierta, setAbierta] = useState<Abierta | null>(null)
  const senal = useRef<AbortSignal | undefined>(undefined)

  const leer = useCallback(
    async (que: (keyof Datos)[] = ['webs', 'conv', 'ajustes', 'aud']) => {
      const base = `/api/${tenant}/evergreen`
      const uno = async (k: keyof Datos) => {
        const url = {
          webs: `${base}/tracking/sites`,
          conv: `${base}/settings/integraciones/conversiones`,
          ajustes: `${base}/settings/integraciones`,
          aud: `${base}/settings/integraciones/audiencias`,
        }[k]
        const s = senal.current
        let v: unknown = null
        try {
          v = await pedir<unknown>(url, 'GET', undefined, s)
          if (k === 'aud') {
            const a = v as { activo: boolean; segmentos: { listas: { audienciaId: string | null }[] }[] }
            v = { activo: a.activo, listas: a.segmentos.flatMap((x) => x.listas).filter((l) => l.audienciaId).length }
          }
          if (k === 'ajustes') v = (v as { state?: Record<string, Clave> }).state ?? {}
        } catch {
          v = null
        }
        // Un fallo al releer no borra lo que ya se veía.
        if (!s?.aborted) setD((x) => ({ ...x, [k]: v ?? x[k] ?? null }))
      }
      await Promise.all(que.map(uno))
    },
    [tenant]
  )
  useEffect(() => {
    const ac = new AbortController()
    senal.current = ac.signal
    void leer()
    return () => ac.abort()
  }, [leer])

  const base = `/${tenant}/settings/integraciones`
  const cabecera = (
    <header>
      <Link href={base} className="text-xs text-muted-foreground hover:text-foreground">
        Integraciones
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">Tracking y atribución</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Cada plataforma se entera solo de las personas que trajo ella, y solo si encajan.
      </p>
    </header>
  )

  if (d.webs === undefined || d.conv === undefined)
    return (
      <div className="space-y-6">
        {cabecera}
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    )
  if (!d.webs)
    return (
      <div className="space-y-6">
        {cabecera}
        <div className="dashboard-card space-y-3 p-6">
          <p className="font-medium">No se han podido leer tus webs</p>
          <p className="text-sm text-muted-foreground">Siguen midiendo igual: solo ha fallado esta lectura.</p>
          <Button
            onClick={() => {
              setD({})
              void leer()
            }}
          >
            Reintentar
          </Button>
        </div>
      </div>
    )

  const { sites, porTipo } = d.webs
  const conv = d.conv ?? null
  const e = conv?.estado ?? null
  const dx = diagnostico(sites, e, conv?.barrido7d ?? null)
  const recarga = async (...que: (keyof Datos)[]) => {
    await leer(que)
    // Quién encaja, qué pasos salen y si está encendido cambian el registro.
    if (que.includes('conv')) setCambios((n) => n + 1)
  }
  const abrirDestino = (x: Abierta) => {
    if (!conv && (x.tipo === 'envio' || PLATAFORMAS.includes(x.tipo as Plataforma))) {
      toast.error('No se ha podido leer el estado de las plataformas. Se vuelve a intentar.')
      void recarga('conv')
      return
    }
    setAbierta(x)
  }
  const avisar = async (paso: string, si: boolean) => {
    if (!conv) return
    const apagados = new Set<string>(conv.estado.pasosApagados)
    if (si) apagados.delete(paso)
    else apagados.add(paso)
    setGuardando(true)
    try {
      await guardarAjustes(tenant, { CONVERSIONES_PASOS_APAGADOS: [...apagados].join(',') })
      await recarga('conv')
    } catch (x) {
      toast.error(x instanceof Error ? x.message : 'No se ha podido guardar')
    } finally {
      setGuardando(false)
    }
  }
  const total7 = sites.some((s) => s.events7d === null) ? null : sites.reduce((n, s) => n + (s.events7d ?? 0), 0)
  const listas = d.aud?.listas ?? 0
  const claveGuardada = (d.ajustes?.TRACKING_INGEST_KEY?.source ?? 'none') !== 'none'
  const estadoDe = (p: Plataforma): EstadoVisible => {
    const x = e?.destinos.find((y) => y.plataforma === p)
    return x && e ? estadoPlataforma(x, e, conv?.barrido7d ?? null) : { tono: 'gris', texto: 'Sin dato' }
  }
  const estadoAud: EstadoVisible = !d.aud
    ? { tono: 'gris', texto: d.aud === undefined ? 'Leyendo…' : 'Sin dato' }
    : !listas
      ? { tono: 'gris', texto: 'Sin listas' }
      : d.aud.activo
        ? { tono: 'marca', texto: 'Al día' }
        : { tono: 'gris', texto: 'Apagadas' }
  const vivasWeb = sites.map((s) => s.tracking_enabled && (s.events7d ?? 0) > 0)
  const vivasDestino = [...PLATAFORMAS.map((p) => estadoDe(p).tono === 'marca'), estadoAud.tono === 'marca']
  const webAbierta = abierta?.tipo === 'web' ? sites.find((s) => s.id === abierta.id) : undefined
  const pixelMeta = d.ajustes?.META_PIXEL_ID?.value ?? ''

  return (
    <div className="space-y-6">
      {cabecera}

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4 sm:px-5">
        <div className="flex min-w-0 max-w-3xl flex-1 basis-72 gap-3">
          <span
            aria-hidden
            className={cn(
              'mt-[7px] h-2 w-2 shrink-0 rounded-full',
              dx.bien ? 'bg-brand-500' : 'bg-[hsl(var(--serie-4))]'
            )}
          />
          <div>
            <p className="font-medium">{dx.titulo}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{dx.detalle}</p>
          </div>
        </div>
        {dx.accion && (
          <Button className="max-sm:w-full" onClick={() => dx.accion && abrirDestino(dx.accion.abre)}>
            {dx.accion.texto}
            <ArrowRight aria-hidden />
          </Button>
        )}
      </section>

      <section
        aria-label="Recorrido de los datos"
        className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_72px_minmax(0,320px)_72px_minmax(0,1fr)]"
      >
        <Columna
          titulo="De dónde llegan"
          accion={
            <Button size="sm" variant="ghost" onClick={() => setAbierta({ tipo: 'nueva' })}>
              <Plus aria-hidden />
              Añadir web
            </Button>
          }
        >
          {[
            ...sites.map((s) => (
              <Pieza
                key={s.id}
                icono={<Globe className="h-4 w-4" aria-hidden />}
                titulo={s.name}
                detalle={s.allowed_origins[0] ? dominioVisible(s.allowed_origins[0]) : 'Falta el dominio'}
                estado={estadoWeb(s, sites)}
                onAbrir={() => setAbierta({ tipo: 'web', id: s.id })}
              />
            )),
            <Pieza
              key="herramienta"
              icono={<Workflow className="h-4 w-4" aria-hidden />}
              titulo="Otra herramienta"
              detalle="n8n, Make o tu servidor"
              estado={claveGuardada ? { tono: 'marca', texto: 'Con clave' } : { tono: 'gris', texto: 'Opcional' }}
              onAbrir={() => setAbierta({ tipo: 'herramienta' })}
            />,
          ]}
        </Columna>
        <div className="flex lg:pt-9">
          <Union vivo={vivasWeb.some(Boolean)} />
          <Hilos vivos={[...vivasWeb, claveGuardada]} hacia="centro" />
        </div>
        <div className="flex items-center lg:pt-9">
          <div className="dashboard-card w-full p-5">
            <p className="text-xs text-muted-foreground">Medido en 7 días</p>
            <p className="mb-4 mt-1 text-2xl font-semibold tabular-nums tracking-tight">
              {total7 === null ? 'Sin dato' : formatNumber(total7)}{' '}
              {total7 !== null && <span className="text-sm font-normal text-muted-foreground">acciones</span>}
            </p>
            <Medido porTipo={porTipo} />
            <button
              type="button"
              onClick={() => abrirDestino({ tipo: 'envio' })}
              className="-mx-5 -mb-5 mt-5 flex w-[calc(100%+2.5rem)] items-center justify-between gap-3 border-t border-border px-5 py-3 text-left text-sm hover:bg-foreground/[0.04] max-sm:min-h-10"
            >
              <span>Envío a tus anuncios</span>
              <span className="flex items-center gap-1.5">
                <Estado tono={!e ? 'gris' : e.emisorActivo ? 'marca' : 'gris'}>
                  {!e ? 'Sin dato' : e.emisorActivo ? 'Encendido' : 'Apagado'}
                </Estado>
                <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
              </span>
            </button>
          </div>
        </div>
        <div className="flex lg:pt-9">
          <Union vivo={vivasDestino.some(Boolean)} />
          <Hilos vivos={vivasDestino} hacia="fuera" />
        </div>
        <Columna titulo="A quién se avisa">
          {[
            ...PLATAFORMAS.map((p) => {
              const n = conv?.barrido7d?.[p]?.enviados ?? 0
              return (
                <Pieza
                  key={p}
                  icono={<Logo id={p} />}
                  titulo={NOMBRE_PLATAFORMA[p]}
                  detalle={n > 0 ? `${formatNumber(n)} avisos en 7 días` : 'Sin avisos en 7 días'}
                  estado={estadoDe(p)}
                  onAbrir={() => abrirDestino({ tipo: p })}
                />
              )
            }),
            <Pieza
              key="audiencias"
              icono={<Users className="h-4 w-4" aria-hidden />}
              titulo="Audiencias"
              detalle="Excluir o recuperar personas"
              estado={estadoAud}
              onAbrir={() => setAbierta({ tipo: 'audiencias' })}
            />,
          ]}
        </Columna>
      </section>

      {conv && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-medium">Qué se avisa</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {conv.estado.soloCualificados
                  ? 'Solo de quien encaja, para que los anuncios traigan a más personas así. Apaga lo que no te interese.'
                  : 'De todos los leads, encajen o no. Apaga lo que no te interese.'}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setAbierta({ tipo: 'perfil' })}>
              Quién encaja
              <ChevronRight aria-hidden />
            </Button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table data-fija className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="p-3 text-left font-medium">
                    Cuando alguien…
                  </th>
                  {PLATAFORMAS.map((p) => (
                    <th key={p} scope="col" className="p-3 text-left font-medium">
                      {NOMBRE_PLATAFORMA[p]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pasosDe(conv.estado.soloCualificados).map((x) => {
                  const encendido = !conv.estado.pasosApagados.includes(x.id)
                  return (
                    <tr key={x.id} className="border-b border-border/50 last:border-0">
                      <th scope="row" className="p-3 text-left font-medium">
                        <span className="flex items-center gap-3">
                          <Switch
                            checked={encendido}
                            disabled={guardando}
                            onCheckedChange={(v) => void avisar(x.id, v)}
                            aria-label={`Avisar: ${x.cuando}`}
                          />
                          <span className={encendido ? '' : 'text-muted-foreground'}>{x.cuando}</span>
                        </span>
                      </th>
                      {PLATAFORMAS.map((p) => {
                        const sinNumero = p === 'google_ads' && conv.estado.googleSinAccion.some((g) => g === x.id)
                        const nombre = conv.eventos.find((v) => v.id === x.id)?.nombres[p].nombre ?? 'Sin dato'
                        const vivo = encendido && estadoDe(p).tono === 'marca' && !sinNumero
                        return (
                          <td key={p} className="p-1.5">
                            <button
                              type="button"
                              onClick={() => abrirDestino({ tipo: p })}
                              aria-label={`${x.cuando} en ${NOMBRE_PLATAFORMA[p]}: ${sinNumero ? 'sin elegir' : nombre}, ${vivo ? 'se envía' : 'no se envía'}`}
                              className="flex w-full flex-col rounded-md px-1.5 py-1.5 text-left hover:bg-foreground/[0.04]"
                            >
                              <span className={vivo ? '' : 'text-muted-foreground'}>
                                {sinNumero ? 'Sin elegir' : p === 'google_ads' ? 'Tu conversión' : nombre}
                              </span>
                              <span className="text-xs text-muted-foreground">{vivo ? 'Se envía' : 'No se envía'}</span>
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {conv && <ControlAvisos tenant={tenant} version={cambios} activo={conv.estado.emisorActivo} />}

      <NuevaWeb
        tenant={tenant}
        abierta={abierta?.tipo === 'nueva'}
        onCerrar={() => setAbierta(null)}
        onCreada={async (id) => {
          await recarga('webs')
          setAbierta({ tipo: 'web', id })
        }}
      />
      <Sheet open={!!abierta && abierta.tipo !== 'nueva'} onOpenChange={(v) => !v && setAbierta(null)}>
        {webAbierta && (
          <FichaWeb
            key={webAbierta.id}
            tenant={tenant}
            web={webAbierta}
            todas={sites}
            pixelMeta={pixelMeta}
            onCambio={() => recarga('webs')}
          />
        )}
        {conv &&
          PLATAFORMAS.map(
            (p) =>
              abierta?.tipo === p && (
                <FichaPlataforma
                  key={p}
                  tenant={tenant}
                  plataforma={p}
                  conv={conv}
                  ajustes={d.ajustes ?? null}
                  onCambio={() => recarga('conv', 'ajustes')}
                  onEnvio={() => setAbierta({ tipo: 'envio' })}
                />
              )
          )}
        {conv && abierta?.tipo === 'envio' && (
          <FichaEnvio tenant={tenant} conv={conv} onCambio={() => recarga('conv')} />
        )}
        {conv && abierta?.tipo === 'perfil' && (
          <FichaPerfil tenant={tenant} conv={conv} onCambio={() => recarga('conv')} />
        )}
        {abierta?.tipo === 'herramienta' && (
          <FichaHerramienta tenant={tenant} guardada={claveGuardada} onCambio={() => recarga('ajustes')} />
        )}
        {abierta?.tipo === 'audiencias' && (
          <Ficha
            titulo="Audiencias"
            queEs="Listas de personas dentro de Meta y Google Ads: para no anunciarte a quien ya compró o recuperar a quien no llegó."
          >
            <AudienciasPanel tenant={tenant} onEstado={(a) => a && setD((x) => ({ ...x, aud: a }))} />
          </Ficha>
        )}
      </Sheet>
    </div>
  )
}
