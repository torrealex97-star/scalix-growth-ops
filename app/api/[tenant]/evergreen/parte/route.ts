import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { fetchAllRows, leerTodas } from '@/lib/supabase/paginate'
import { getTenantConfigWithFallback } from '@/lib/config'
import { parseAccountIds } from '@/lib/meta/accounts'
import { consultarMetricas } from '@/lib/metrics/consulta'
import { clasificarCobrosPorMes } from '@/lib/finance/nuevo-vs-recurrente'
import { embudoPagado, leadsCrmPorOrigen, origenPorUtm, visitasPorPagina } from '@/lib/parte/embudo-web'
import { leadDate } from '@/lib/analytics'
import { contarSesionesPixel } from '@/lib/tracking/sesiones'
import { costesConsciencia, separarPorClase } from '@/lib/parte/consciencia'
import { formulariosPorOrigen, type AtribucionContacto } from '@/lib/parte/typeform-origen'
import type { ClaseCampana } from '@/lib/meta/diccionario'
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
const LOTE_CONTACTOS = 150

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
  // Inicio exclusivo del día siguiente: `hastaT23:59:59Z` perdía los últimos 999 ms del día.
  const finExclusivo = `${addDaysYmd(hasta, 1)}T00:00:00Z`
  const huecos: { fuente: string; motivo: string }[] = []
  // Un error de lectura es un hueco declarado, nunca un cero; una lectura recortada se avisa igual.
  const leer = <T>(r: { rows: T[]; error: string | null; truncated: boolean }, fuente: string): T[] | null => {
    if (r.error) {
      huecos.push({ fuente, motivo: 'No se pudo leer el dato; puede faltar información.' })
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
  for (const f of consulta.fuentesConError)
    huecos.push({ fuente: f.fuente, motivo: 'No se pudo leer el dato; puede faltar información.' })
  for (const f of consulta.fuentesRecortadas)
    huecos.push({ fuente: f, motivo: 'Leída recortada por el tope de páginas.' })

  const [pvR, sesionesR, formsR, campR, cobrosR, citasR, contactosR] = await Promise.all([
    fetchAllRows<{ session_id: string | null; url: string | null; bot: string | null }>(
      () =>
        sb
          .from('canonical_events')
          .select('session_id, url:properties->>url, bot:properties->>bot')
          .eq('tenant_id', tenantId)
          .in('event_name', ['page_view', 'landing_view'])
          .gte('occurred_at', ini)
          .lt('occurred_at', finExclusivo)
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
          .lt('started_at', finExclusivo)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{ id: string; contact_id: string | null; occurred_at: string }>(
      () =>
        sb
          .from('canonical_events')
          .select('id, contact_id, occurred_at')
          .eq('tenant_id', tenantId)
          .eq('event_name', 'typeform.formulario.enviado')
          .gte('occurred_at', ini)
          .lt('occurred_at', finExclusivo)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{
      campaign_id: string
      spend: number | string | null
      reach: number | string | null
      impressions: number | string | null
      clicks: number | string | null
      leads: number | string | null
      link_clicks: number | string | null
      landing_views: number | string | null
    }>(
      () => {
        let q = sb
          .from('campaign_daily')
          .select('campaign_id, spend, reach, impressions, clicks, leads, link_clicks, landing_views')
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
          .lt('collected_at', finExclusivo)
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
          .lt('created_at', finExclusivo)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    // Leads del CRM de todos los orígenes (Typeform, GHL, Calendly, alta manual): fuente de verdad.
    fetchAllRows<{
      id: string
      created_at: string | null
      first_seen_at: string | null
      first_contact_at: string | null
      campaign_id: string | null
    }>(
      () =>
        sb
          .from('contacts')
          .select('id, created_at, first_seen_at, first_contact_at, campaign_id')
          .eq('tenant_id', tenantId)
          .or(`created_at.gte.${ini},first_seen_at.gte.${ini},first_contact_at.gte.${ini}`)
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
  const contactos = leer(contactosR, 'leads del CRM')

  // Dominios de los sitios de tracking configurados: las páginas internas de la app u otros
  // dominios no son páginas del sitio y no se mezclan con las visitas.
  let origenesSitio: string[] = []
  const sitiosR = await leerTodas(() =>
    sb.from('tracking_sites').select('allowed_origins').eq('tenant_id', tenantId).order('id')
  )
  if (sitiosR.error) {
    huecos.push({
      fuente: 'dominios del píxel',
      motivo: 'No se pudieron leer los sitios de tracking: las páginas no se filtran por dominio.',
    })
  } else {
    origenesSitio = (sitiosR.data ?? []).flatMap((s) => {
      const raw = (s as { allowed_origins?: unknown }).allowed_origins
      return Array.isArray(raw) ? raw.map(String) : []
    })
  }

  // Leads del CRM del periodo: todos los contactos, clasificados por atribución. Meta declara sus
  // propios leads aparte; la etapa principal usa estos porque son los que de verdad existen en la app.
  let leadsCrm: { total: number; pago: number } | null = null
  if (contactos) {
    const tIni = Date.parse(ini)
    const tFin = Date.parse(finExclusivo)
    const enPeriodo = contactos.filter((c) => {
      const t = Date.parse(leadDate(c))
      return Number.isFinite(t) && t >= tIni && t < tFin
    })
    const atribuciones: AtribucionContacto[] = []
    let atribOk = true
    const ids = enPeriodo.map((c) => c.id)
    for (let i = 0; i < ids.length && atribOk; i += LOTE_CONTACTOS) {
      const { data, error } = await leerTodas(() =>
        sb
          .from('contact_attributions')
          .select('contact_id, utm_source, utm_medium, first_utm_source, last_utm_source, is_primary, updated_at')
          .eq('tenant_id', tenantId)
          .in('contact_id', ids.slice(i, i + LOTE_CONTACTOS))
          .order('id')
      )
      if (error) {
        atribOk = false
        huecos.push({
          fuente: 'atribución de los leads del CRM',
          motivo: 'No se pudo leer el dato; los leads de pago pueden salir incompletos.',
        })
      } else {
        for (const r of data ?? []) {
          atribuciones.push({
            contactId: String(r.contact_id),
            utmSource: r.utm_source,
            utmMedium: r.utm_medium,
            firstUtmSource: r.first_utm_source,
            lastUtmSource: r.last_utm_source,
            isPrimary: !!r.is_primary,
            updatedAt: r.updated_at,
          })
        }
      }
    }
    if (atribOk) {
      leadsCrm = leadsCrmPorOrigen(
        enPeriodo.map((c) => ({ id: c.id, campaignId: c.campaign_id, leadDate: leadDate(c) })),
        atribuciones
      )
    }
  }

  // ── Formularios de cualificación por origen ──
  // El evento de Typeform trae el contacto pero no la sesión ni los UTM: el origen sale de la atribución del
  // contacto. Si no se puede leer, el desglose queda en null (hueco declarado) y el total de envíos sigue.
  let formsOrigen: ReturnType<typeof formulariosPorOrigen> | null = null
  if (forms) {
    const envios = forms
      .filter((f) => f.contact_id)
      .map((f) => ({ contactId: String(f.contact_id), occurredAt: f.occurred_at }))
    const sinContacto = forms.length - envios.length
    const ids = [...new Set(envios.map((e) => e.contactId))]
    const atribuciones: AtribucionContacto[] = []
    let atribOk = true
    for (let i = 0; i < ids.length && atribOk; i += LOTE_CONTACTOS) {
      const { data, error } = await leerTodas(() =>
        sb
          .from('contact_attributions')
          .select('contact_id, utm_source, utm_medium, first_utm_source, last_utm_source, is_primary, updated_at')
          .eq('tenant_id', tenantId)
          .in('contact_id', ids.slice(i, i + LOTE_CONTACTOS))
          .order('id')
      )
      if (error) {
        atribOk = false
        huecos.push({
          fuente: 'atribución de los formularios',
          motivo: 'No se pudo leer el dato; el desglose por origen puede faltar.',
        })
      } else {
        for (const r of data ?? []) {
          atribuciones.push({
            contactId: String(r.contact_id),
            utmSource: r.utm_source,
            utmMedium: r.utm_medium,
            firstUtmSource: r.first_utm_source,
            lastUtmSource: r.last_utm_source,
            isPrimary: !!r.is_primary,
            updatedAt: r.updated_at,
          })
        }
      }
    }
    if (atribOk) formsOrigen = formulariosPorOrigen(envios, atribuciones)
    if (sinContacto > 0) {
      huecos.push({
        fuente: 'formularios por origen',
        motivo: `${sinContacto} envío(s) de Typeform sin contacto enlazado: no se pueden atribuir.`,
      })
    }
  }

  // ── Visitas por página exacta ──
  const pvSinBots = pv ? pv.filter((r) => r.bot !== 'true') : null
  const visitas = pvSinBots
    ? visitasPorPagina(
        pvSinBots.map((r) => ({ url: r.url, sessionId: r.session_id, bot: false })),
        12,
        {
          origenes: origenesSitio,
        }
      )
    : null
  // Para el embudo pagado se cuentan SESIONES de pago del píxel propio (fbclid o utm de pago), no
  // todas las páginas vistas del sitio: orgánico, directo, bio y páginas internas no son clics de Meta.
  const sesionesPixel = pvSinBots
    ? contarSesionesPixel(pvSinBots.map((r) => ({ session_id: r.session_id, url: r.url })))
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

  // ── Consciencia vs conversión (diccionario de entidades) ──
  // Los anuncios de visualización no llevan tráfico a la VSL: su gasto sale del CPL/coste por agenda/CAC y se
  // muestra aparte. Si la clasificación no se puede leer, todo cuenta como conversión y se declara el hueco.
  const claseDe = new Map<string, ClaseCampana>()
  let clasificacionLeida = false
  if (camp) {
    const [internasR, clasesR] = await Promise.all([
      leerTodas(() =>
        sb.from('campaigns').select('id, external_id').eq('tenant_id', tenantId).eq('provider', 'meta').order('id')
      ),
      leerTodas(() =>
        sb
          .from('meta_entidades')
          .select('external_id, clase')
          .eq('tenant_id', tenantId)
          .eq('nivel', 'campana')
          .order('id')
      ),
    ])
    if (internasR.error || clasesR.error) {
      huecos.push({
        fuente: 'clasificación consciencia/conversión',
        motivo: `No se pudo leer (${internasR.error?.message ?? clasesR.error?.message}): todo el gasto cuenta como conversión.`,
      })
    } else {
      clasificacionLeida = true
      const clasePorExterno = new Map<string, ClaseCampana>()
      for (const c of clasesR.data ?? []) {
        if (c.clase === 'consciencia' || c.clase === 'conversion') clasePorExterno.set(String(c.external_id), c.clase)
      }
      for (const c of internasR.data ?? []) {
        const clase = c.external_id ? clasePorExterno.get(String(c.external_id)) : undefined
        if (clase) claseDe.set(String(c.id), clase)
      }
    }
  }
  const separacion = camp
    ? separarPorClase(
        camp.map((r) => ({
          campaignId: String(r.campaign_id),
          spend: num(r.spend),
          impressions: num(r.impressions),
          reach: num(r.reach),
          clicks: num(r.clicks),
          linkClicks: num(r.link_clicks),
          leads: num(r.leads),
          landingViews: num(r.landing_views),
        })),
        claseDe
      )
    : null
  if (separacion && clasificacionLeida && separacion.sinClasificar.length > 0) {
    huecos.push({
      fuente: 'clasificación consciencia/conversión',
      motivo: `${separacion.sinClasificar.length} campaña(s) con gasto sin clase en el diccionario: se cuentan como conversión hasta que se clasifiquen.`,
    })
  }

  // ── Embudo de pago (Meta), solo conversión ──
  const a = consulta.agregados
  const gastoCanonico = a.ad_spend?.valor ?? null
  if (gastoCanonico === null) {
    huecos.push({
      fuente: 'gasto de anuncios',
      motivo:
        'Sin gasto canónico en el periodo: CPM, CPC y CPL no son fiables y no se reparte entre consciencia y conversión.',
    })
  }
  const gastoTotal = gastoCanonico ?? 0
  const gastoConsciencia = separacion?.consciencia.gasto ?? 0
  if (gastoConsciencia > gastoTotal + 0.01) {
    huecos.push({
      fuente: 'gasto de consciencia',
      motivo:
        'El gasto de consciencia leído por día supera el gasto canónico del periodo: no se resta, revisa la sincronización.',
    })
  }
  // El gasto de conversión es el canónico menos el de consciencia (nunca negativo ni por encima del canónico).
  const gastoConversion = gastoConsciencia > gastoTotal + 0.01 ? gastoTotal : Math.max(gastoTotal - gastoConsciencia, 0)
  const embudo = separacion
    ? embudoPagado({
        gasto: gastoConversion,
        impresiones: separacion.conversion.impresiones,
        clics: separacion.conversion.clicsEnlace,
        leads: leadsCrm ? leadsCrm.pago : null,
        leadsMeta: separacion.conversion.leads,
        visitasPagina: sesionesPixel ? sesionesPixel.ads : null,
        visitasMeta: separacion.conversion.vistasLanding,
      })
    : null
  const consciencia =
    separacion && separacion.campanasConsciencia > 0
      ? {
          campanas: separacion.campanasConsciencia,
          gasto: Math.round(gastoConsciencia * 100) / 100,
          impresiones: separacion.consciencia.impresiones,
          alcance: separacion.consciencia.alcance,
          ...costesConsciencia(separacion.consciencia),
        }
      : null

  // ── Cash nuevo vs recurrente (cobros registrados; el total canónico va aparte, sin cuadrarlo a la fuerza) ──
  let cash: { nuevo: number; recurrente: number; cobros: number } | null = null
  if (cobros) {
    const filas = cobros.filter((c) => c.sale_id && c.collected_at && (!c.status || c.status === 'collected'))
    const ventaIds = [...new Set(filas.map((c) => c.sale_id as string))]
    const previos: { sale_id: string; collected_at: string }[] = []
    let ok = true
    for (let i = 0; i < ventaIds.length && ok; i += LOTE_VENTAS) {
      const { data, error } = await leerTodas(() =>
        sb
          .from('collections')
          .select('sale_id, collected_at')
          .eq('tenant_id', tenantId)
          .eq('is_confirmed', true)
          .in('sale_id', ventaIds.slice(i, i + LOTE_VENTAS))
          .lt('collected_at', ini)
          .order('id')
      )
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
      embudoPagado:
        'CPM, CTR, CPC y CPL del embudo de pago se calculan SOLO con campañas de conversión: el gasto de visualización (consciencia) se resta del gasto canónico y se muestra aparte. Campañas sin clase cuentan como conversión.',
      consciencia:
        'Anuncios de visualización o alcance que elevan el nivel de conciencia y no llevan tráfico a la página: coste por mil impresiones y por mil personas alcanzadas, fuera de CPL, coste por agenda y CAC.',
      cashNuevoRecurrente:
        'Primer cobro de cada venta = nuevo; cuotas posteriores = recurrente. Sobre cobros registrados; puede diferir del cash canónico.',
    },
    agregados: a,
    cash,
    embudoPagado: embudo,
    gastoPorClase:
      separacion && gastoCanonico !== null
        ? { total: gastoTotal, conversion: gastoConversion, consciencia: gastoConsciencia }
        : null,
    consciencia,
    vistasLandingMeta: separacion ? separacion.conversion.vistasLanding : null,
    leadsCrm,
    visitas,
    origen,
    typeform: { envios: forms ? forms.length : null, porOrigen: formsOrigen },
    agendas: { sinUtm: agendasSinUtm, total: citasUtm ? citasUtm.length : null },
    huecos,
    cashNoConvertido: consulta.cashNoConvertido,
  })
}
