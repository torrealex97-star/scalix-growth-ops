'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { addDaysYmd, businessToday } from '@/lib/dates/business'
import { formatNumber, formatPercent } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { SaludTracking } from '@/components/dashboard/SaludTracking'
import { DiccionarioMeta } from '@/components/dashboard/DiccionarioMeta'
import type { Medicion } from '@/lib/metrics/agregados'
import type { EmbudoPagado, OrigenUtm, VisitasPagina } from '@/lib/parte/embudo-web'
import type { FormulariosPorOrigen } from '@/lib/parte/typeform-origen'

type RespuestaParte = {
  periodo: { desde: string; hasta: string }
  definiciones: Record<string, string>
  agregados: Record<string, Medicion>
  cash: { nuevo: number; recurrente: number; cobros: number } | null
  embudoPagado: EmbudoPagado | null
  gastoPorClase: { total: number; conversion: number; consciencia: number } | null
  consciencia: {
    campanas: number
    gasto: number
    impresiones: number
    alcance: number
    cpm: number | null
    costePorMilAlcance: number | null
  } | null
  vistasLandingMeta: number | null
  visitas: VisitasPagina | null
  origen: OrigenUtm | null
  typeform: { envios: number | null; porOrigen: FormulariosPorOrigen | null }
  agendas: { sinUtm: number | null; total: number | null }
  huecos: { fuente: string; motivo: string }[]
  cashNoConvertido: { moneda: string; importe: number; pagos: number }[]
}

type PasosDm = {
  iniciadas: number
  leadEscribio: number
  atendidas: number
  continuaron: number
  cualificadas: number
  conEnlace: number | null
  agendadas: number | null
  ventas: number | null
}
type RespuestaDm = { periodoDias: number; parcial: boolean; embudo: PasosDm }

type Preset = 'hoy' | 'ayer' | '7d' | 'mes'
const PRESETS: { id: Preset; etiqueta: string }[] = [
  { id: 'hoy', etiqueta: 'Hoy' },
  { id: 'ayer', etiqueta: 'Ayer' },
  { id: '7d', etiqueta: 'Últimos 7 días' },
  { id: 'mes', etiqueta: 'Mes en curso' },
]

function rango(p: Preset): { desde: string; hasta: string } {
  const hoy = businessToday()
  if (p === 'hoy') return { desde: hoy, hasta: hoy }
  if (p === 'ayer') {
    const ayer = addDaysYmd(hoy, -1)
    return { desde: ayer, hasta: ayer }
  }
  if (p === '7d') return { desde: addDaysYmd(hoy, -6), hasta: hoy }
  return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy }
}

const eur = (n: number | null | undefined) => (n == null ? 'sin dato' : `${formatNumber(Math.round(n))} €`)
const eur2 = (n: number | null | undefined) =>
  n == null ? 'sin dato' : `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
const med = (m: Medicion | undefined, f: (n: number) => string) => (m?.valor == null ? 'sin dato' : f(m.valor))

/** Una cifra con su definición: el número solo no dice qué mide (booked vs collected, bruto, periodo). */
function Cifra({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{valor}</p>
      {nota ? <p className="mt-1 text-xs text-muted-foreground">{nota}</p> : null}
    </div>
  )
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="dashboard-card space-y-3 p-5">
      <h2 className="text-sm font-semibold text-foreground">{titulo}</h2>
      {children}
    </section>
  )
}

export default function ParteDelDiaPage() {
  const tenant = useTenant()
  const [preset, setPreset] = useState<Preset>('hoy')
  const periodo = useMemo(() => rango(preset), [preset])
  const [datos, setDatos] = useState<RespuestaParte | null>(null)
  const [dm, setDm] = useState<RespuestaDm | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    const cancelar = new AbortController()
    setCargando(true)
    setError(null)
    fetch(`/api/${tenant}/evergreen/parte?desde=${periodo.desde}&hasta=${periodo.hasta}`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar el parte')
        setDatos(j as RespuestaParte)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar el parte')
      })
      .finally(() => {
        if (!cancelar.signal.aborted) setCargando(false)
      })
    return () => cancelar.abort()
  }, [tenant, periodo])

  // El embudo de DMs ya existe como endpoint propio y mide los últimos N días desde hoy (no un rango exacto): se
  // pide con los días que cubre el periodo elegido y la pantalla lo dice. Si falla, solo esa sección queda sin dato.
  useEffect(() => {
    const cancelar = new AbortController()
    const dias = preset === 'mes' ? Number(businessToday().slice(8)) : preset === '7d' ? 7 : preset === 'ayer' ? 2 : 1
    setDm(null)
    fetch(`/api/${tenant}/evergreen/conversaciones/embudo?dias=${dias}`, { signal: cancelar.signal })
      .then(async (r) => (r.ok ? ((await r.json()) as RespuestaDm) : null))
      .then((j) => {
        if (!cancelar.signal.aborted) setDm(j)
      })
      .catch(() => undefined)
    return () => cancelar.abort()
  }, [tenant, preset])

  const a = datos?.agregados
  const e = datos?.embudoPagado

  return (
    <div className="space-y-4 p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Parte de escalado</h1>
          <p className="text-sm text-muted-foreground">
            {periodo.desde === periodo.hasta ? periodo.desde : `${periodo.desde} → ${periodo.hasta}`} · cada cifra dice
            qué mide
          </p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              aria-pressed={preset === p.id}
              className={`rounded-md border px-3 py-1.5 text-sm ${
                preset === p.id
                  ? 'border-brand-500 bg-brand-500/10 text-foreground'
                  : 'border-border text-muted-foreground'
              }`}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
      </header>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {cargando && !datos ? <Skeleton className="h-48 w-full" /> : null}

      {datos && a ? (
        <>
          {datos.huecos.length > 0 ? (
            <div className="rounded-lg border border-amber-500/40 p-3 text-sm">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden /> Datos que faltan o están incompletos
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                {datos.huecos.map((h) => (
                  <li key={`${h.fuente}-${h.motivo}`}>
                    {h.fuente}: {h.motivo}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <Seccion titulo="Bloque superior">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Cifra
                titulo="Inversión (Meta)"
                valor={med(a.ad_spend, eur2)}
                nota="Gasto de las cuentas seleccionadas"
              />
              <Cifra
                titulo="Agendas"
                valor={med(a.agendas, (n) => formatNumber(n))}
                nota="Por fecha de la cita, sin canceladas"
              />
              <Cifra
                titulo="Show rate"
                valor={med(a.show_rate, (n) => formatPercent(n, 0))}
                nota="Asistidas / agendadas con fecha pasada"
              />
              <Cifra titulo="Ventas" valor={med(a.ventas, (n) => formatNumber(n))} nota="Sin reservas abiertas" />
              <Cifra
                titulo="Facturación (booked)"
                valor={med(a.contracted_revenue, eur)}
                nota="Contratada por fecha de venta, bruto"
              />
              <Cifra
                titulo="Cash collected"
                valor={med(a.cash_collected, eur)}
                nota="Por fecha de cobro, bruto, reembolsos restados"
              />
              <Cifra
                titulo="Cash nuevo"
                valor={datos.cash ? eur(datos.cash.nuevo) : 'sin dato'}
                nota="Primer cobro de cada venta"
              />
              <Cifra
                titulo="Cash recurrente"
                valor={datos.cash ? eur(datos.cash.recurrente) : 'sin dato'}
                nota="Cuotas de ventas anteriores"
              />
            </div>
            <p className="text-xs text-muted-foreground">{datos.definiciones.cashNuevoRecurrente}</p>
            {datos.cashNoConvertido.length > 0 ? (
              <p className="text-xs text-amber-400">
                Hay cobros en otra moneda sin tipo de cambio, fuera del cash:{' '}
                {datos.cashNoConvertido.map((c) => `${c.pagos} en ${c.moneda}`).join(', ')}.
              </p>
            ) : null}
          </Seccion>

          <Seccion titulo="Embudo de DMs (Instagram y TikTok)">
            {dm ? (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Cifra titulo="Conversaciones iniciadas" valor={formatNumber(dm.embudo.iniciadas)} />
                  <Cifra titulo="Atendidas" valor={formatNumber(dm.embudo.atendidas)} />
                  <Cifra titulo="Cualificadas" valor={formatNumber(dm.embudo.cualificadas)} />
                  <Cifra
                    titulo="Con enlace de agenda"
                    valor={dm.embudo.conEnlace == null ? 'sin dato' : formatNumber(dm.embudo.conEnlace)}
                  />
                  <Cifra
                    titulo="Agendadas"
                    valor={dm.embudo.agendadas == null ? 'sin dato' : formatNumber(dm.embudo.agendadas)}
                  />
                  <Cifra
                    titulo="Ventas"
                    valor={dm.embudo.ventas == null ? 'sin dato' : formatNumber(dm.embudo.ventas)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Últimos {dm.periodoDias} día(s) desde hoy{dm.parcial ? ' · lectura parcial por tope de filas' : ''}.
                  El reparto pagado vs orgánico y por setter se muestra en Conversaciones.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Sin datos de conversaciones para este periodo.</p>
            )}
          </Seccion>

          <Seccion titulo="Embudo de pago (VSL)">
            {e ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Cifra titulo="CPM" valor={med(e.cpm, eur2)} />
                <Cifra titulo="CTR enlace" valor={med(e.ctr, (n) => formatPercent(n, 2))} />
                <Cifra titulo="Clics en enlace" valor={formatNumber(e.clics)} nota="Según Meta" />
                <Cifra titulo="CPC" valor={med(e.cpc, eur2)} />
                <Cifra titulo="Visitas medidas" valor={formatNumber(e.visitasPagina)} nota="Pixel propio, sin bots" />
                <Cifra
                  titulo="Clics → visita"
                  valor={med(e.clicsAVisita, (n) => formatPercent(n, 0))}
                  nota="Fuga entre anuncio y tracking"
                />
                <Cifra titulo="Leads (Meta)" valor={formatNumber(e.leads)} />
                <Cifra
                  titulo="CPL"
                  valor={med(e.cpl, eur2)}
                  nota={datos.gastoPorClase ? 'Solo gasto de conversión' : undefined}
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Sin campañas cargadas en el periodo: no es cero, es que no hay dato.
              </p>
            )}
            {datos.gastoPorClase && datos.consciencia ? (
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  Consciencia (visualización) · fuera de CPL, coste por agenda y CAC
                </p>
                <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <Cifra
                    titulo="Gasto consciencia"
                    valor={eur2(datos.consciencia.gasto)}
                    nota={`${datos.consciencia.campanas} campaña(s)`}
                  />
                  <Cifra
                    titulo="Gasto conversión"
                    valor={eur2(datos.gastoPorClase.conversion)}
                    nota="El que entra en CPL y CAC"
                  />
                  <Cifra titulo="CPM consciencia" valor={eur2(datos.consciencia.cpm)} />
                  <Cifra
                    titulo="Alcance"
                    valor={formatNumber(datos.consciencia.alcance)}
                    nota={`Coste por mil: ${eur2(datos.consciencia.costePorMilAlcance)}`}
                  />
                </div>
              </div>
            ) : null}
            {datos.typeform.envios != null ? (
              <p className="text-xs text-muted-foreground">
                Formularios Typeform enviados: {formatNumber(datos.typeform.envios)}
              </p>
            ) : null}
          </Seccion>

          <Seccion titulo="Formularios de cualificación por origen">
            {datos.typeform.porOrigen ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {formatNumber(datos.typeform.porOrigen.contactos)} personas distintas en{' '}
                  {formatNumber(datos.typeform.porOrigen.envios)} envíos. El origen sale de la atribución de cada
                  contacto; sin atribución no se esconde en orgánico.
                </p>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                  <Cifra titulo="Pago (Meta)" valor={formatNumber(datos.typeform.porOrigen.porClase.pago)} />
                  <Cifra titulo="DM (TikTok/IG)" valor={formatNumber(datos.typeform.porOrigen.porClase.dm)} />
                  <Cifra titulo="Orgánico" valor={formatNumber(datos.typeform.porOrigen.porClase.organico)} />
                  <Cifra
                    titulo="Sin atribución"
                    valor={formatNumber(datos.typeform.porOrigen.porClase.sin_atribucion)}
                    nota={`${formatPercent(datos.typeform.porOrigen.sinAtribucionPct, 1)} de las personas`}
                  />
                  <Cifra
                    titulo="Pruebas y enlaces rotos"
                    valor={formatNumber(
                      datos.typeform.porOrigen.porClase.prueba + datos.typeform.porOrigen.porClase.roto
                    )}
                    nota="No cuentan como lead"
                  />
                </div>
                <ul className="space-y-1 text-xs text-foreground">
                  {datos.typeform.porOrigen.grupos.slice(0, 8).map((g) => (
                    <li key={`${g.clase}-${g.fuente}`}>
                      {g.fuente}{' '}
                      <span className="text-muted-foreground">
                        · {g.clase.replace('_', ' ')} · {formatNumber(g.contactos)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                No se pudo leer la atribución de los formularios: sin dato, no es cero.
              </p>
            )}
          </Seccion>

          <Seccion titulo="Visitas por página exacta">
            {datos.visitas && datos.visitas.paginas.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {datos.visitas.paginas.map((p) => (
                  <li key={p.ruta} className="flex justify-between gap-3">
                    <span className="truncate text-foreground" title={p.ruta}>
                      {p.ruta}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatNumber(p.visitas)} visitas · {formatNumber(p.sesiones)} sesiones
                    </span>
                  </li>
                ))}
                {datos.visitas.otras.rutas > 0 ? (
                  <li className="text-xs text-muted-foreground">
                    + {datos.visitas.otras.rutas} páginas más ({formatNumber(datos.visitas.otras.visitas)} visitas)
                  </li>
                ) : null}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Sin visitas medidas en el periodo.</p>
            )}
            {datos.visitas ? (
              <p className="text-xs text-muted-foreground">
                {formatNumber(datos.visitas.bots)} eventos de bots excluidos · {formatNumber(datos.visitas.sinUrl)} sin
                URL.
              </p>
            ) : null}
          </Seccion>

          <Seccion titulo="Origen del tráfico (UTM)">
            {datos.origen && datos.origen.total > 0 ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <Cifra
                    titulo="De pago"
                    valor={formatPercent(datos.origen.pagoPct, 0)}
                    nota={`${formatNumber(datos.origen.pago)} sesiones`}
                  />
                  <Cifra
                    titulo="Orgánico"
                    valor={formatPercent(datos.origen.organicoPct, 0)}
                    nota={`${formatNumber(datos.origen.organico)} sesiones`}
                  />
                  <Cifra
                    titulo="Sin UTM"
                    valor={formatPercent(datos.origen.sinUtmPct, 0)}
                    nota={`${formatNumber(datos.origen.sinUtm)} sesiones`}
                  />
                </div>
                <ul className="space-y-1 text-sm">
                  {datos.origen.fuentes.slice(0, 8).map((f) => (
                    <li key={`${f.fuente}|${f.medio}`} className="flex justify-between gap-3">
                      <span className="text-foreground">
                        {f.fuente}
                        {f.medio ? ` / ${f.medio}` : ''}
                        {f.roto ? ' · plantilla sin resolver' : ''}
                      </span>
                      <span className="tabular-nums text-muted-foreground">{formatNumber(f.sesiones)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Sin sesiones web en el periodo.</p>
            )}
            {datos.agendas.total != null && datos.agendas.sinUtm != null ? (
              <p className="text-xs text-muted-foreground">
                Agendas creadas en el periodo sin utm_source: {formatNumber(datos.agendas.sinUtm)} de{' '}
                {formatNumber(datos.agendas.total)}.
              </p>
            ) : null}
          </Seccion>

          <SaludTracking tenant={tenant} />
          <DiccionarioMeta tenant={tenant} />
        </>
      ) : null}
    </div>
  )
}
