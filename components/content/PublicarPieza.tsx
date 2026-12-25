'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { ReproductorDePieza } from '@/components/content/VideoDePieza'
import {
  NOMBRE_RED,
  redesDe,
  redLibre,
  TOPE_TEXTO,
  TOPE_TITULO,
  type PublicacionVista,
  type Red,
} from '@/lib/content/publicar'

type Datos = {
  publicaciones: PublicacionVista[]
  video: string | null
  miniatura: string | null
  puede: boolean
  motivo: 'rol' | 'estreno' | null
  cuentas: Record<Red, { conectada: boolean; nombre: string | null }>
}

const campo =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:text-sm'
const cuandoSale = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
/** Lo que espera un campo de fecha y hora: la hora local, sin zona. */
const paraCampo = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const enMarcha = (p: PublicacionVista) =>
  p.estado === 'enviando' || (p.estado === 'programada' && Date.parse(p.programada_at) <= Date.now())

/** Aprobar el vídeo terminado y publicarlo en las redes elegidas, ahora o a su hora. */
export function PublicarPieza({
  tenant,
  piezaId,
  tipo,
  tituloInicial,
  textoInicial,
  diaPrevisto,
  alPublicar,
  alProgramar,
}: {
  tenant: string
  piezaId: string
  tipo: string
  tituloInicial: string
  textoInicial: string
  /** Día previsto de la pieza (AAAA-MM-DD), si lo tiene. */
  diaPrevisto: string | null
  alPublicar: (enlace: string | null) => void
  alProgramar: (dia: string) => void
}) {
  const url = `/api/${tenant}/evergreen/contenido/publicaciones`
  const redes = redesDe(tipo)
  const [d, setD] = useState<Datos | null>(null)
  const [fallo, setFallo] = useState(false)
  const [intento, setIntento] = useState(0)
  const [elegidas, setElegidas] = useState<Red[]>([])
  const [texto, setTexto] = useState(textoInicial)
  const [titulo, setTitulo] = useState(tituloInicial.slice(0, TOPE_TITULO))
  const previsto = diaPrevisto && Date.parse(`${diaPrevisto}T18:00`) > Date.now() ? `${diaPrevisto}T18:00` : ''
  const [cuando, setCuando] = useState(previsto)
  const [viendo, setViendo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const avisarPublicada = useRef(alPublicar)
  useEffect(() => {
    avisarPublicada.current = alPublicar
  })
  const contadas = useRef(new Set<string>())

  const recibir = useCallback((publicaciones: PublicacionVista[], primera = false) => {
    for (const p of publicaciones) {
      if (p.estado !== 'publicada' || contadas.current.has(p.id)) continue
      contadas.current.add(p.id)
      if (!primera) avisarPublicada.current(p.enlace)
    }
    setD((antes) => antes && { ...antes, publicaciones })
  }, [])

  useEffect(() => {
    const corte = new AbortController()
    setFallo(false)
    fetch(`${url}?pieza=${piezaId}`, { signal: corte.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error()
        const j = (await r.json()) as Datos
        setD(j)
        recibir(j.publicaciones, true)
        const libre = (red: Red) => j.cuentas[red].conectada && redLibre(j.publicaciones.find((p) => p.red === red))
        setElegidas(redesDe(tipo).filter(libre))
      })
      .catch(() => {
        if (!corte.signal.aborted) setFallo(true)
      })
    return () => corte.abort()
  }, [url, piezaId, tipo, intento, recibir])

  const pedir = useCallback(
    async (cuerpo: Record<string, unknown>) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pieza: piezaId, ...cuerpo }),
      })
      const j = (await r.json().catch(() => ({}))) as { publicaciones?: PublicacionVista[]; error?: string }
      if (!r.ok || !j.publicaciones) throw new Error(j.error || 'No se ha podido completar. Vuelve a intentarlo.')
      return j.publicaciones
    },
    [url, piezaId]
  )

  // Mientras se publica, esta ventana va empujando el envío. Si se cierra, sigue solo en el servidor.
  const activa = !!d?.publicaciones.some(enMarcha)
  useEffect(() => {
    if (!activa) return
    let vigente = true
    let reloj: ReturnType<typeof setTimeout>
    const seguir = async () => {
      if (!document.hidden) {
        const p = await pedir({ accion: 'seguir' }).catch(() => null)
        if (vigente && p) recibir(p)
      }
      if (vigente) reloj = setTimeout(() => void seguir(), 8_000)
    }
    void seguir()
    return () => {
      vigente = false
      clearTimeout(reloj)
    }
  }, [activa, pedir, recibir])

  const hacer = async (cuerpo: Record<string, unknown>) => {
    setEnviando(true)
    setError(null)
    try {
      recibir(await pedir(cuerpo))
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido completar. Vuelve a intentarlo.')
      return false
    } finally {
      setEnviando(false)
    }
  }

  if (fallo)
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        No se pudo cargar la publicación.{' '}
        <button onClick={() => setIntento((n) => n + 1)} className="font-semibold underline">
          Reintentar
        </button>
      </p>
    )
  if (!d) return <Skeleton className="h-24" />

  const de = (red: Red) => d.publicaciones.find((p) => p.red === red)
  const libres = redes.filter((r) => redLibre(de(r)))
  const ocupadas = redes.filter((r) => !redLibre(de(r)))
  const topeTexto = Math.min(...(elegidas.length ? elegidas : redes).map((r) => TOPE_TEXTO[r]))
  const nombres = elegidas.map((r) => NOMBRE_RED[r]).join(' y ')

  const aprobar = async () => {
    const ok = await hacer({
      accion: 'aprobar',
      redes: elegidas,
      texto,
      titulo,
      video: d.video,
      cuando: cuando ? new Date(cuando).toISOString() : undefined,
    })
    if (!ok) return
    setElegidas([])
    if (cuando) {
      alProgramar(cuando.slice(0, 10))
      toast.success(`Aprobado. Sale el ${cuandoSale(new Date(cuando).toISOString())}.`)
    }
  }

  return (
    <div className="space-y-4">
      {ocupadas.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {ocupadas.map((red) => (
            <EstadoDeRed
              key={red}
              p={de(red)!}
              puede={d.puede}
              ocupado={enviando}
              alCancelar={() => void hacer({ accion: 'cancelar', red })}
              alAclarar={(salio, enlace) => void hacer({ accion: 'aclarar', red, salio, enlace })}
            />
          ))}
        </ul>
      )}

      {libres.length > 0 &&
        (!d.video ? (
          <p className="text-sm text-muted-foreground">Falta subir el vídeo terminado en el paso «Vídeo».</p>
        ) : !d.puede ? (
          <p className="text-sm text-muted-foreground">
            {d.motivo === 'estreno'
              ? 'La primera publicación desde la app la aprueba administración. Después ya puedes hacerlo tú.'
              : 'Lo revisa y lo publica administración, dirección, manager o marketing.'}
          </p>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row">
            <ReproductorDePieza src={d.video} miniatura={d.miniatura} viendo={viendo} onVer={() => setViendo(true)} />
            <div className="min-w-0 flex-1 space-y-3">
              <fieldset>
                <legend className="text-sm font-semibold text-foreground">Dónde se publica</legend>
                {libres.map((red) => {
                  const cuenta = d.cuentas[red]
                  const previa = de(red)
                  return (
                    <div key={red}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground sm:min-h-9">
                        <Checkbox
                          checked={elegidas.includes(red)}
                          disabled={!cuenta.conectada}
                          onCheckedChange={(v) =>
                            setElegidas((e) => redes.filter((r) => (r === red ? v === true : e.includes(r))))
                          }
                        />
                        {NOMBRE_RED[red]}
                        {cuenta.conectada ? (
                          cuenta.nombre && <span className="truncate text-muted-foreground">{cuenta.nombre}</span>
                        ) : (
                          <Link href={`/${tenant}/settings/integraciones`} className="text-muted-foreground underline">
                            Falta conectarla
                          </Link>
                        )}
                      </label>
                      {previa?.aviso && (
                        <p className="pb-1 pl-7 text-sm text-red-700 dark:text-red-400">{previa.aviso}</p>
                      )}
                    </div>
                  )
                })}
              </fieldset>
              {elegidas.includes('youtube') && (
                <label className="block space-y-1 text-sm text-muted-foreground">
                  Título en YouTube
                  <input
                    value={titulo}
                    maxLength={TOPE_TITULO}
                    onChange={(e) => setTitulo(e.target.value)}
                    className={campo}
                  />
                </label>
              )}
              <label className="block space-y-1 text-sm text-muted-foreground">
                Texto de la publicación
                <textarea value={texto} rows={5} onChange={(e) => setTexto(e.target.value)} className={campo} />
                {texto.length > topeTexto * 0.9 && (
                  <span className={texto.length > topeTexto ? 'text-red-700 dark:text-red-400' : ''}>
                    {texto.length} de {topeTexto} caracteres
                  </span>
                )}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm text-muted-foreground">
                  Cuándo
                  <select
                    value={cuando ? 'fecha' : 'ahora'}
                    onChange={(e) =>
                      setCuando(
                        e.target.value === 'ahora' ? '' : previsto || paraCampo(new Date(Date.now() + 3_600_000))
                      )
                    }
                    className={`${campo} min-h-11 sm:min-h-9`}
                  >
                    <option value="ahora">Ahora</option>
                    <option value="fecha">Elegir día y hora</option>
                  </select>
                </label>
                {cuando && (
                  <label className="block space-y-1 text-sm text-muted-foreground">
                    Día y hora
                    <input
                      type="datetime-local"
                      value={cuando}
                      min={paraCampo(new Date())}
                      onChange={(e) => e.target.value && setCuando(e.target.value)}
                      className={`${campo} min-h-11 sm:min-h-9`}
                    />
                  </label>
                )}
              </div>
              <Button
                disabled={enviando || !elegidas.length || texto.length > topeTexto}
                onClick={() => void aprobar()}
                className="max-sm:h-auto max-sm:min-h-11 max-sm:w-full max-sm:whitespace-normal"
              >
                {enviando
                  ? 'Comprobando…'
                  : !elegidas.length
                    ? 'Aprobar y publicar'
                    : cuando
                      ? `Aprobar y programar en ${nombres}`
                      : `Aprobar y publicar en ${nombres}`}
              </Button>
            </div>
          </div>
        ))}
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

function EstadoDeRed({
  p,
  puede,
  ocupado,
  alCancelar,
  alAclarar,
}: {
  p: PublicacionVista
  puede: boolean
  ocupado: boolean
  alCancelar: () => void
  alAclarar: (salio: boolean, enlace?: string) => void
}) {
  const [enlace, setEnlace] = useState('')
  const marcha = enMarcha(p)
  return (
    <li className="py-2 text-sm">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-semibold text-foreground">{NOMBRE_RED[p.red]}</span>
        <span className="flex min-w-0 flex-1 items-center gap-3 text-muted-foreground" aria-live="polite">
          {p.estado === 'publicada'
            ? `Publicado${p.publicada_at ? ` el ${cuandoSale(p.publicada_at)}` : ''}`
            : p.estado === 'dudosa'
              ? 'Sin confirmar'
              : marcha
                ? p.aviso || 'Publicando. Puedes cerrar esta ventana.'
                : `Sale el ${cuandoSale(p.programada_at)}${p.aprobada_por ? ` · aprobado por ${p.aprobada_por}` : ''}`}
        </span>
        {p.enlace && (
          <a href={p.enlace} target="_blank" rel="noreferrer" className="font-medium text-foreground underline">
            Ver
          </a>
        )}
        {p.estado === 'programada' && !marcha && puede && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={alCancelar}>
            Cancelar
          </Button>
        )}
      </div>
      {p.estado === 'dudosa' && (
        <div className="space-y-2 pb-1">
          <p className="text-amber-700 dark:text-amber-400">{p.aviso}</p>
          {puede && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={enlace}
                onChange={(e) => setEnlace(e.target.value)}
                placeholder="Enlace de la publicación"
                aria-label="Enlace de la publicación"
                className={campo}
              />
              <Button variant="outline" disabled={ocupado || !enlace.trim()} onClick={() => alAclarar(true, enlace)}>
                Sí salió
              </Button>
              <Button variant="outline" disabled={ocupado} onClick={() => alAclarar(false)}>
                No salió
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
