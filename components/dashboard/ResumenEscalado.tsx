'use client'

import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarCheck,
  CircleHelp,
  ClipboardList,
  Filter,
  Globe,
  Leaf,
  Megaphone,
  MessageSquare,
  Wallet,
} from 'lucide-react'
import { PanelDinero, type DatosDinero } from '@/components/dashboard/PanelDinero'
import { ConnectedFunnel } from '@/components/os/ConnectedFunnel'
import { Anillo, Barras, Medidor, PanelGrafico, SinDatoPanel } from '@/components/os/PiezasPanel'
import { Skeleton } from '@/components/ui/skeleton'
import { useTipoNegocio } from '@/lib/hooks/useTipoNegocio'
import { OBJETIVO_ASISTENCIA } from '@/lib/metrics/tipo-negocio'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { addDaysYmd } from '@/lib/dates/business'
import type { Medicion } from '@/lib/metrics/agregados'
import { conciliarLeads, conciliarVisitas } from '@/lib/tracking/conciliacion'

type Respuesta = {
  agregados: Record<string, Medicion>
  cash: { nuevo: number; recurrente: number; cobros: number } | null
  embudoPagado: {
    impresiones: number
    cpm: Medicion | null
    ctr: Medicion | null
    clics: number
    cpc: Medicion | null
    visitasPagina: number | null
    visitasMeta: number | null
    clicsAVisita: Medicion | null
    leads: number | null
    leadsMeta: number | null
    cpl: Medicion | null
  } | null
  consciencia: {
    campanas: number
    gasto: number
    impresiones: number
    alcance: number
    cpm: number | null
    costePorMilAlcance: number | null
  } | null
  origen: {
    total: number
    pago: number
    organico: number
    sinUtm: number
    pagoPct: number
    organicoPct: number
    sinUtmPct: number
  } | null
  typeform: {
    envios: number | null
    porOrigen: {
      contactos: number
      envios: number
      sinAtribucionPct: number
      porClase: {
        pago: number
        dm: number
        organico: number
        prueba: number
        roto: number
        sin_atribucion: number
      }
    } | null
  }
  agendas: { sinUtm: number | null; total: number | null }
  vistasLandingMeta?: number | null
  leadsCrm?: { total: number; pago: number } | null
  visitas?: {
    paginas: { ruta: string; visitas: number; sesiones: number }[]
    otras: { visitas: number; sesiones: number; rutas: number }
    total: number
    totalSesiones: number
    bots: number
    sinUrl: number
    fuera: number
  } | null
  cashNoConvertido: { moneda: string; importe: number; pagos: number }[]
  huecos: { fuente: string; motivo: string }[]
}

const eur = (v: number | null | undefined) => (v == null ? 'sin dato' : formatCurrency(v))
const dato = (m: Medicion | null | undefined) => m?.valor ?? null
const con = (nombre: string, m: Medicion | null | undefined, f: (n: number) => string) => {
  const v = dato(m)
  return v === null ? `${nombre}: sin dato` : `${nombre} ${f(v)}`
}
const dia = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' })

const PAGO = 'hsl(var(--serie-1))'
const ORGANICO = 'hsl(var(--serie-3))'
const SIN_ORIGEN = 'hsl(var(--serie-4))'
const MENSAJES = 'hsl(var(--serie-5))'
const CUOTAS = 'hsl(var(--serie-6))'

/**
 * Resumen de escalado dentro del dashboard: la foto del negocio del periodo
 * (dinero, embudo pagado, tráfico, formularios y agenda) sin ir a otra pantalla.
 */
export function ResumenEscalado({
  tenant,
  desde,
  hasta,
  dinero,
}: {
  tenant: string
  desde: string
  hasta: string
  dinero: DatosDinero
}) {
  const tipoNegocio = useTipoNegocio()
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [reintento, setReintento] = useState(0)
  // El parte admite como máximo 92 días: si el dashboard pide un periodo mayor, se muestra el
  // tramo final de 92 días y se dice en la cabecera, sin fallar ni fingir el total anual.
  const tope = addDaysYmd(hasta, -91)
  const recortado = desde < tope
  const desdeEfectivo = recortado ? tope : desde

  useEffect(() => {
    const cancelar = new AbortController()
    setDatos(null)
    setCargando(true)
    setError(null)
    fetch(`/api/${tenant}/evergreen/parte?desde=${desdeEfectivo}&hasta=${hasta}`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar el resumen')
        setDatos(j as Respuesta)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar el resumen')
      })
      .finally(() => {
        if (!cancelar.signal.aborted) setCargando(false)
      })
    return () => cancelar.abort()
  }, [tenant, desdeEfectivo, hasta, reintento])

  const a = datos?.agregados
  const e = datos?.embudoPagado
  const o = datos?.origen
  const f = datos?.typeform.porOrigen
  const cash = datos?.cash
  const asistencia = dato(a?.show_rate)
  const agendas = dato(a?.agendas)
  const objetivo = tipoNegocio ? OBJETIVO_ASISTENCIA[tipoNegocio] : undefined
  const llega = dato(e?.clicsAVisita)
  const conciliacion =
    e && datos?.vistasLandingMeta != null
      ? conciliarVisitas({ pixel: e.visitasPagina, meta: datos.vistasLandingMeta })
      : null
  const conciliacionLeads = e ? conciliarLeads({ crm: e.leads, meta: e.leadsMeta }) : null
  const visitas = datos?.visitas ?? null
  const registrado = cash ? cash.nuevo + cash.recurrente : 0
  const enteros = (n: number) => formatNumber(n, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
  const problematicos = f ? f.porClase.prueba + f.porClase.roto : 0

  return (
    <section className="space-y-4" aria-label="Resumen de escalado del negocio">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">Resumen del negocio · escalado</h3>
        <p className="text-xs text-muted-foreground">
          Del {dia(desdeEfectivo)} al {dia(hasta)}
          {recortado ? ' · tráfico, embudo y formularios: últimos 92 días del periodo' : ''}
        </p>
      </div>

      {error && !datos ? (
        <div className="dashboard-card flex flex-wrap items-center gap-3 border-amber-400/40 p-4 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden />
          <span className="flex-1 text-foreground">No se pudo leer el embudo, el tráfico y las agendas: {error}</span>
          <button
            type="button"
            onClick={() => setReintento((n) => n + 1)}
            className="rounded-md border border-border px-2.5 py-1 text-xs text-foreground hover:border-brand-500/60"
          >
            Reintentar
          </button>
        </div>
      ) : null}
      {datos && datos.huecos.length > 0 ? (
        <details className="rounded-lg border border-amber-400/40 bg-amber-400/5 px-3 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer text-amber-400">
            {datos.huecos.length === 1 ? 'Falta un dato' : `Faltan ${datos.huecos.length} datos`} de este periodo
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {datos.huecos.map((h) => (
              <li key={`${h.fuente}-${h.motivo}`}>
                {h.fuente}: {h.motivo}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <PanelDinero
          datos={dinero}
          invertido={recortado ? null : dato(a?.ad_spend)}
          cargandoInvertido={cargando && !datos}
          className="xl:col-span-2"
        />
        {!datos ? (
          cargando ? (
            <Skeleton className="min-h-80 rounded-2xl" />
          ) : null
        ) : (
          <PanelGrafico
            icono={Wallet}
            familia="dinero"
            titulo="De dónde viene lo cobrado"
            nota={cash ? `${formatNumber(cash.cobros)} cobros registrados, sin restar devoluciones` : undefined}
          >
            {cash && registrado > 0 ? (
              <Anillo
                grande
                etiqueta="Reparto de lo cobrado entre ventas nuevas y cuotas"
                centro={enteros(registrado)}
                bajoCentro="registrado"
                formato={enteros}
                porciones={[
                  { nombre: 'Ventas nuevas', valor: cash.nuevo, color: ORGANICO },
                  { nombre: 'Cuotas anteriores', valor: cash.recurrente, color: CUOTAS },
                ]}
              />
            ) : (
              <SinDatoPanel>
                {cash ? 'Sin cobros registrados en este periodo.' : 'Sin dato de los cobros.'}
              </SinDatoPanel>
            )}
          </PanelGrafico>
        )}
      </div>

      {!datos ? (
        cargando ? (
          <Skeleton className="h-56 w-full rounded-2xl" />
        ) : null
      ) : (
        <>
          <PanelGrafico
            icono={Filter}
            titulo="Del anuncio al lead"
            nota="Solo campañas de conversión; consciencia aparte. El tamaño es orientativo, no a escala"
          >
            {e && e.visitasPagina !== null && e.leads !== null ? (
              <>
                <ConnectedFunnel
                  compact
                  nota={null}
                  stages={[
                    { label: 'Impresiones', value: e.impresiones, detalle: con('CPM', e.cpm, formatCurrency) },
                    {
                      label: 'Clics en enlace',
                      value: e.clics,
                      paso: dato(e.ctr) === null ? undefined : con('CTR', e.ctr, (n) => formatPercent(n, 2)),
                      detalle: con('CPC', e.cpc, formatCurrency),
                    },
                    {
                      label: 'Visitas a la página',
                      value: e.visitasPagina,
                      paso: llega === null ? undefined : `${formatPercent(llega, 0)} de clics`,
                      detalle: 'Píxel Scalix, sesiones de pago',
                    },
                    {
                      label: 'Leads de pago CRM',
                      value: e.leads,
                      detalle: con('CPL', e.cpl, formatCurrency),
                    },
                  ]}
                />
                <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                  {datos.vistasLandingMeta != null && (
                    <p>
                      <span className="text-foreground">Visitas:</span> Meta declara{' '}
                      {formatNumber(datos.vistasLandingMeta)} visitas a la landing; el píxel Scalix cuenta{' '}
                      {formatNumber(e.visitasPagina)} sesiones de pago.
                      {conciliacion ? ` ${conciliacion.mensaje}` : ''}
                    </p>
                  )}
                  {e.leadsMeta != null && (
                    <p>
                      <span className="text-foreground">Leads de pago del CRM:</span> la etapa muestra solo los leads de
                      pago del CRM · Meta declara {formatNumber(e.leadsMeta)} leads.
                      {datos.leadsCrm
                        ? ` Contactos del periodo (todos los orígenes): ${formatNumber(datos.leadsCrm.total)}.`
                        : ''}
                      {conciliacionLeads ? ` ${conciliacionLeads.mensaje}` : ''}
                    </p>
                  )}
                  {e.leads !== null ? (
                    <p>
                      El CPL se calcula solo con los leads de pago del CRM, no con los contactos totales del periodo.
                    </p>
                  ) : null}
                </div>
              </>
            ) : e ? (
              <SinDatoPanel>
                {e.visitasPagina === null
                  ? 'No se pudo leer el píxel Scalix de visitas: no se puede medir cuántos clics llegan.'
                  : 'No se pudieron leer los leads del CRM: no se puede medir el CPL ni comparar con Meta.'}
              </SinDatoPanel>
            ) : (
              <SinDatoPanel>No hay campañas cargadas en este periodo. No es un cero: falta el dato.</SinDatoPanel>
            )}
          </PanelGrafico>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <PanelGrafico
              icono={CalendarCheck}
              familia="dinero"
              titulo="Agendas y asistencia"
              nota={
                objetivo
                  ? `Asistidas sobre asistidas y no-show. Objetivo: ${objetivo}%`
                  : 'Asistidas sobre asistidas y no-show'
              }
            >
              {asistencia === null ? (
                <SinDatoPanel>Aún no hay citas con resultado en este periodo.</SinDatoPanel>
              ) : (
                <div className="my-auto py-2">
                  <Medidor valor={asistencia} objetivo={objetivo} etiqueta="Asistencia" />
                </div>
              )}
              <dl className="mt-auto grid grid-cols-2 divide-x divide-border border-t border-border pt-4 text-center">
                <div>
                  <dd className="text-xl font-semibold tabular-nums text-foreground">
                    {agendas === null ? '—' : formatNumber(agendas)}
                  </dd>
                  <dt className="text-xs text-muted-foreground">agendas, canceladas incluidas</dt>
                </div>
                <div>
                  <dd className="text-xl font-semibold tabular-nums text-foreground">
                    {datos.agendas.sinUtm === null ? '—' : formatNumber(datos.agendas.sinUtm)}
                  </dd>
                  <dt className="text-xs text-muted-foreground">
                    {datos.agendas.total === null
                      ? 'reservas sin origen'
                      : `de ${formatNumber(datos.agendas.total)} reservas, sin origen`}
                  </dt>
                </div>
              </dl>
            </PanelGrafico>

            <PanelGrafico
              icono={Globe}
              familia="personas"
              titulo="De dónde viene el tráfico"
              nota={o ? `${formatNumber(o.total)} sesiones` : undefined}
            >
              {o && o.total > 0 ? (
                <Anillo
                  etiqueta="Reparto de las sesiones por origen"
                  centro={formatPercent(o.pagoPct, 0)}
                  bajoCentro="de pago"
                  porciones={[
                    { nombre: 'De pago', valor: o.pago, color: PAGO },
                    { nombre: 'Orgánico', valor: o.organico, color: ORGANICO },
                    { nombre: 'Sin origen (sin UTM)', valor: o.sinUtm, color: SIN_ORIGEN },
                  ]}
                />
              ) : (
                <SinDatoPanel>{o ? 'Sin sesiones web en este periodo.' : 'Sin dato del tráfico.'}</SinDatoPanel>
              )}
            </PanelGrafico>

            <PanelGrafico
              icono={ClipboardList}
              familia="social"
              titulo="Formularios por origen"
              className="md:col-span-2 xl:col-span-1"
              nota={
                datos.typeform.envios === null
                  ? undefined
                  : `${f ? `${formatNumber(f.contactos)} personas, ` : ''}${formatNumber(datos.typeform.envios)} envíos`
              }
            >
              {f && f.contactos > 0 ? (
                <>
                  <Barras
                    total={f.contactos}
                    filas={[
                      { nombre: 'Anuncios de Meta', valor: f.porClase.pago, color: PAGO, icono: Megaphone },
                      {
                        nombre: 'Mensajes directos',
                        valor: f.porClase.dm,
                        color: MENSAJES,
                        icono: MessageSquare,
                        familia: 'social',
                      },
                      {
                        nombre: 'Orgánico',
                        valor: f.porClase.organico,
                        color: ORGANICO,
                        icono: Leaf,
                        familia: 'dinero',
                      },
                      {
                        nombre: 'Sin atribución',
                        valor: f.porClase.sin_atribucion,
                        color: SIN_ORIGEN,
                        icono: CircleHelp,
                        familia: 'coste',
                      },
                    ]}
                  />
                  {problematicos > 0 ? (
                    <p className="mt-3 text-xs text-muted-foreground">
                      {formatNumber(problematicos)} de prueba o con el enlace roto, fuera de las barras
                    </p>
                  ) : null}
                </>
              ) : (
                <SinDatoPanel>
                  {f ? 'Sin formularios en este periodo.' : 'No se pudo leer de dónde vienen los formularios.'}
                </SinDatoPanel>
              )}
            </PanelGrafico>
          </div>

          {visitas && visitas.paginas.length > 0 ? (
            <details className="rounded-lg border border-border px-3 py-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                Páginas del periodo: {formatNumber(visitas.totalSesiones)} sesiones · {formatNumber(visitas.total)}{' '}
                páginas vistas
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="py-1.5 pr-3 font-medium">Página</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Sesiones</th>
                      <th className="py-1.5 text-right font-medium">Páginas vistas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visitas.paginas.map((p) => (
                      <tr key={p.ruta} className="border-b border-border/50 last:border-0">
                        <td className="py-1.5 pr-3 text-foreground">{p.ruta}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums text-foreground">
                          {formatNumber(p.sesiones)}
                        </td>
                        <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                          {formatNumber(p.visitas)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(visitas.bots > 0 || visitas.fuera > 0) && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {visitas.bots > 0 ? `${formatNumber(visitas.bots)} página(s) de bots excluidas.` : ''}{' '}
                    {visitas.fuera > 0
                      ? `${formatNumber(visitas.fuera)} página(s) de dominios fuera del sitio excluidas.`
                      : ''}
                  </p>
                )}
              </div>
            </details>
          ) : null}

          {datos.consciencia || datos.cashNoConvertido.length > 0 ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {datos.consciencia ? (
                <span>
                  Campañas de consciencia: {eur(datos.consciencia.gasto)} en {formatNumber(datos.consciencia.campanas)}{' '}
                  campañas, alcance {formatNumber(datos.consciencia.alcance)}. Fuera del CPL.
                </span>
              ) : null}
              {datos.cashNoConvertido.length > 0 ? (
                <span className="text-amber-400">
                  Cobros en otra moneda sin tipo de cambio, fuera de lo cobrado:{' '}
                  {datos.cashNoConvertido.map((c) => `${c.pagos} en ${c.moneda}`).join(', ')}.
                </span>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
