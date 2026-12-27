// Lectura de los recuentos de cada etapa desde las tablas reales.
//
// Principio que gobierna este archivo: **solo se calcula lo que se puede demostrar con el esquema
// que existe.** Donde no hay fuente conectada o falta un mapeo, se devuelve `no_configurada` con el
// motivo, no un 0 y tampoco un error rojo. Inventar un vocabulario de eventos o rellenar huecos con
// ceros es precisamente lo que haría que esta pantalla mintiera.
import { esOrigenAnuncio } from '@/lib/appointments/lead-origin'
import { conciliarVisitas, type Conciliacion } from '@/lib/tracking/conciliacion'
import { contarSesionesPixel } from '@/lib/tracking/sesiones'
import { cohorteDeLeads, type Cohorte } from '@/lib/funnels/cohorte'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { buildPeriodFunnel } from '@/lib/metrics/period-funnel'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { type FunnelFamily, type StageDef, stagesOf } from '@/lib/funnels/definitions'
import { type EventMap, namesFor } from '@/lib/funnels/event-map'
import {
  errorFuente,
  fromCount,
  isUsable,
  noConfigurada,
  type FunnelSource,
  type MetricValue,
} from '@/lib/funnels/types'

// Familia del motor → tipo de asignación manual (campaign_funnel_assignments.funnel_type).
// web_seo es orgánico/GA4: no filtra campañas de pago.
const FAMILIA_A_ASIGNACION: Partial<Record<FunnelFamily, 'dm' | 'vsl' | 'webinar'>> = {
  vsl: 'vsl',
  webinar: 'webinar',
  profile: 'dm',
}

export type DateRange = { from: string; to: string } // ISO, inclusivo por fecha

type CountResult = { rows: number | null; error?: string }

/**
 * Cuenta filas de una tabla en un rango, devolviendo `rows: null` si la lectura falla.
 * `head: true` + `count: 'exact'` no trae filas: solo el número, así que no choca con el límite de
 * filas de PostgREST (que ya causó un truncado silencioso en Finanzas).
 *
 * `filter` se aplica sobre la consulta ya construida, así el tipado del cliente se conserva y no
 * hace falta castear nada.
 */
async function countRows(
  sb: SupabaseClient,
  table: string,
  tenantId: string,
  dateColumn: string,
  range: DateRange,
  filter?: { column: string; eq?: string; in?: string[] }
): Promise<CountResult> {
  const base = sb
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .gte(dateColumn, range.from)
    .lte(dateColumn, range.to)
    // Sin esto, las filas con fecha nula quedarían fuera del rango sin que nadie lo sepa.
    .not(dateColumn, 'is', null)
  const q = filter?.eq ? base.eq(filter.column, filter.eq) : filter?.in ? base.in(filter.column, filter.in) : base
  const { count, error } = await q
  if (error) return { rows: null, error: error.message }
  return { rows: count ?? 0 }
}

// ── Etapas del CRM: son las únicas deterministas hoy ────────────────────────
// (contacts, appointments y sales existen, tienen tenant_id y fechas fiables)

async function crmStages(sb: SupabaseClient, tenantId: string, range: DateRange, campaignIds: string[] | null = null) {
  const [contacts, appointments, sales] = await Promise.all([
    fetchAllRows(() =>
      sb
        .from('contacts')
        .select('id,email,phone,created_at,first_seen_at,campaign_id')
        .eq('tenant_id', tenantId)
        .order('id')
    ),
    fetchAllRows(() =>
      sb
        .from('appointments')
        .select('id,contact_id,status,appointment_datetime,offered,result,utm_source,utm_medium')
        .eq('tenant_id', tenantId)
        .order('id')
    ),
    fetchAllRows(() =>
      sb
        .from('sales')
        .select(
          'id,contact_id,closer_id,appointment_id,status,sale_date,gross_amount,reservation_completed_at,payment_plans(method)'
        )
        .eq('tenant_id', tenantId)
        .order('id')
    ),
  ])
  if ([contacts, appointments, sales].some((r) => r.error || r.truncated)) {
    throw new Error('No se pudo leer la población completa del CRM')
  }
  // Campañas concretas elegidas en la configuración del funnel: acota la población del CRM a los
  // contactos de esas campañas (y sus citas y ventas). Sin selección, la población es toda.
  const contactos =
    campaignIds && campaignIds.length > 0
      ? contacts.rows.filter((c) => c.campaign_id !== null && campaignIds.includes(String(c.campaign_id)))
      : contacts.rows
  const idsContactos = new Set(contactos.map((c) => c.id))
  const citas =
    campaignIds && campaignIds.length > 0
      ? appointments.rows.filter((a) => a.contact_id !== null && idsContactos.has(String(a.contact_id)))
      : appointments.rows
  const ventas =
    campaignIds && campaignIds.length > 0
      ? sales.rows.filter((s) => s.contact_id !== null && idsContactos.has(String(s.contact_id)))
      : sales.rows
  const result = buildPeriodFunnel(
    contactos,
    citas,
    ventas.map((s) => ({ ...s, payment_plan_method: metodoDePlan(s) })),
    true,
    {
      from: new Date(range.from.length === 10 ? `${range.from}T00:00:00Z` : range.from),
      to: new Date(range.to.length === 10 ? `${range.to}T23:59:59.999Z` : range.to),
    }
  )
  // BASE DE COSTE SOLO-ADS. El coste por agenda/llamada/cierre dividía la inversión de Meta entre TODA la
  // actividad del CRM (orgánico, setters, colaboradores): salía por debajo del real. La población de
  // anuncios son los contactos con campaña atribuida o con alguna cita de origen anuncio (medio de pago,
  // id de anuncio en utm_source, red de Meta sin medio orgánico). Se recorre con EXACTAMENTE la misma
  // función del periodo, así que los denominadores tienen la misma semántica que las etapas.
  const idsAds = new Set<string>()
  for (const c of contacts.rows) if (c.campaign_id) idsAds.add(c.id)
  for (const a of appointments.rows) {
    if (a.contact_id && esOrigenAnuncio({ utmSource: a.utm_source, utmMedium: a.utm_medium })) idsAds.add(a.contact_id)
  }
  const deAds = buildPeriodFunnel(
    contactos.filter((c) => idsAds.has(c.id)),
    citas.filter((a) => a.contact_id && idsAds.has(a.contact_id)),
    ventas
      .filter((s) => s.contact_id && idsAds.has(s.contact_id))
      .map((s) => ({ ...s, payment_plan_method: metodoDePlan(s) })),
    true,
    {
      from: new Date(range.from.length === 10 ? `${range.from}T00:00:00Z` : range.from),
      to: new Date(range.to.length === 10 ? `${range.to}T23:59:59.999Z` : range.to),
    }
  )
  // `leads` queda fuera A PROPÓSITO: un opt-in solo se reconoce como de anuncio si llegó a agendar o trae
  // campaña, así que dividir entre esos dejaría el coste por opt-in muy por encima del real.
  const denominadoresCoste = {
    agendas: deAds.agendas,
    llamadas: deAds.asistencias,
    cierres: deAds.cierres,
  }
  const activity = (value: number): MetricValue => ({ ...fromCount(value, 'crm'), periodActivity: true })
  const cohorte = cohorteDeLeads(contactos, citas, ventas, {
    from: new Date(range.from.length === 10 ? `${range.from}T00:00:00Z` : range.from),
    to: new Date(range.to.length === 10 ? `${range.to}T23:59:59.999Z` : range.to),
  })
  return {
    denominadoresCoste,
    cohorte,
    leads: activity(result.leads),
    agendas: activity(result.agendas),
    llamadas: activity(result.asistencias),
    cierres: activity(result.cierres),
  }
}

// ── Etapas de Meta: campaign_daily es la fuente por día ya sincronizada ─────

// Ids de campaña asignados MANUALMENTE a la familia (campaign_funnel_assignments, la fuente de
// verdad que llena MetaFunnelAssigner). Sin asignaciones devolvemos null (no []) para que el
// llamador distinga "nadie ha asignado nada" de "asignaron 0 campañas": con la sugerencia por
// nombre sin guardar no se calcula nada — §2 dice que es solo sugerencia.
async function campanasAsignadas(sb: SupabaseClient, tenantId: string, family: FunnelFamily): Promise<string[] | null> {
  const tipo = FAMILIA_A_ASIGNACION[family]
  if (!tipo) return null
  try {
    const { data, error } = await sb
      .from('campaign_funnel_assignments')
      .select('campaign_id')
      .eq('tenant_id', tenantId)
      .eq('funnel_type', tipo)
    if (error) return null
    return (data ?? []).map((r: { campaign_id: string }) => r.campaign_id)
  } catch {
    return null
  }
}

async function metaStages(
  sb: SupabaseClient,
  tenantId: string,
  range: DateRange,
  campaignIds: string[] | null,
  // Cuentas de ads seleccionadas en Integraciones (vacío = todas). La tabla conserva históricos de
  // cuentas ya deseleccionadas: sin este filtro, su gasto inflaba la inversión del funnel.
  cuentasAds: string[] = []
) {
  // Paginado: `campaign_daily` tiene una fila por campaña y día, así que unos meses de histórico
  // pasan de las 1.000 filas que devuelve PostgREST como máximo. Sin paginar, el gasto y las
  // impresiones del embudo salían recortados sin ningún aviso — más bajos que los reales.
  const ids = campaignIds && campaignIds.length > 0 ? campaignIds : null
  const {
    rows: data,
    error,
    truncated,
  } = await fetchAllRows<{
    impressions: number | null
    link_clicks: number | null
    landing_views: number | null
    reach: number | null
    spend: number | null
  }>(() => {
    let q = sb
      .from('campaign_daily')
      .select('impressions,link_clicks,landing_views,reach,spend,date')
      .eq('tenant_id', tenantId)
      .gte('date', range.from)
      .lte('date', range.to)
      .not('date', 'is', null)
    // Con asignaciones manuales, las etapas Meta de la familia cuentan SOLO esas campañas.
    // Sin asignación (null) se mantiene el total del tenant: no convertir "sin clasificar" en 0.
    if (ids) q = q.in('campaign_id', ids)
    // Y SOLO campañas de las cuentas elegidas en Integraciones: el gasto de cuentas históricas
    // deseleccionadas no es del negocio que se está mirando.
    if (cuentasAds.length > 0) q = q.in('account_id', cuentasAds)
    return q
  })
  if (error || truncated) {
    const fail = { rows: null as number | null, error: error ?? 'Lectura incompleta de Meta' }
    return {
      impresiones: fromCount(fail.rows, 'meta', { error: fail.error }),
      clics: fromCount(fail.rows, 'meta', { error: fail.error }),
      alcance: fromCount(fail.rows, 'meta', { error: fail.error }),
      inversion: null as number | null,
      visitasLandingMeta: null as number | null,
    }
  }
  const rows = data
  const sum = (k: 'impressions' | 'link_clicks' | 'landing_views' | 'reach' | 'spend') =>
    rows.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  return {
    impresiones: fromCount(sum('impressions'), 'meta'),
    clics: fromCount(sum('link_clicks'), 'meta'),
    alcance:
      rows.length === 1
        ? fromCount(rows[0].reach, 'meta')
        : noConfigurada('meta', 'El alcance único del periodo no se obtiene sumando días o campañas.'),
    // La inversión se devuelve aparte: no es una etapa, es el denominador de los costes.
    inversion: rows.length > 0 ? sum('spend') : null,
    // Visitas a la landing según Meta (landing_page_view): la referencia con la que se concilia el pixel.
    visitasLandingMeta: rows.length > 0 ? sum('landing_views') : null,
  }
}

// ── Etapas de GA4: sesiones desde ga4_daily ─────────────────────────────────
// Se lee la tabla local, NO la API de Google: la pantalla de Funnels no debe depender de una
// llamada externa que puede tardar o fallar. El sync llena la tabla; aquí solo se suma.

async function ga4Stages(sb: SupabaseClient, tenantId: string, range: DateRange) {
  // ¿Hay conexión con propiedad elegida? Si no la hay, la etapa no está "vacía": está sin
  // configurar, y decir 0 sesiones sería afirmar que nadie visitó la web.
  const { data: conn, error: connError } = await sb
    .from('google_oauth_connections')
    .select('ga4_property_id,status,last_sync_at')
    .eq('tenant_id', tenantId)
    .eq('provider', 'ga4')
    .maybeSingle()
  if (connError) return { sesiones: fromCount(null, 'ga4', { error: connError.message }) }
  const c = conn as { ga4_property_id: string | null; status: string; last_sync_at: string | null } | null
  if (!c) {
    return { sesiones: noConfigurada('ga4', 'GA4 no está conectado en esta subcuenta.') }
  }
  if (!c.ga4_property_id) {
    return { sesiones: noConfigurada('ga4', 'GA4 está conectado pero no se ha elegido ninguna propiedad.') }
  }
  if (c.status === 'revocada') {
    return { sesiones: fromCount(null, 'ga4', { error: 'Google revocó el acceso: hay que volver a conectar.' }) }
  }
  if (!c.last_sync_at) {
    return { sesiones: noConfigurada('ga4', 'GA4 conectado, pero todavía no se ha sincronizado ningún dato.') }
  }

  // `date` es DATE, así que el rango se compara por día. El `to` del rango puede venir con hora
  // (para las tablas con timestamptz), de ahí el recorte a 10 caracteres.
  const { data, error } = await sb
    .from('ga4_daily')
    .select('sessions')
    .eq('tenant_id', tenantId)
    .gte('date', range.from.slice(0, 10))
    .lte('date', range.to.slice(0, 10))
  if (error) return { sesiones: fromCount(null, 'ga4', { error: error.message }) }
  const total = (data ?? []).reduce((a, r) => a + (Number((r as { sessions: number }).sessions) || 0), 0)
  return { sesiones: fromCount(total, 'ga4', { lastSync: c.last_sync_at }) }
}

// ── Etapas de tracking propio (landing/VSL): solo con el mapeo de la subcuenta ─
//
// `canonical_events.event_name` es texto libre. Sin un mapeo explícito de qué nombre de evento
// corresponde a cada etapa, esto NO cuenta nada: ni 0 ni una suposición. Con mapeo, cuenta las filas
// cuyo event_name está en la lista que eligió el usuario.
async function vslStage(
  sb: SupabaseClient,
  tenantId: string,
  range: DateRange,
  names: string[]
): Promise<{ metric: MetricValue; sesionesAds: number | null }> {
  // Se cuentan SESIONES distintas, no filas: una recarga no es otra visita (lib/tracking/sesiones.ts).
  const { rows, error, truncated } = await fetchAllRows(() =>
    sb
      .from('canonical_events')
      .select('session_id, url:properties->>url')
      .eq('tenant_id', tenantId)
      .in('event_name', names)
      .gte('occurred_at', range.from)
      .lte('occurred_at', range.to)
      .order('id')
  )
  // Un recuento truncado sería un número falso: se declara fallo, no se pinta a medias.
  if (error || truncated) {
    return {
      metric: fromCount(null, 'vsl', { error: error ?? 'Demasiadas filas para contar sesiones' }),
      sesionesAds: null,
    }
  }
  const { total, ads } = contarSesionesPixel(rows as { session_id: string | null; url: string | null }[])
  return { metric: fromCount(total, 'vsl'), sesionesAds: ads }
}

// ── Fuentes que todavía no pueden alimentar una etapa, y por qué ────────────
// Se nombran con precisión para que la UI diga qué hay que configurar. Un texto genérico obligaría
// al usuario a adivinar si es un fallo suyo, nuestro o de la integración.
const NOT_READY: Record<string, string> = {
  vsl: 'Los eventos de landing/VSL se guardan con nombre libre en canonical_events y esta subcuenta no tiene mapeado qué nombre corresponde a esta etapa.',
  clarity:
    'Clarity solo expone los últimos 1-3 días con 10 peticiones diarias, así que no puede alimentar una etapa del funnel.',
}

/**
 * Recuentos de todas las etapas de una familia. Las etapas cuya fuente no está lista salen como
 * `no_configurada`, nunca como 0.
 */
export async function loadFunnelCounts(
  sb: SupabaseClient,
  tenantId: string,
  family: FunnelFamily,
  range: DateRange,
  // Mapeo de etapa → nombres de evento de esta subcuenta. Vacío por defecto: sin mapeo, las etapas
  // de tracking siguen saliendo como 'no_configurada', que es la verdad.
  eventMap: EventMap = {},
  // Cuentas de ads seleccionadas en Integraciones (vacío = todas, el convenio de la app).
  cuentasAds: string[] = [],
  // Configuración del funnel de la subcuenta: pasos elegidos, campañas concretas y vídeo VSL.
  opts: { stages?: StageDef[]; campaignIds?: string[] | null; vslVideoId?: string | null } = {}
): Promise<{
  counts: Record<string, MetricValue>
  inversion: number | null
  cohorte: Cohorte | null
  conciliacionVisitas: Conciliacion | null
  /** Denominadores SOLO-ADS por etapa del CRM para el coste unitario (null = no calculable). */
  denominadoresCoste: Record<string, number | null>
}> {
  const stages = opts.stages && opts.stages.length > 0 ? opts.stages : stagesOf(family)
  const campanas = opts.campaignIds && opts.campaignIds.length > 0 ? opts.campaignIds : null
  const needsCrm = stages.some((s) => s.source === 'crm')
  const needsMeta = stages.some((s) => s.source === 'meta')
  const needsGa4 = stages.some((s) => s.source === 'ga4')
  const needsVslApp = stages.some((s) => s.source === 'vsl_app')

  // Cada fuente se envuelve individualmente: si Meta falla, CRM y GA4 siguen disponibles.
  // Antes, un throw en cualquiera de las tres causaba Promise.all rechazado → 500 en el endpoint
  // y el funnel entero desaparecía. Con esto, cada fuente devuelve null si falla y el loop de
  // abajo la marca 'error_fuente' en sus etapas.
  const crmSafe = async () => {
    if (!needsCrm) return null
    try {
      return await crmStages(sb, tenantId, range, campanas)
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Error al leer CRM' } as const
    }
  }
  const metaSafe = async () => {
    if (!needsMeta) return null
    try {
      // Campañas concretas elegidas en la configuración mandan sobre la asignación por familia.
      const ids = campanas ?? (await campanasAsignadas(sb, tenantId, family))
      return await metaStages(sb, tenantId, range, ids, cuentasAds)
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Error al leer Meta' } as const
    }
  }
  const ga4Safe = async () => {
    if (!needsGa4) return null
    try {
      return await ga4Stages(sb, tenantId, range)
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Error al leer GA4' } as const
    }
  }
  const vslAppSafe = async () => {
    if (!needsVslApp) return null
    try {
      const videoId = opts.vslVideoId ?? null
      const [plays, registros] = await Promise.all([
        countVslSessions(sb, tenantId, 'created_at', range, undefined, videoId, 'vsl_app'),
        countVslSessions(sb, tenantId, 'updated_at', range, { column: 'lead_email' }, videoId, 'vsl_app'),
      ])
      return { plays, registros }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Error al leer el VSL de la app' } as const
    }
  }
  const [crm, meta, ga4, vslApp] = await Promise.all([crmSafe(), metaSafe(), ga4Safe(), vslAppSafe()])

  // Helpers: los wrappers devuelven { error } cuando fallan. El loop necesita distinguir
  // entre "no se pidió" (null), "falló" ({ error }) y "funcionó" (objeto con leads/agendas/...).
  const isSourceError = (v: unknown): v is { error: string } =>
    v !== null && typeof v === 'object' && 'error' in v && typeof (v as { error: unknown }).error === 'string'

  type CrmStages = {
    denominadoresCoste: Record<string, number>
    cohorte: Cohorte
    leads: MetricValue
    agendas: MetricValue
    llamadas: MetricValue
    cierres: MetricValue
  }
  type Ga4Stages = { sesiones: MetricValue }
  type VslAppStages = { plays: MetricValue; registros: MetricValue }
  type MetaStages = {
    impresiones: MetricValue
    clics: MetricValue
    alcance: MetricValue
    inversion: number | null
    visitasLandingMeta: number | null
  }

  const counts: Record<string, MetricValue> = {}
  let pixelSesionesAds: number | null = null
  for (const stage of stages) {
    if (stage.source === 'crm') {
      if (isSourceError(crm)) {
        counts[stage.id] = errorFuente('crm', crm.error)
      } else if (crm) {
        const c = crm as unknown as CrmStages
        if (stage.id === 'leads') counts[stage.id] = c.leads
        else if (stage.id === 'agendas') counts[stage.id] = c.agendas
        else if (stage.id === 'llamadas') counts[stage.id] = c.llamadas
        else if (stage.id === 'cierres') counts[stage.id] = c.cierres
        else
          counts[stage.id] = noConfigurada(
            'crm',
            `La etapa "${stage.label}" necesita distinguir este subconjunto de contactos y todavía no hay ese criterio en base.`
          )
      } else {
        counts[stage.id] = noConfigurada('crm', 'CRM no solicitado para esta familia.')
      }
      continue
    }
    if (stage.source === 'ga4') {
      if (isSourceError(ga4)) {
        counts[stage.id] = errorFuente('ga4', ga4.error)
      } else if (ga4) {
        const g = ga4 as unknown as Ga4Stages
        counts[stage.id] =
          stage.id === 'sesiones' ? g.sesiones : noConfigurada('ga4', `GA4 no aporta "${stage.label}".`)
      } else {
        counts[stage.id] = noConfigurada('ga4', 'GA4 no solicitado para esta familia.')
      }
      continue
    }
    if (stage.source === 'meta') {
      if (isSourceError(meta)) {
        counts[stage.id] = errorFuente('meta', meta.error)
      } else if (meta) {
        const m = meta as unknown as MetaStages
        if (stage.id === 'impresiones') counts[stage.id] = m.impresiones
        else if (stage.id === 'clics') counts[stage.id] = m.clics
        else if (stage.id === 'alcance') counts[stage.id] = m.alcance
        else
          counts[stage.id] = noConfigurada(
            'meta',
            `Meta no expone "${stage.label}" en las columnas que se sincronizan hoy.`
          )
      } else {
        counts[stage.id] = noConfigurada('meta', 'Meta no solicitado para esta familia.')
      }
      continue
    }
    if (stage.source === 'vsl_app') {
      if (isSourceError(vslApp)) {
        counts[stage.id] = errorFuente('vsl_app', vslApp.error)
      } else if (vslApp) {
        const v = vslApp as unknown as VslAppStages
        if (stage.id === 'vsl_plays') counts[stage.id] = v.plays
        else if (stage.id === 'vsl_registros') counts[stage.id] = v.registros
        else counts[stage.id] = noConfigurada('vsl_app', `El VSL de la app no aporta "${stage.label}".`)
      } else {
        counts[stage.id] = noConfigurada('vsl_app', 'VSL de la app no solicitado para esta familia.')
      }
      continue
    }
    if (stage.source === 'vsl') {
      // Cada etapa VSL se envuelve en su propio try-catch: si una falla (vsl_sessions no
      // existe, service_role_key ausente), las demás etapas VSL se resuelven normalmente.
      try {
        const names = namesFor(eventMap, family, stage.id)
        if (names.length > 0) {
          const r = await vslStage(sb, tenantId, range, names)
          counts[stage.id] = r.metric
          if (stage.id === 'visitas') pixelSesionesAds = r.sesionesAds
          continue
        }
        const sesion = await vslSessionStage(sb, tenantId, range, stage.id)
        counts[stage.id] = sesion ?? noConfigurada('vsl', NOT_READY.vsl)
      } catch (e) {
        counts[stage.id] = errorFuente('vsl', e instanceof Error ? e.message : 'Error al leer VSL')
      }
      continue
    }
    counts[stage.id] = noConfigurada(stage.source, NOT_READY[stage.source] ?? 'Fuente sin configurar.')
  }

  // inversion solo se extrae si meta funcionó (no si devolvió { error }).
  const inversion = meta && !isSourceError(meta) ? (meta as unknown as MetaStages).inversion : null
  const cohorte = crm && !isSourceError(crm) ? (crm as unknown as CrmStages).cohorte : null
  // Conciliación de visitas: solo cuando la familia mide «visitas» con el pixel Y hay referencia de Meta.
  const visitas = counts['visitas']
  const metaOk = meta && !isSourceError(meta) ? (meta as unknown as MetaStages).visitasLandingMeta : null
  const conciliacionVisitas =
    visitas && visitas.source === 'vsl' && metaOk !== null
      ? conciliarVisitas({
          // Meta cuenta solo tráfico de anuncio: se compara con las sesiones del píxel que llegaron de
          // anuncio. Si no se pudo separar, se usa el total.
          pixel: pixelSesionesAds ?? (isUsable(visitas) ? (visitas.value as number | null) : null),
          meta: metaOk,
        })
      : null
  const denominadoresCoste: Record<string, number | null> =
    crm && !isSourceError(crm) ? { ...(crm as unknown as CrmStages).denominadoresCoste } : {}
  return { counts, inversion, cohorte, conciliacionVisitas, denominadoresCoste }
}

// ── Etapas de VSL desde vsl_sessions (tracking propio del player) ──────────
//
// Mapeo de etapas de las familias a columnas reales de vsl_sessions:
//   visitas   → sesiones creadas en el rango (una sesión = una carga del player)
//   registros → sesiones identificadas (lead_email) en el rango; para la familia webinar
//               es lo más cercano a "registro" sin inventar una tabla nueva
//
// vsl_sessions usa Postgres directo con tenant_id explícito (mismo aviso que lib/vsl/db):
// la consulta por rango usa created_at/updated_at con casting seguro. Devuelve null cuando
// la tabla no existe todavía en algún entorno (migración pendiente): la etapa queda
// 'no_configurada' con ese motivo, no un error rojo ni un 0.
async function vslSessionStage(
  sb: SupabaseClient,
  tenantId: string,
  range: DateRange,
  stageId: string
): Promise<MetricValue | null> {
  // Supabase JS no expone vsl_sessions con columnas seguras vía REST tipado si RLS lo bloquea;
  // el acceso real del módulo VSL es Postgres directo, y desde aquí lo canónico es la REST:
  // si el rol del endpoint (service role) no puede leerla, es que la tabla no está expuesta,
  // y eso se declara. countRows ya devuelve rows:null con el error — lo aprovechamos.
  if (stageId !== 'visitas' && stageId !== 'registros') return null
  const dateCol = stageId === 'visitas' ? 'created_at' : 'updated_at'
  // "Registro" = sesión que dejó correo. La condición es lead_email NOT NULL.
  const extra = stageId === 'registros' ? { column: 'lead_email' } : undefined
  const res = await countVslSessions(sb, tenantId, dateCol, range, extra)
  return res
}

async function countVslSessions(
  sb: SupabaseClient,
  tenantId: string,
  dateColumn: string,
  range: DateRange,
  extra?: { column: string },
  videoId?: string | null,
  source: FunnelSource = 'vsl'
): Promise<MetricValue> {
  try {
    // El builder de supabase-js con nombres de columna dinámicos satura la inferencia (TS2589).
    // Solo se necesita el COUNT exacto: se construye el querystring a mano contra la REST, que es
    // lo mismo que hace PostgREST por debajo, sin la magia de tipos. La validez de columnas la
    // da el servidor; los errores se traducen abajo.
    const restUrl = new URL(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/vsl_sessions`)
    restUrl.searchParams.set('select', 'id')
    restUrl.searchParams.set('tenant_id', `eq.${tenantId}`)
    restUrl.searchParams.set(dateColumn, `gte.${range.from}`)
    // Un solo gte no basta para acotar por ambos lados; PostgREST acepta dos filtros sobre la
    // misma columna ANDados si van como parámetros separados. El 'lte' añade el segundo.
    restUrl.searchParams.append(dateColumn, `lte.${range.to}`)
    // EL 400 QUE DEVOLVÍA ESTA CONSULTA (auditoría F25): el operador va en el VALOR del filtro, no
    // en el nombre de la columna. `not.lead_email=is.null` le pide a PostgREST una columna llamada
    // "not.lead_email", que no existe; la forma correcta es `lead_email=not.is.null`. La pantalla
    // enseñaba "HTTP 400" en la etapa de registros — correctamente distinto de cero, pero sin dato.
    //
    // El filtro de no-nulo sobre la columna de fecha se retira por redundante: una fila con fecha
    // nula no puede satisfacer el gte/lte de arriba.
    if (extra) restUrl.searchParams.append(extra.column, 'not.is.null')
    // Vídeo VSL concreto elegido en la configuración del funnel.
    if (videoId) restUrl.searchParams.set('video_id', `eq.${videoId}`)
    restUrl.searchParams.set('limit', '0')
    const res = await fetch(restUrl, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`,
        Prefer: 'count=exact',
        Range: '0-0',
      },
      cache: 'no-store',
      // Una lectura colgada dejaba el panel en "cargando" hasta el corte de la función; con deadline
      // el catch de abajo la declara como fuente ilegible (no como cero).
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      const body = await res.text()
      // 404/400 con "Could not find the table" → la tabla no está expuesta: no configurada.
      if (/Could not find|does not exist|relation .* does not exist/i.test(body)) {
        return noConfigurada(source, 'El tracking de sesiones VSL no está disponible en esta base todavía.')
      }
      return errorFuente(source, `vsl_sessions: HTTP ${res.status}`)
    }
    const cr = res.headers.get('content-range') // '*/N' con limit 0
    const total = cr ? Number(cr.split('/')[1]) : null
    return fromCount(Number.isFinite(total as number) ? (total as number) : null, source)
  } catch (err) {
    return errorFuente(source, err instanceof Error ? err.message : 'No se pudo leer vsl_sessions')
  }
}
