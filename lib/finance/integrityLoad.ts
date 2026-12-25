// Carga de datos y auditoría de integridad, compartida por la lectura (GET integridad) y por el aviso a GHL
// (POST integridad/avisar-ghl): las dos tienen que ver exactamente los mismos hallazgos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { auditarIntegridad } from '@/lib/finance/integrityAudit'
import type {
  AuditCobro,
  AuditCuota,
  AuditPago,
  AuditSuscripcion,
  AuditVenta,
  Hallazgo,
} from '@/lib/finance/integrityAudit'
import { leerSuscripciones } from '@/lib/finance/stripeSubscriptions'
import { leerVentasCerradas } from '@/lib/payments/ventas-cerradas'
import { getTenantConfigWithFallback } from '@/lib/config'
import { leerTodas } from '@/lib/supabase/paginate'

const DIAS = 120

export async function cargarAuditoria(
  sb: SupabaseClient,
  t: string
): Promise<{ hallazgos: Hallazgo[]; truncado: boolean; avisos: string[] }> {
  const desde = new Date(Date.now() - DIAS * 86400000).toISOString()
  const [cobros, pagos, cuotas, ventas, refunds, ventasCerradas] = await Promise.all([
    leerTodas(() =>
      sb
        .from('collections')
        .select('id,sale_id,gross_amount,collected_at,status,payment_reference,processing_fee')
        .eq('tenant_id', t)
        .gte('collected_at', desde)
        .order('id')
    ),
    leerTodas(() =>
      sb
        .from('stripe_payments')
        .select('payment_id,charge_id,customer_email,amount,refunded_amount,stripe_fee,status,paid_at')
        .eq('tenant_id', t)
        .gte('paid_at', desde)
        .order('payment_id')
    ),
    leerTodas(() =>
      sb
        .from('sale_expected_installments')
        .select('id,sale_id,due_date,expected_gross_amount,status')
        .eq('tenant_id', t)
        .in('status', ['pending', 'overdue'])
        .order('id')
    ),
    leerTodas(() =>
      sb
        .from('sales')
        .select('id,contact_id,status,gross_amount,created_at,payment_plans(method)')
        .eq('tenant_id', t)
        .eq('status', 'active')
        .order('id')
    ),
    leerTodas(() => sb.from('refunds').select('collection_id').eq('tenant_id', t).order('id')),
    leerVentasCerradas(sb, t),
  ])
  const error = [cobros, pagos, cuotas, ventas, refunds].find((r) => r.error)?.error
  if (error) throw new Error(error.message)
  // Suscripciones de Stripe (fin de cobro antes de la última cuota). Mejora, no requisito: si Stripe no está
  // configurado o falla, el resto de la auditoría sigue y la respuesta lo dice en `avisos`.
  const avisos: string[] = []
  let suscripciones: AuditSuscripcion[] = []
  try {
    const cfg = await getTenantConfigWithFallback(t, true)
    if (!cfg.STRIPE_SECRET_KEY) {
      avisos.push('Stripe no está configurado en esta subcuenta: no se comprueba el fin de las suscripciones.')
    } else {
      const leidas = await leerSuscripciones(cfg.STRIPE_SECRET_KEY, cfg.STRIPE_ACCOUNT_ID, {
        deadline: Date.now() + 20_000,
      })
      if (leidas.truncado)
        avisos.push('Había más suscripciones de las que caben en una pasada: la comprobación es parcial.')
      const ids = [...new Set(leidas.suscripciones.map((x) => x.stripeCustomerId).filter((x): x is string => !!x))]
      const contactoDe = new Map<string, string | null>()
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error: errClientes } = await sb
          .from('stripe_customers')
          .select('stripe_customer_id,contact_id')
          .eq('tenant_id', t)
          .in('stripe_customer_id', ids.slice(i, i + 200))
        if (errClientes) throw new Error(errClientes.message)
        for (const c of data ?? [])
          contactoDe.set(c.stripe_customer_id as string, (c.contact_id as string | null) ?? null)
      }
      suscripciones = leidas.suscripciones.map((x) => ({
        id: x.id,
        contactId: x.stripeCustomerId ? (contactoDe.get(x.stripeCustomerId) ?? null) : null,
        status: x.status,
        cancelAt: x.cancelAt,
      }))
    }
  } catch (e) {
    avisos.push(`No se pudieron leer las suscripciones de Stripe: ${e instanceof Error ? e.message : 'error'}.`)
  }
  const hallazgos = auditarIntegridad({
    desdeVentana: desde,
    suscripciones,
    ventasCerradas,
    hoy: new Date().toISOString().slice(0, 10),
    cobros: (cobros.data ?? []) as AuditCobro[],
    pagos: (pagos.data ?? []) as AuditPago[],
    cuotas: (cuotas.data ?? []) as AuditCuota[],
    ventas: (ventas.data ?? []).map((v) => {
      const plan = v.payment_plans as { method?: string | null } | { method?: string | null }[] | null
      return {
        id: v.id,
        contact_id: v.contact_id,
        status: v.status,
        gross_amount: v.gross_amount,
        method: Array.isArray(plan) ? (plan[0]?.method ?? null) : (plan?.method ?? null),
        created_at: v.created_at as string | null,
      } as AuditVenta
    }),
    refundCobroIds: new Set((refunds.data ?? []).map((r) => r.collection_id as string)),
  })
  // Si no cabe todo, `leerTodas` da error arriba: aquí ya no hay lectura a medias.
  return { hallazgos, truncado: false, avisos }
}
