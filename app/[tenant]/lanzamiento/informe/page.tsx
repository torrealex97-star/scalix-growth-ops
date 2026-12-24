'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, Info, Loader2 } from 'lucide-react'
import { Estado, TONO, Tabla, type Tono } from '@/components/cobros/tabla'
import { NavLanzamiento } from '@/components/lanzamiento/NavLanzamiento'
import { diaEvento, tonoBuenos } from '@/components/lanzamiento/tipos'
import { BarraPct, EmbudoCinta, Plegado, Tarjeta, parteDe, type EtapaCinta } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTenant } from '@/lib/tenant-context'
import { formatDateTime, formatNumber, formatPercent } from '@/lib/utils'
import type { PasoEmbudo, Veredicto, Accion, DatoFaltante, ItemDistribucion } from '@/lib/launch/informe'

// INFORME DEL LANZAMIENTO: DATA (qué pasó, medido) y ACCIONES (qué cambiar por culpa de eso).
// Reglas de la pantalla: cada porcentaje lleva su n; un dato que no se puede medir se dice «no
// disponible» (nunca un 0); las acciones citan la cifra que las justifica.

type Lanzamiento = { id: string; label: string; fecha: string }
type Informe = {
  lanzamiento: Lanzamiento
  muestraCompleta: boolean
  registrados: number
  conEncuesta: number
  embudo: PasoEmbudo[]
  anuncios: {
    anuncio: string
    totalLeads: number
    conEncuesta: number
    avgQuality: number
    pctBuenos: number
    citas: number
    muestraCorta: boolean
    veredicto: Veredicto
  }[]
  frenos: { base: number; items: ItemDistribucion[] }
  frases: { base: number; items: { frase: string; personas: number; pct: number }[] }
  faltan: DatoFaltante[]
  acciones: Accion[]
}

const VEREDICTO: Record<Veredicto, { texto: string; tono: Tono }> = {
  escalar: { texto: 'Escalar', tono: 'verde' },
  mantener: { texto: 'Mantener', tono: 'gris' },
  apagar: { texto: 'Apagar', tono: 'rojo' },
  muestra_corta: { texto: 'Pocos datos', tono: 'gris' },
}

const TONO_AREA: Record<Accion['area'], Tono> = {
  anuncios: 'violeta',
  embudo: 'ambar',
  audiencia: 'marca',
  datos: 'gris',
}

/** Cada paso, y con qué se compara. */
const PASOS: Record<string, { nombre: string; base?: string; de?: string }> = {
  registrados: { nombre: 'Registrados' },
  confirmados: { nombre: 'Confirmaron', base: 'registrados', de: 'de registrados' },
  agendados: { nombre: 'Agendaron', base: 'registrados', de: 'de registrados' },
  asistieron: { nombre: 'Asistieron', base: 'agendados', de: 'de agendas' },
  ventas: { nombre: 'Compraron', base: 'asistieron', de: 'de asistentes' },
}

const MOMENTOS = [
  { id: 'intermedio', nombre: 'Intermedio', cuando: 'A mitad del calentamiento' },
  { id: 'final', nombre: 'Final', cuando: 'Al cerrar el carrito' },
] as const

const respuestas = (n: number) => `${formatNumber(n)} ${n === 1 ? 'respuesta' : 'respuestas'}`

export default function InformeLanzamientoPage() {
  const tenant = useTenant()
  const [cal, setCal] = useState<Lanzamiento[]>([])
  const [launchId, setLaunchId] = useState('')
  const [informe, setInforme] = useState<Informe | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const ac = useRef<AbortController | null>(null)
  const [guardados, setGuardados] = useState<{ id: string; momento: 'intermedio' | 'final'; generadoAt: string }[]>([])
  const [puedeGuardar, setPuedeGuardar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [menu, setMenu] = useState(false)
  const base = `/api/${tenant}/evergreen/lanzamiento`

  const cargarGuardados = async (id: string) => {
    try {
      const r = await fetch(`${base}/informe/guardados?launch=${id}`)
      const j = await r.json()
      if (r.ok) {
        setGuardados(j.guardados)
        setPuedeGuardar(Boolean(j.puedeGuardar))
      }
    } catch {
      /* la lista es secundaria: el informe en pantalla no depende de ella */
    }
  }

  const guardar = async (momento: 'intermedio' | 'final') => {
    setGuardando(true)
    setError(null)
    try {
      const r = await fetch(`${base}/informe/guardados`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ launchId, momento }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar')
      await cargarGuardados(launchId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setGuardando(false)
    }
  }

  const cargar = async (id: string) => {
    void cargarGuardados(id)
    ac.current?.abort()
    const a = new AbortController()
    ac.current = a
    setCargando(true)
    setError(null)
    try {
      const r = await fetch(`${base}/informe?launch=${id}`, { signal: a.signal })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo generar el informe')
      setInforme(j as Informe)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setInforme(null)
        setError(e instanceof Error ? e.message : 'Error de conexión')
      }
    } finally {
      if (ac.current === a) setCargando(false)
    }
  }

  useEffect(() => {
    const a = new AbortController()
    ;(async () => {
      try {
        const r = await fetch(`${base}?solo=calendario`, { signal: a.signal })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'No se pudo leer el calendario')
        const lista = (j.calendario ?? []) as Lanzamiento[]
        setCal(lista)
        const inicial = (j.activo as Lanzamiento | null)?.id ?? lista[0]?.id ?? ''
        setLaunchId(inicial)
        if (inicial) await cargar(inicial)
        else setCargando(false)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          setError(e instanceof Error ? e.message : 'Error de conexión')
          setCargando(false)
        }
      }
    })()
    return () => {
      a.abort()
      ac.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  const pasos = informe?.embudo.filter((p) => p.id !== 'invitados') ?? []
  const n = (id: string) => pasos.find((p) => p.id === id)?.n ?? null
  const etapas = pasos.flatMap((p): EtapaCinta[] => {
    if (p.n === null) return []
    const paso = PASOS[p.id]
    if (!paso) return []
    const total = n('registrados') ?? 0
    const previo = paso.base ? n(paso.base) : null
    // Quien compró sin pasar por la llamada haría salir más de un 100 %: entonces se mide sobre los registrados.
    const dentro = previo !== null && previo > 0 && p.n <= previo
    const base = dentro ? previo : total
    return [
      {
        nombre: paso.nombre,
        valor: p.n,
        detalle: !paso.base ? 'en total' : parteDe(p.n, base, dentro ? (paso.de ?? '') : 'de registrados'),
      },
    ]
  })
  const sinDato = pasos.filter((p) => p.n === null).map((p) => (PASOS[p.id]?.nombre ?? p.etiqueta).toLowerCase())
  const cambios = informe?.acciones.filter((a) => a.area !== 'datos') ?? []
  const maxFreno = Math.max(1, ...(informe?.frenos.items.map((f) => f.pct) ?? []))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Informe del lanzamiento</h1>
          <p className="mt-1 text-sm text-muted-foreground">Qué pasó y qué cambiar en el próximo.</p>
        </div>
        {puedeGuardar && informe && !cargando && (
          <Popover open={menu} onOpenChange={setMenu}>
            <PopoverTrigger asChild>
              <Button variant="outline" disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar informe'} <ChevronDown className="ml-1.5 h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-1">
              {MOMENTOS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMenu(false)
                    void guardar(m.id)
                  }}
                  className="block w-full rounded-md px-2.5 py-2 text-left hover:bg-muted"
                >
                  <span className="block text-sm text-foreground">{m.nombre}</span>
                  <span className="block text-xs text-muted-foreground">{m.cuando}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        )}
      </div>

      <NavLanzamiento tenant={tenant} />

      {cal.length > 0 && (
        <select
          aria-label="Lanzamiento"
          value={launchId}
          onChange={(e) => {
            setLaunchId(e.target.value)
            void cargar(e.target.value)
          }}
          className="h-9 max-w-full rounded-lg border border-border bg-card px-3 text-sm"
        >
          {cal.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label} · {diaEvento(l.fecha)}
            </option>
          ))}
        </select>
      )}

      {cargando && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Generando informe…
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      {!cargando && !error && cal.length === 0 && (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Aún no hay lanzamientos que analizar.
        </p>
      )}

      {informe && !cargando && (
        <>
          {!informe.muestraCompleta && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Info className="h-4 w-4" /> Hay más de 5.000 registros: los porcentajes se calculan sobre los primeros
              5.000.
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <Tarjeta titulo="De registrado a venta">
              {informe.registrados > 0 ? (
                <EmbudoCinta etapas={etapas} />
              ) : (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  Nadie se registró en este lanzamiento.
                </p>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                {sinDato.length > 0 && `Sin dato de quienes ${sinDato.join(' ni ')}: no es un cero. `}
                Falta saber quién entró al directo, entre confirmar y agendar.
              </p>
            </Tarjeta>
            <Tarjeta titulo="Qué cambiar en el próximo" nota="cada una con su dato">
              {cambios.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  Con los datos actuales no hay ningún cambio que se justifique con una cifra.
                </p>
              ) : (
                <ol className="mt-2 divide-y divide-border">
                  {cambios.map((a, i) => (
                    <li key={i} className="flex gap-3 py-3">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold"
                        style={{
                          color: TONO[TONO_AREA[a.area]],
                          background: `color-mix(in srgb, ${TONO[TONO_AREA[a.area]]} 18%, transparent)`,
                        }}
                        aria-hidden
                      >
                        {i + 1}
                      </span>
                      <div>
                        <p className="text-sm text-foreground">{a.texto}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{a.dato}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Tarjeta>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Tarjeta titulo="Qué les frena" nota={respuestas(informe.frenos.base)}>
              {informe.frenos.base === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Nadie ha contestado esa pregunta.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {informe.frenos.items.map((f) => (
                    <li
                      key={f.texto}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_3rem] items-center gap-3 text-sm"
                      title={`${f.texto}: ${formatNumber(f.n)} personas`}
                    >
                      <span className="line-clamp-2 text-foreground">{f.texto}</span>
                      <span className="h-3 overflow-hidden rounded-[4px] bg-foreground/5" aria-hidden>
                        <span
                          className="block h-full rounded-[4px]"
                          style={{
                            width: `${(f.pct / maxFreno) * 100}%`,
                            background: `linear-gradient(90deg, color-mix(in srgb, ${TONO.violeta} 50%, black), ${TONO.violeta})`,
                          }}
                        />
                      </span>
                      <span className="text-right font-semibold tabular-nums">{formatPercent(f.pct, 0)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
            <Tarjeta titulo="Lo que dicen, con sus palabras" nota={respuestas(informe.frases.base)}>
              {informe.frases.items.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {informe.frases.base > 0
                    ? 'Ninguna frase la repiten al menos 3 personas.'
                    : 'Nadie ha escrito texto libre.'}
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-border text-sm">
                  {informe.frases.items.map((f) => (
                    <li key={f.frase} className="flex items-baseline justify-between gap-3 py-2.5">
                      <span className="text-foreground">«{f.frase}»</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {formatNumber(f.personas)} personas
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          </div>

          {informe.anuncios.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              Ningún anuncio llega al mínimo de leads para compararse, o los leads no guardan de qué anuncio vienen.
            </p>
          ) : (
            <Tabla columnas={['Anuncio', 'Leads', 'Buenos leads', 'Agendaron', 'Qué hacer']} minimo="min-w-[680px]">
              {informe.anuncios.map((a) => (
                <tr key={a.anuncio} className="border-b border-border/50 last:border-0">
                  <td className="max-w-[20rem] truncate p-3 font-medium text-foreground" title={a.anuncio}>
                    {a.anuncio}
                  </td>
                  <td className="p-3 tabular-nums">{formatNumber(a.totalLeads)}</td>
                  <td className="p-3" title={`Sobre ${formatNumber(a.conEncuesta)} encuestas`}>
                    {a.conEncuesta > 0 ? <BarraPct valor={a.pctBuenos} tono={tonoBuenos(a, informe.anuncios)} /> : '—'}
                  </td>
                  <td className="p-3 tabular-nums">{n('agendados') === null ? '—' : formatNumber(a.citas)}</td>
                  <td className="p-3">
                    <Estado tono={VEREDICTO[a.veredicto].tono}>{VEREDICTO[a.veredicto].texto}</Estado>
                  </td>
                </tr>
              ))}
            </Tabla>
          )}

          <Plegado
            titulo="Informes guardados"
            resumen={
              guardados.length === 0
                ? 'Ninguno'
                : `${guardados.length} · ${guardados[0].momento}, ${formatDateTime(guardados[0].generadoAt)}`
            }
          >
            <div className="px-5 pb-5">
              <p className="text-xs text-muted-foreground">Una foto fija: no cambia aunque los datos sí lo hagan.</p>
              <ul className="mt-2 divide-y divide-border text-sm">
                {guardados.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-foreground">
                      {g.momento === 'final' ? 'Final' : 'Intermedio'}{' '}
                      <span className="text-muted-foreground">· {formatDateTime(g.generadoAt)}</span>
                    </span>
                    <a
                      href={`${base}/informe/guardados?id=${g.id}&formato=html`}
                      className="text-brand-400 hover:underline"
                    >
                      Descargar
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </Plegado>

          {informe.faltan.length > 0 && (
            <Plegado titulo="Datos que faltan" resumen={`${informe.faltan.length}, y cómo tenerlos`}>
              <ul className="space-y-3 px-5 pb-5 text-sm">
                {informe.faltan.map((f) => (
                  <li key={f.id}>
                    <p className="text-foreground">{f.mensaje}</p>
                    <p className="text-xs text-muted-foreground">{f.solucion}</p>
                  </li>
                ))}
              </ul>
            </Plegado>
          )}
        </>
      )}
    </div>
  )
}
