import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { getTenantConfigWithFallback } from '@/lib/config'
import { parseAccountIds } from '@/lib/meta/accounts'
import { consultarMetricas } from '@/lib/metrics/consulta'
import { clasificarCobrosPorMes } from '@/lib/finance/nuevo-vs-recurrente'
import { embudoPagado, origenPorUtm, visitasPorPagina } from '@/lib/parte/embudo-web'
import { addDaysYmd, businessToday } from '@/lib/dates/business'

export const runtime = 'nodejs'
export const maxDuration = 30

// EL PARTE, servido: una sola respuesta con el bloque superior, el embudo de pago, el origen del tráfico y los
// huecos de medición del periodo. Los números de dinero salen de `consultarMetricas` (las mismas definiciones que
// el brief: MONEY.md) y se etiquetan con su definición; aquí solo se LEE y se reparte, no se recalcula dinero.
// Acotado por el plan gratuito: todo filtra por tenant, con proyección explícita, orden y paginación con tope.

const FECHA = /^\d{4}-\d{2}-\d{2}$/
const MAX_PAGINAS = 20
const LOTE_VENTAS = 150

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

type FilaCobro = {
  sale_id: string | null
  collected_at: string | null
  gross_amount: number | string | null
  status: string | null
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error

  const qs = req.nextUrl.searchParams
  const hoy = businessToday()
  const hasta = qs.get('hasta') || hoy
  const desde = qs.get('desde') || hoy
  if (!FECHA.test(desde) || !FECHA.test(hasta)) {
    return NextResponse.json({ error: 'Las fechas tienen que ir en formato YYYY-MM-DD' }, { status: 400 })
  }
  if (desde > hasta) return NextResponse.json({ error: 'El inicio del periodo es posterior al final' }, { status: 400 })
  // Tope de 92 días: un parte es diario, semanal o mensual; más sería un volcado.
  if (addDaysYmd(desde, 92) < hasta)
    return NextResponse.json({ error: 'El periodo máximo es de 92 días' }, { status: 400 })

  const periodo = { desde, hasta }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const tenantId = auth.tenantId
  const ini = `${desde}T00:00:00Z`
  const fin = `${hasta}T23:59:59Z`
  const huecos: { fuente: string; motivo: string }[] = []
  // Un error de lectura es un hueco declarado, nunca un cero; una lectura recortada se avisa igual.
  const leer = <T>(r: { rows: T[]; error: string | null; truncated: boolean }, fuente: string): T[] | null => {
    if (r.error) {
      huecos.push({ fuente, motivo: r.error })
      return null
    }
    if (r.truncated)
      huecos.push({ fuente, motivo: 'Leída recortada por el tope de páginas: puede faltar información.' })
    return r.rows
  }

  let consulta
  let cuentasAds: string[] = []
  try {
    const cfg = await getTenantConfigWithFallback(tenantId)
    cuentasAds = parseAccountIds(cfg.META_AD_ACCOUNT_ID)
    consulta = await consultarMetricas(sb, tenantId, periodo, cuentasAds)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudieron leer las métricas', requestId: auth.requestId },
      { status: 500 }
    )
  }
  for (const f of consulta.fuentesConError) huecos.push({ fuente: f.fuente, motivo: f.error })
  for (const f of consulta.fuentesRecortadas)
    huecos.push({ fuente: f, motivo: 'Leída recortada por el tope de páginas.' })

  const [pvR, sesionesR, formsR, campR, cobrosR, citasR] = await Promise.all([
    fetchAllRows<{ session_id: string | null; url: string | null; bot: string | null }>(
      () =>
        sb
          .from('canonical_events')
          .select('session_id, url:properties->>url, bot:properties->>bot')
          .eq('tenant_id', tenantId)
          .in('event_name', ['page_view', 'landing_view'])
          .gte('occurred_at', ini)
          .lte('occurred_at', fin)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{
      utm_source: string | null
      utm_medium: string | null
      fbclid: string | null
      ttclid: string | null
      gclid: string | null
    }>(
      () =>
        sb
          .from('analytics_sessions')
          .select('utm_source, utm_medium, fbclid, ttclid, gclid')
          .eq('tenant_id', tenantId)
          .gte('started_at', ini)
          .lte('started_at', fin)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{ id: string }>(
      () =>
        sb
          .from('canonical_events')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('event_name', 'typeform.formulario.enviado')
          .gte('occurred_at', ini)
          .lte('occurred_at', fin)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{
      impressions: number | string | null
      clicks: number | string | null
      leads: number | string | null
      link_clicks: number | string | null
      landing_views: number | string | null
    }>(
      () => {
        let q = sb
          .from('campaign_daily')
          .select('impressions, clicks, leads, link_clicks, landing_views')
          .eq('tenant_id', tenantId)
          .gte('date', desde)
          .lte('date', hasta)
        // Token compartido: sin selección explícita de cuentas no se asume «todas» (MONEY D10); consultarMetricas
        // aplica el mismo criterio, y aquí se filtra igual para que ambas cifras cuadren.
        if (cuentasAds.length > 0) q = q.in('account_id', cuentasAds)
        return q.order('id')
      },
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<FilaCobro>(
      () =>
        sb
          .from('collections')
          .select('id, sale_id, collected_at, gross_amount, status')
          .eq('tenant_id', tenantId)
          .eq('is_confirmed', true)
          .gte('collected_at', ini)
          .lte('collected_at', fin)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{ utm_source: string | null }>(
      () =>
        sb
          .from('appointments')
          .select('utm_source')
          .eq('tenant_id', tenantId)
          .gte('created_at', ini)
          .lte('created_at', fin)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
  ])

  const pv = leer(pvR, 'visitas por página')
  const sesiones = leer(sesionesR, 'origen por UTM')
  const forms = leer(formsR, 'Typeform')
  const camp = leer(campR, 'campañas (embudo de pago)')
  const cobros = leer(cobrosR, 'cobros del periodo')
  const citasUtm = leer(citasR, 'agendas por UTM')

  // ── Visitas por página exacta ──
  const visitas = pv
    ? visitasPorPagina(pv.map((r) => ({ url: r.url, sessionId: r.session_id, bot: r.bot === 'true' })))
    : null

  // ── Origen por UTM ──
  const origen = sesiones
    ? origenPorUtm(
        sesiones.map((x) => ({
          utmSource: x.utm_source,
          utmMedium: x.utm_medium,
          fbclid: x.fbclid,
          ttclid: x.ttclid,
          gclid: x.gclid,
        }))
      )
    : null

  // ── Embudo de pago (Meta) ──
  const a = consulta.agregados
  const sumaCamp = (k: 'impressions' | 'clicks' | 'leads' | 'link_clicks' | 'landing_views') =>
    camp ? camp.reduce((acc, r) => acc + num(r[k]), 0) : null
  const embudo = camp
    ? embudoPagado({
        gasto: a.ad_spend?.valor ?? 0,
        impresiones: sumaCamp('impressions') ?? 0,
        clics: sumaCamp('link_clicks') ?? 0,
        leads: sumaCamp('leads') ?? 0,
        visitasPagina: visitas?.total ?? 0,
      })
    : null

  // ── Cash nuevo vs recurrente (cobros registrados; el total canónico va aparte, sin cuadrarlo a la fuerza) ──
  let cash: { nuevo: number; recurrente: number; cobros: number } | null = null
  if (cobros) {
    const filas = cobros.filter((c) => c.sale_id && c.collected_at && (!c.status || c.status === 'collected'))
    const ventaIds = [...new Set(filas.map((c) => c.sale_id as string))]
    const previos: { sale_id: string; collected_at: string }[] = []
    let ok = true
    for (let i = 0; i < ventaIds.length && ok; i += LOTE_VENTAS) {
      const { data, error } = await sb
        .from('collections')
        .select('sale_id, collected_at')
        .eq('tenant_id', tenantId)
        .eq('is_confirmed', true)
        .in('sale_id', ventaIds.slice(i, i + LOTE_VENTAS))
        .lt('collected_at', ini)
        .limit(5000)
      if (error) ok = false
      else previos.push(...((data ?? []) as { sale_id: string; collected_at: string }[]))
    }
    if (ok) {
      const todos = [
        ...previos.map((p) => ({
          sale_id: p.sale_id,
          collected_at: p.collected_at,
          gross_amount: 0,
          status: 'collected',
        })),
        ...filas.map((c) => ({
          sale_id: c.sale_id as string,
          collected_at: c.collected_at,
          gross_amount: num(c.gross_amount),
          status: 'collected',
        })),
      ]
      // Se clasifica por mes de cada cobro del periodo: se suma mes a mes si el periodo cruza meses.
      const meses = [...new Set(filas.map((c) => (c.collected_at as string).slice(0, 7)))]
      let nuevo = 0
      let recurrente = 0
      for (const ym of meses) {
        const r = clasificarCobrosPorMes(todos, ym)
        nuevo += r.nuevo.importe
        recurrente += r.recurrente.importe
      }
      cash = {
        nuevo: Math.round(nuevo * 100) / 100,
        recurrente: Math.round(recurrente * 100) / 100,
        cobros: filas.length,
      }
    } else {
      huecos.push({
        fuente: 'cash nuevo vs recurrente',
        motivo: 'No se pudieron leer los cobros anteriores de las ventas.',
      })
    }
  }

  const agendasSinUtm = citasUtm ? citasUtm.filter((c) => !(c.utm_source ?? '').trim()).length : null

  return NextResponse.json({
    periodo,
    definiciones: {
      facturacion: 'Facturación contratada (booked) por fecha de venta, ventas que cuentan, sin reservas abiertas.',
      cash: 'Cash collected por fecha de cobro, deduplicado por referencia de pago, devoluciones restadas en su periodo (bruto).',
      cashNuevoRecurrente:
        'Primer cobro de cada venta = nuevo; cuotas posteriores = recurrente. Sobre cobros registrados; puede diferir del cash canónico.',
    },
    agregados: a,
    cash,
    embudoPagado: embudo,
    vistasLandingMeta: sumaCamp('landing_views'),
    visitas,
    origen,
    typeform: { envios: forms ? forms.length : null },
    agendas: { sinUtm: agendasSinUtm, total: citasUtm ? citasUtm.length : null },
    huecos,
    cashNoConvertido: consulta.cashNoConvertido,
  })
}
