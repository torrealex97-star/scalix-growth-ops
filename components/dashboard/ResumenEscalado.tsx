'use client'

import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Wallet } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'
import { addDaysYmd } from '@/lib/dates/business'
import type { Medicion } from '@/lib/metrics/agregados'

type Respuesta = {
  agregados: Record<string, Medicion>
  cash: { nuevo: number; recurrente: number; cobros: number } | null
  embudoPagado: {
    cpm: Medicion | null
    ctr: Medicion | null
    clics: number
    cpc: Medicion | null
    visitasPagina: number
    clicsAVisita: Medicion | null
    leads: number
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
  cashNoConvertido: { moneda: string; importe: number; pagos: number }[]
  huecos: { fuente: string; motivo: string }[]
}

function Cifra({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{valor}</p>
      {nota ? <p className="mt-0.5 text-2xs text-muted-foreground">{nota}</p> : null}
    </div>
  )
}

function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{titulo}</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>
    </div>
  )
}

const eur = (v: number | null | undefined) => (v == null ? 'sin dato' : formatCurrency(v))
const med = (m: Medicion | null | undefined, f: (n: number) => string) =>
  !m || m.valor == null ? 'sin dato' : f(m.valor)

/**
 * Resumen de escalado dentro del dashboard: la foto del negocio del periodo
 * (dinero, embudo pagado, tráfico, formularios y agenda) sin ir a otra pantalla.
 */
export function ResumenEscalado({ tenant, desde, hasta }: { tenant: string; desde: string; hasta: string }) {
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

  if (cargando && !datos) return <Skeleton className="h-64 w-full" />
  if (error && !datos) {
    return (
      <div className="dashboard-card p-5">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-foreground">Resumen de escalado</h3>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">No se pudo leer el resumen: {error}</p>
        <button
          type="button"
          onClick={() => setReintento((n) => n + 1)}
          className="mt-3 rounded-md border border-border px-2.5 py-1 text-xs text-foreground hover:border-brand-500/60"
        >
          Reintentar
        </button>
      </div>
    )
  }
  if (!datos) return null

  const a = datos.agregados
  const e = datos.embudoPagado
  const t = datos.typeform
  const o = datos.origen
  return (
    <section className="dashboard-card space-y-5 p-5" aria-label="Resumen de escalado del negocio">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-brand-400" />
          <h3 className="text-sm font-semibold text-foreground">Resumen del negocio · escalado</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {desdeEfectivo === hasta ? hasta : `${desdeEfectivo} → ${hasta}`} · dinero, embudo, tráfico, formularios y
          agenda{recortado ? ' · últimos 92 días del periodo' : ' del periodo'}
        </p>
      </div>

      {datos.huecos.length > 0 && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Hay datos incompletos en el periodo: {datos.huecos.map((h) => `${h.fuente} (${h.motivo})`).join(', ')}.
        </p>
      )}

      <Grupo titulo="Dinero y agenda">
        <Cifra titulo="Inversión Meta" valor={med(a.ad_spend, (n) => formatCurrency(n))} nota="Cuentas seleccionadas" />
        <Cifra
          titulo="Facturación"
          valor={med(a.contracted_revenue, (n) => formatCurrency(n))}
          nota="Contratada (booked) por fecha de venta"
        />
        <Cifra
          titulo="Cash collected"
          valor={med(a.cash_collected, (n) => formatCurrency(n))}
          nota="Cobrado, devoluciones restadas"
        />
        <Cifra titulo="Ventas" valor={med(a.ventas, (n) => formatNumber(n))} nota="Sin reservas abiertas" />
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
        <Cifra titulo="Agendas" valor={med(a.agendas, (n) => formatNumber(n))} nota="Sin canceladas" />
        <Cifra
          titulo="Asistencia"
          valor={med(a.show_rate, (n) => formatPercent(n, 0))}
          nota="Asistidas / (asistidas + no presentadas)"
        />
      </Grupo>

      <Grupo titulo="Embudo de pago (Meta → web)">
        <Cifra titulo="CPM" valor={med(e?.cpm, (n) => formatCurrency(n))} nota="Coste por mil impresiones" />
        <Cifra titulo="CTR enlace" valor={med(e?.ctr, (n) => formatPercent(n, 2))} nota="Clics / impresiones" />
        <Cifra titulo="CPC" valor={med(e?.cpc, (n) => formatCurrency(n))} nota="Coste por clic en enlace" />
        <Cifra titulo="Clics en enlace" valor={e ? formatNumber(e.clics) : 'sin dato'} nota="Según Meta" />
        <Cifra titulo="Leads (Meta)" valor={e ? formatNumber(e.leads) : 'sin dato'} nota="Formularios de Meta" />
        <Cifra titulo="CPL" valor={med(e?.cpl, (n) => formatCurrency(n))} nota="Solo gasto de conversión" />
        <Cifra
          titulo="Visitas medidas"
          valor={e ? formatNumber(e.visitasPagina) : 'sin dato'}
          nota="Pixel propio, sin bots"
        />
        <Cifra
          titulo="Clics → visita"
          valor={med(e?.clicsAVisita, (n) => formatPercent(n, 0))}
          nota="Fuga entre anuncio y tracking"
        />
      </Grupo>

      <Grupo titulo="Tráfico y formularios de cualificación">
        <Cifra
          titulo="Tráfico de pago"
          valor={o ? formatPercent(o.pagoPct, 0) : 'sin dato'}
          nota={o ? `${formatNumber(o.pago)} de ${formatNumber(o.total)} sesiones` : undefined}
        />
        <Cifra
          titulo="Tráfico orgánico"
          valor={o ? formatPercent(o.organicoPct, 0) : 'sin dato'}
          nota={o ? `${formatNumber(o.organico)} sesiones` : undefined}
        />
        <Cifra
          titulo="Sin UTM"
          valor={o ? formatPercent(o.sinUtmPct, 0) : 'sin dato'}
          nota={o ? `${formatNumber(o.sinUtm)} sesiones sin origen` : undefined}
        />
        <Cifra
          titulo="Typeform enviados"
          valor={t.envios == null ? 'sin dato' : formatNumber(t.envios)}
          nota={t.porOrigen ? `${formatNumber(t.porOrigen.contactos)} personas distintas` : undefined}
        />
        <Cifra
          titulo="Form. de pago"
          valor={t.porOrigen ? formatNumber(t.porOrigen.porClase.pago) : 'sin dato'}
          nota="Meta"
        />
        <Cifra
          titulo="Form. de DM"
          valor={t.porOrigen ? formatNumber(t.porOrigen.porClase.dm) : 'sin dato'}
          nota="Instagram / TikTok"
        />
        <Cifra
          titulo="Form. orgánico"
          valor={t.porOrigen ? formatNumber(t.porOrigen.porClase.organico) : 'sin dato'}
          nota="Sin atribución no se esconde aquí"
        />
        <Cifra
          titulo="Form. sin atribución"
          valor={t.porOrigen ? formatNumber(t.porOrigen.porClase.sin_atribucion) : 'sin dato'}
          nota={
            t.porOrigen ? `${formatPercent(t.porOrigen.sinAtribucionPct, 1)} de las personas` : 'Atribución ilegible'
          }
        />
      </Grupo>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Wallet className="h-3.5 w-3.5" />
          {datos.cash
            ? `${formatNumber(datos.cash.cobros)} cobros clasificados nuevo/recurrente`
            : 'Cash nuevo/recurrente sin dato'}
        </span>
        {datos.consciencia ? (
          <span>
            Consciencia: {eur(datos.consciencia.gasto)} ({formatNumber(datos.consciencia.campanas)} campañas) · alcance{' '}
            {formatNumber(datos.consciencia.alcance)}
          </span>
        ) : null}
        {datos.agendas.total != null && datos.agendas.sinUtm != null ? (
          <span>
            Agendas sin utm_source: {formatNumber(datos.agendas.sinUtm)} de {formatNumber(datos.agendas.total)}
          </span>
        ) : null}
        {datos.cashNoConvertido.length > 0 ? (
          <span className="text-amber-400">
            Cobros en otra moneda sin tipo de cambio, fuera del cash:{' '}
            {datos.cashNoConvertido.map((c) => `${c.pagos} en ${c.moneda}`).join(', ')}.
          </span>
        ) : null}
      </div>
    </section>
  )
}
