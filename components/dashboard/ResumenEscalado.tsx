'use client'

import { KPICard } from '@/components/os/DashboardKPICard'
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
        <KPICard
          compact
          title="Inversión Meta"
          value={med(a.ad_spend, (n) => formatCurrency(n))}
          description="Cuentas seleccionadas"
        />
        <KPICard
          compact
          title="Facturación"
          value={med(a.contracted_revenue, (n) => formatCurrency(n))}
          description="Contratada (booked) por fecha de venta"
        />
        <KPICard
          compact
          title="Cash collected"
          value={med(a.cash_collected, (n) => formatCurrency(n))}
          description="Cobrado, devoluciones restadas"
        />
        <KPICard
          compact
          title="Ventas"
          value={med(a.ventas, (n) => formatNumber(n))}
          description="Sin reservas abiertas"
        />
        <KPICard
          compact
          title="Cash nuevo"
          value={datos.cash ? eur(datos.cash.nuevo) : 'sin dato'}
          description="Primer cobro de cada venta"
        />
        <KPICard
          compact
          title="Cash recurrente"
          value={datos.cash ? eur(datos.cash.recurrente) : 'sin dato'}
          description="Cuotas de ventas anteriores"
        />
        <KPICard
          compact
          title="Agendas"
          value={med(a.agendas, (n) => formatNumber(n))}
          description="Canceladas incluidas"
        />
        <KPICard
          compact
          title="Asistencia"
          value={med(a.show_rate, (n) => formatPercent(n, 0))}
          description="Asistidas / (asistidas + no presentadas)"
        />
      </Grupo>

      <Grupo titulo="Embudo de pago (Meta → web)">
        <KPICard
          compact
          title="CPM"
          value={med(e?.cpm, (n) => formatCurrency(n))}
          description="Coste por mil impresiones"
        />
        <KPICard
          compact
          title="CTR enlace"
          value={med(e?.ctr, (n) => formatPercent(n, 2))}
          description="Clics / impresiones"
        />
        <KPICard
          compact
          title="CPC"
          value={med(e?.cpc, (n) => formatCurrency(n))}
          description="Coste por clic en enlace"
        />
        <KPICard
          compact
          title="Clics en enlace"
          value={e ? formatNumber(e.clics) : 'sin dato'}
          description="Según Meta"
        />
        <KPICard
          compact
          title="Leads (Meta)"
          value={e ? formatNumber(e.leads) : 'sin dato'}
          description="Formularios de Meta"
        />
        <KPICard
          compact
          title="CPL"
          value={med(e?.cpl, (n) => formatCurrency(n))}
          description="Solo gasto de conversión"
        />
        <KPICard
          compact
          title="Visitas medidas"
          value={e ? formatNumber(e.visitasPagina) : 'sin dato'}
          description="Pixel propio, sin bots"
        />
        <KPICard
          compact
          title="Clics → visita"
          value={med(e?.clicsAVisita, (n) => formatPercent(n, 0))}
          description="Fuga entre anuncio y tracking"
        />
      </Grupo>

      <Grupo titulo="Tráfico y formularios de cualificación">
        <KPICard
          compact
          title="Tráfico de pago"
          value={o ? formatPercent(o.pagoPct, 0) : 'sin dato'}
          description={o ? `${formatNumber(o.pago)} de ${formatNumber(o.total)} sesiones` : undefined}
        />
        <KPICard
          compact
          title="Tráfico orgánico"
          value={o ? formatPercent(o.organicoPct, 0) : 'sin dato'}
          description={o ? `${formatNumber(o.organico)} sesiones` : undefined}
        />
        <KPICard
          compact
          title="Sin UTM"
          value={o ? formatPercent(o.sinUtmPct, 0) : 'sin dato'}
          description={o ? `${formatNumber(o.sinUtm)} sesiones sin origen` : undefined}
        />
        <KPICard
          compact
          title="Typeform enviados"
          value={t.envios == null ? 'sin dato' : formatNumber(t.envios)}
          description={t.porOrigen ? `${formatNumber(t.porOrigen.contactos)} personas distintas` : undefined}
        />
        <KPICard
          compact
          title="Form. de pago"
          value={t.porOrigen ? formatNumber(t.porOrigen.porClase.pago) : 'sin dato'}
          description="Meta"
        />
        <KPICard
          compact
          title="Form. de DM"
          value={t.porOrigen ? formatNumber(t.porOrigen.porClase.dm) : 'sin dato'}
          description="Instagram / TikTok"
        />
        <KPICard
          compact
          title="Form. orgánico"
          value={t.porOrigen ? formatNumber(t.porOrigen.porClase.organico) : 'sin dato'}
          description="Sin atribución no se esconde aquí"
        />
        <KPICard
          compact
          title="Form. sin atribución"
          value={t.porOrigen ? formatNumber(t.porOrigen.porClase.sin_atribucion) : 'sin dato'}
          description={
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
            Reservas hechas en el periodo sin utm_source: {formatNumber(datos.agendas.sinUtm)} de{' '}
            {formatNumber(datos.agendas.total)}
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
