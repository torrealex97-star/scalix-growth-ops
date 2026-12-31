import { SOURCE_REGISTRY } from '@/lib/sources/registry'
import { buscarMetrica } from '@/lib/metrics/registro'

// Semantic Business Layer: definiciones canónicas de las métricas del negocio, en un solo sitio,
// para que el agente cite siempre la MISMA definición que el resto de la app (docs/METRICS.md)
// en vez de reformularla cada vez con sus propias palabras. Esto es documentación consultable
// por tool (getMetricDefinition), no una fórmula nueva — las fórmulas reales siguen viviendo en
// lib/ads/funnel.ts y lib/analytics.ts; este registro solo las describe.
export type MetricDefinition = {
  name: string
  definition: string
  formula: string
  source: string
  notes?: string
}

const METRIC_REGISTRY: Record<string, MetricDefinition> = {
  lead: {
    name: 'Lead',
    definition: 'Persona que ha dejado sus datos de contacto a través de un formulario o anuncio.',
    formula: 'Recuento de contactos creados en el periodo (o meta_leads reportado por Meta Ads).',
    source: 'contacts, campaigns.meta_leads',
  },
  qualified_lead: {
    name: 'Lead cualificado',
    definition: 'Lead que cumple los criterios mínimos de encaje (presupuesto/urgencia/perfil) antes de agendar.',
    formula: 'contacts.lead_score o qualification de la cita, según disponibilidad.',
    source: 'contacts.lead_score, appointments.qualification',
  },
  booking: {
    name: 'Agenda',
    definition: 'Agenda reservada en el calendario, con independencia de si luego se asiste.',
    formula: 'Recuento de appointments creadas en el periodo.',
    source: 'appointments',
  },
  show: {
    name: 'Asistencia',
    definition: 'Agenda a la que el lead sí asistió.',
    formula: "Recuento de appointments con status en ('show','completed').",
    source: 'appointments.status',
  },
  no_show: {
    name: 'No se presentó',
    definition: 'Agenda a la que el lead no asistió.',
    formula: "Recuento de appointments con status = 'no_show'.",
    source: 'appointments.status',
  },
  sale: {
    name: 'Venta',
    definition: 'Venta activa (no reembolsada ni cancelada) — la unidad de negocio cerrado.',
    formula: "sales.status IN ('active','partial_refund') — ver isActiveSale() en lib/analytics.ts.",
    source: 'sales',
    notes: 'Nunca cuentes sales.status = "refunded"/"cancelled"/"chargeback" como venta activa.',
  },
  revenue: {
    name: 'Ingresos (Revenue)',
    definition: 'Suma del importe bruto de las ventas activas del periodo.',
    formula: 'SUM(sales.gross_amount) WHERE isActiveSale(sales)',
    source: 'sales.gross_amount',
  },
  cash_collected: {
    name: 'Cash Collected',
    definition: 'Dinero efectivamente cobrado (no facturado/pactado) en el periodo.',
    formula: 'SUM(collections.gross_amount) WHERE collections.is_confirmed',
    source: 'collections.gross_amount',
  },
  refund: {
    name: 'Reembolso',
    definition: 'Venta previamente activa que se devolvió total o parcialmente.',
    formula: "sales.status IN ('refunded','partial_refund')",
    source: 'sales.status',
  },
  cac: {
    name: 'CAC de medios',
    definition: 'Cuánto cuesta en anuncios conseguir UN cliente nuevo.',
    formula: 'inversión en anuncios del periodo / clientes únicos con venta activa en el periodo',
    source: 'campaigns.adspend, sales',
    notes: 'No incluye equipo ni herramientas: no es el CAC completo. Inversión / nº de ventas es «coste por venta».',
  },
  cpl: {
    name: 'CPL (Coste por Lead)',
    definition: 'Cuánto cuesta en publicidad conseguir UN lead.',
    formula: 'inversión en ads del periodo / nº de leads (meta_leads) del mismo periodo.',
    source: 'campaigns.adspend, campaigns.meta_leads',
  },
  cost_per_booking: {
    name: 'Coste por Agenda',
    definition: 'Cuánto cuesta en publicidad conseguir UNA cita agendada.',
    formula: 'inversión en ads del periodo / nº de agendas del mismo periodo.',
    source: 'campaigns.adspend, appointments',
  },
  show_rate: {
    name: 'Show Rate',
    definition: '% de citas con resultado explícito a las que el lead realmente asistió.',
    formula: 'shows / (shows + no-shows confirmados) × 100',
    source: 'appointments.status',
    notes: 'Las citas programadas sin resultado, canceladas o reprogramadas no entran en el denominador.',
  },
  close_rate: {
    name: 'Close Rate',
    definition: '% de llamadas asistidas que terminan en venta. Es el cierre principal.',
    formula: 'ventas activas con closer / llamadas asistidas × 100',
    notes:
      'Hay otras dos: sobre agendas ya pasadas (canceladas incluidas) y sobre ofertas (solo si la oferta está marcada en el 80 % de las asistidas). Di siempre sobre qué se mide.',
    source: 'sales, appointments',
  },
  lead_to_sale_rate: {
    name: 'Lead-to-Sale Rate',
    definition: '% de leads que terminan comprando (todo el funnel de golpe).',
    formula: 'ventas activas / leads × 100',
    source: 'sales, contacts',
  },
  roas: {
    name: 'ROAS (con lo cobrado)',
    definition:
      'Euros COBRADOS por cada euro invertido en anuncios. Lo facturado es otra lectura: importe contratado / la misma inversión.',
    formula: 'cobrado hasta hoy de las ventas atribuidas a las campañas / inversión de esas campañas',
    source: 'collections, stripe_payments, refunds, campaign_daily',
    notes:
      'Una venta a plazos solo suma lo ya pagado. Las tarjetas de Ads, Marketing y Negocio enseñan también el ROAS con lo facturado; el objetivo de ROAS se compara solo con lo cobrado. «ROAS según Meta» es otra cifra: la que declara Meta.',
  },
  ltv: {
    name: 'Facturación por cliente',
    definition: 'Facturación media por cliente único. NO es LTV: no descuenta costes ni es de por vida.',
    formula: 'facturación de ventas activas / clientes únicos',
    source: 'sales',
    notes: 'La app no calcula LTV ni LTV:CAC. Si te los piden, dilo así y no los estimes.',
  },
}

export function getMetricDefinition(key: string): MetricDefinition | null {
  const k = key
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  // Los nombres y las fuentes no se redefinen en el agente (SOURCE_OF_TRUTH.md).
  const sourceKey =
    (
      {
        revenue: 'revenue_closed',
        contracted_revenue: 'revenue_closed',
        show: 'show',
        booking: 'appointment',
        sale: 'sale',
      } as Record<string, string>
    )[k] ?? k
  const source = SOURCE_REGISTRY[sourceKey]
  if (source)
    return {
      name: source.label,
      definition: source.what,
      formula: source.formula,
      source: [source.primary, ...source.fallbacks].join(' > '),
    }
  const metric = buscarMetrica(k)
  if (metric)
    return { name: metric.name, definition: metric.description, formula: metric.formula, source: metric.dataSource }
  return METRIC_REGISTRY[k] || null
}
