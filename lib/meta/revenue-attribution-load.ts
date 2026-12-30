import type { SupabaseClient } from '@supabase/supabase-js'
import { metodoDePlan } from '@/lib/metrics/agregados'
import {
  buildRevenueAttribution,
  type RevenueAppointment,
  type RevenueAttributionResult,
  type RevenueCollection,
  type RevenueRefund,
  type RevenueSale,
} from '@/lib/meta/revenue-attribution'
import { resolveMetaAttribution } from '@/lib/meta/ad-attribution'
import type { StripePaymentRow } from '@/lib/canonical/cash'
import { fetchAllRows, type RangeQuery } from '@/lib/supabase/paginate'

// LECTURA ÚNICA de la atribución de ingresos. La usan la ruta de las pantallas y el asistente: si cada uno
// leyera por su cuenta, el ROAS volvería a tener dos valores (ficha M-05).

const BATCH = 200

type AnyRow = Record<string, unknown>

const chunks = <T>(values: T[]) => {
  const out: T[][] = []
  for (let index = 0; index < values.length; index += BATCH) out.push(values.slice(index, index + BATCH))
  return out
}

async function rowsByIds(
  sb: SupabaseClient,
  table: 'sales' | 'collections' | 'refunds' | 'stripe_payments' | 'contact_attributions' | 'contacts',
  select: string,
  tenantId: string,
  column: string,
  values: string[]
) {
  const unique = [...new Set(values.filter(Boolean))]
  if (unique.length === 0) return []
  const pages = await Promise.all(
    chunks(unique).map((batch) =>
      fetchAllRows<AnyRow>(
        () =>
          sb
            .from(table)
            .select(select)
            .eq('tenant_id', tenantId)
            .in(column, batch)
            .order(column) as unknown as RangeQuery<AnyRow>
      )
    )
  )
  const failed = pages.find((page) => page.error || page.truncated)
  if (failed) throw new Error(failed.error ?? `Lectura incompleta de ${table}`)
  return pages.flatMap((page) => page.rows)
}

/** Una fuente no se pudo leer entera: no se devuelven totales parciales. */
export class LecturaIncompleta extends Error {}

export async function cargarAtribucion(
  sb: SupabaseClient,
  tenantId: string,
  {
    from,
    to,
    campanas,
    includeCash = true,
    puedeVerColaboradoras = false,
  }: {
    from: string | null
    to: string | null
    /** Campañas a las que se acota; `null` = todas las de la subcuenta. */
    campanas: string[] | null
    includeCash?: boolean
    /** Datos de personas: quien llama decide según el rol. */
    puedeVerColaboradoras?: boolean
  }
): Promise<RevenueAttributionResult> {
  const hasCampaignScope = campanas !== null
  const selectedCampaignIds = new Set(campanas ?? [])

  const [appointmentsResult, campaignsResult, adsResult, dailyResult, colabProfilesResult] = await Promise.all([
    fetchAllRows<AnyRow>(() => {
      let query = sb
        .from('appointments')
        .select(
          'id,contact_id,appointment_datetime,status,utm_source,utm_campaign,raw_payload,attribution_first,attribution_second,attribution_last,attribution_booking,contacts(campaign_id)'
        )
        .eq('tenant_id', tenantId)
      if (from) query = query.gte('appointment_datetime', `${from}T00:00:00Z`)
      if (to) query = query.lte('appointment_datetime', `${to}T23:59:59Z`)
      return query.order('id')
    }),
    fetchAllRows<AnyRow>(() =>
      sb.from('campaigns').select('id,external_id,name').eq('tenant_id', tenantId).eq('provider', 'meta').order('id')
    ),
    fetchAllRows<AnyRow>(() =>
      sb
        .from('campaign_ads')
        .select('external_id,campaign_external_id,name,adset_name')
        .eq('tenant_id', tenantId)
        .order('id')
    ),
    from && to
      ? fetchAllRows<AnyRow>(() =>
          sb
            .from('campaign_daily')
            .select('campaign_id,spend')
            .eq('tenant_id', tenantId)
            .gte('date', from)
            .lte('date', to)
            .order('id')
        )
      : Promise.resolve({ rows: [], error: null, truncated: false }),
    // Nombres legibles de las colaboradoras activas de la subcuenta (tab Colaboradoras del
    // Análisis Meta): la relación estructurada vive en contact_attributions.collaborator_id.
    // La lectura queda condicionada al permiso: roles menores no pagan ni generan la query.
    puedeVerColaboradoras
      ? fetchAllRows<AnyRow>(() =>
          sb
            .from('collaborator_profiles')
            .select('id, name')
            .eq('tenant_id', tenantId)
            .eq('status', 'active')
            .order('id')
        )
      : Promise.resolve({ rows: [], error: null, truncated: false }),
  ])

  const sourceResults = [appointmentsResult, campaignsResult, adsResult, dailyResult, colabProfilesResult]
  const failed = sourceResults.find((result) => result.error || result.truncated)
  if (failed) {
    throw new LecturaIncompleta(failed.error ?? 'La lectura quedó incompleta; no se muestran totales parciales.')
  }

  const catalog = {
    campaigns: campaignsResult.rows.map((row) => ({
      id: String(row.id),
      external_id: row.external_id ? String(row.external_id) : null,
      name: String(row.name),
    })),
    ads: adsResult.rows.map((row) => ({
      external_id: String(row.external_id),
      campaign_external_id: row.campaign_external_id ? String(row.campaign_external_id) : null,
      name: String(row.name),
      adset_name: row.adset_name ? String(row.adset_name) : null,
    })),
  }
  // Atribución del CONTACTO (contact_attributions, toque vigente): la mayoría de citas llega
  // sin UTMs propios y la única evidencia de su origen está en el contacto. Se lee por lote
  // para no superar el límite del catálogo y se adjunta como último recurso del resolver.
  const allContactIds = [
    ...new Set(
      appointmentsResult.rows
        .map((row) => row.contact_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    ),
  ]
  const contactAttrs = await rowsByIds(
    sb,
    'contact_attributions',
    // id e is_primary: los valores para decidir qué fila es el toque vigente (ver abajo).
    'id,contact_id,utm_source,utm_campaign,utm_content,is_primary,collaborator_id',
    tenantId,
    'contact_id',
    allContactIds
  )
  // TOQUE VIGENTE = la fila is_primary del contacto, la misma que escribe y lee registrarToque
  // (lib/contacts/atribucion.ts). Un contacto puede tener filas históricas: sin esta preferencia
  // el Map se queda con la última en orden arbitrario de PostgREST — indeterminismo entre builds
  // y toque equivocado si la fila no-primaria manda. Desempate por id para determinismo puro.
  const attrByContact = new Map<string, AnyRow>()
  for (const row of contactAttrs) {
    const contactId = String(row.contact_id)
    const previa = attrByContact.get(contactId)
    const esPrimaria = row.is_primary === true
    if (
      !previa ||
      (esPrimaria && previa.is_primary !== true) ||
      (esPrimaria === (previa.is_primary === true) && String(row.id) > String(previa.id))
    ) {
      attrByContact.set(contactId, row)
    }
  }
  // Dimensión COLABORADORA para el tab de Análisis Meta: se deriva del MISMO toque vigente que
  // usa el resolver de Meta (attrByContact), no de filas sueltas — así el anuncio y la
  // colaboradora del embudo provienen del mismo hecho del contacto. En la fila primaria vive la
  // regla first-collaborator-wins escrita por registrarToque; un id sin perfil activo (dado de
  // baja, p. ej.) conserva el id y la fila sale sin nombre; el nombre nunca se inventa.
  // Sin permiso la dimensión NO se construye: null ⇒ el builder la deja vacía de fábrica.
  let colaboradorDe: Map<string, { id: string; name: string | null }> | null = null
  if (puedeVerColaboradoras) {
    const colabNames = new Map(colabProfilesResult.rows.map((row) => [String(row.id), String(row.name ?? '')]))
    const mapa = new Map<string, { id: string; name: string | null }>()
    for (const [contactId, row] of attrByContact) {
      const collaboratorId = row.collaborator_id ? String(row.collaborator_id) : null
      if (!collaboratorId) continue
      mapa.set(contactId, { id: collaboratorId, name: colabNames.get(collaboratorId) || null })
    }
    colaboradorDe = mapa
  }
  const allAppointments = appointmentsResult.rows.map((row) => ({
    ...row,
    contacts: Array.isArray(row.contacts) ? (row.contacts[0] ?? null) : row.contacts,
    contactAttribution: attrByContact.get(String(row.contact_id ?? '')) ?? null,
  })) as RevenueAppointment[]
  const appointments = !hasCampaignScope
    ? allAppointments
    : allAppointments.filter((appointment) => {
        const resolved = resolveMetaAttribution(appointment, catalog)
        return !!resolved.campaign.internalId && selectedCampaignIds.has(resolved.campaign.internalId)
      })
  const appointmentIds = appointments.map((appointment) => appointment.id)
  const contactIds = appointments.map((appointment) => appointment.contact_id).filter((id): id is string => !!id)

  const [salesByAppointment, salesByContact] = await Promise.all([
    rowsByIds(
      sb,
      'sales',
      'id,appointment_id,contact_id,sale_date,gross_amount,status,reservation_completed_at,payment_plans(method)',
      tenantId,
      'appointment_id',
      appointmentIds
    ),
    rowsByIds(
      sb,
      'sales',
      'id,appointment_id,contact_id,sale_date,gross_amount,status,reservation_completed_at,payment_plans(method)',
      tenantId,
      'contact_id',
      contactIds
    ),
  ])
  const salesMap = new Map([...salesByAppointment, ...salesByContact].map((sale) => [String(sale.id), sale]))
  const sales = [...salesMap.values()].map((sale) => ({
    ...sale,
    payment_plan_method: metodoDePlan(sale),
  })) as RevenueSale[]

  // Ventas del periodo COMPLETO (tengan o no cita enlazable) para el % de ventas sin UTM o
  // campaña: las ventas sin cita suelen ser las menos atribuidas y antes quedaban fuera del
  // denominador. Solo con rango: sin periodo no hay «ventas del periodo» que medir.
  let periodSales: RevenueSale[] | undefined
  if (from && to) {
    const periodo = await fetchAllRows<AnyRow>(
      () =>
        sb
          .from('sales')
          .select(
            'id,appointment_id,contact_id,sale_date,gross_amount,status,reservation_completed_at,payment_plans(method)'
          )
          .eq('tenant_id', tenantId)
          .gte('sale_date', from)
          .lte('sale_date', to)
          .order('id') as unknown as RangeQuery<AnyRow>
    )
    if (periodo.error || periodo.truncated) {
      throw new LecturaIncompleta(periodo.error ?? 'La lectura de ventas del periodo quedó incompleta.')
    }
    const contactosPeriodo = [
      ...new Set(
        periodo.rows.map((row) => row.contact_id).filter((id): id is string => typeof id === 'string' && id.length > 0)
      ),
    ]
    const conocidos = new Set(allContactIds)
    const faltan = contactosPeriodo.filter((id) => !conocidos.has(id))
    // Toque vigente de esos contactos, con el mismo criterio que arriba (is_primary y desempate por id).
    if (faltan.length > 0) {
      const extra = await rowsByIds(
        sb,
        'contact_attributions',
        'id,contact_id,utm_source,utm_campaign,utm_content,is_primary,collaborator_id',
        tenantId,
        'contact_id',
        faltan
      )
      for (const row of extra) {
        const contactId = String(row.contact_id)
        const previa = attrByContact.get(contactId)
        const esPrimaria = row.is_primary === true
        if (
          !previa ||
          (esPrimaria && previa.is_primary !== true) ||
          (esPrimaria === (previa.is_primary === true) && String(row.id) > String(previa.id))
        ) {
          attrByContact.set(contactId, row)
        }
      }
    }
    const filasContacto = await rowsByIds(sb, 'contacts', 'id,campaign_id', tenantId, 'id', contactosPeriodo)
    const campanaDeContacto = new Map(
      filasContacto.map((row) => [String(row.id), (row.campaign_id as string | null) ?? null])
    )
    periodSales = periodo.rows.map((sale) => {
      const contactId = typeof sale.contact_id === 'string' ? sale.contact_id : ''
      return {
        ...sale,
        payment_plan_method: metodoDePlan(sale),
        contacts: contactId ? { campaign_id: campanaDeContacto.get(contactId) ?? null } : null,
        contactAttribution: contactId ? (attrByContact.get(contactId) ?? null) : null,
      }
    }) as RevenueSale[]
  }

  const collections = includeCash
    ? await rowsByIds(
        sb,
        'collections',
        'id,sale_id,payment_reference,gross_amount,status,collected_at',
        tenantId,
        'sale_id',
        sales.map((sale) => sale.id)
      )
    : []
  const collectionIds = collections.map((collection) => String(collection.id))
  const refunds = includeCash
    ? await rowsByIds(
        sb,
        'refunds',
        'collection_id,sale_id,refund_date,gross_refund_amount,status',
        tenantId,
        'collection_id',
        collectionIds
      )
    : []
  const references = collections
    .map((collection) => collection.payment_reference)
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
  const [stripeByPayment, stripeByCharge] = includeCash
    ? await Promise.all([
        rowsByIds(
          sb,
          'stripe_payments',
          'payment_id,charge_id,amount,refunded_amount,status,paid_at,customer_email,refunded_at,currency,fx_rate_to_eur',
          tenantId,
          'payment_id',
          references
        ),
        rowsByIds(
          sb,
          'stripe_payments',
          'payment_id,charge_id,amount,refunded_amount,status,paid_at,customer_email,refunded_at,currency,fx_rate_to_eur',
          tenantId,
          'charge_id',
          references
        ),
      ])
    : [[], []]
  const stripePayments = [
    ...new Map([...stripeByPayment, ...stripeByCharge].map((row) => [row.payment_id, row])).values(),
  ]

  const campaignSpend: Record<string, number> = {}
  for (const row of dailyResult.rows) {
    const campaignId = String(row.campaign_id ?? '')
    if (campaignId) campaignSpend[campaignId] = (campaignSpend[campaignId] ?? 0) + Number(row.spend ?? 0)
  }

  return buildRevenueAttribution(
    {
      appointments,
      sales,
      periodSales,
      collections: collections as RevenueCollection[],
      refunds: refunds as RevenueRefund[],
      stripePayments: stripePayments as StripePaymentRow[],
      catalog,
      campaignSpend: from && to ? campaignSpend : undefined,
      campanasElegidas: hasCampaignScope ? selectedCampaignIds : undefined,
      colaboradorDe,
    },
    { includeCash }
  )
}
