// Suscripciones de Stripe para la AUDITORÍA de integridad (solo lectura). No se espejan en la base: se leen en vivo
// solo cuando alguien pide la auditoría, con presupuesto de páginas y de tiempo.
//
// Qué interesa de cada una: a qué cliente de Stripe pertenece y CUÁNDO DEJA DE COBRAR (`cancelAt`). Una suscripción
// de cuotas se programa para terminar tras N cobros; si termina antes de la última cuota de la venta, esa cuota no se
// cobra nunca.

import { stripeList } from '@/lib/stripe/client'

type StripeSubscriptionLite = {
  id: string
  status: string
  customer: string | { id: string } | null
  cancel_at?: number | null
  cancel_at_period_end?: boolean | null
  current_period_end?: number | null
  ended_at?: number | null
}

export type SuscripcionLeida = {
  id: string
  stripeCustomerId: string | null
  status: string
  /** ISO. null = sin fin fijado. */
  cancelAt: string | null
}

const aIso = (segundos: number | null | undefined): string | null =>
  typeof segundos === 'number' && Number.isFinite(segundos) ? new Date(segundos * 1000).toISOString() : null

/** Cuándo deja de cobrar: fin programado, o el cierre del periodo si está marcada para cancelar al final, o el fin ya ocurrido. */
export function finDeCobro(s: StripeSubscriptionLite): string | null {
  return aIso(s.cancel_at) ?? (s.cancel_at_period_end ? aIso(s.current_period_end) : null) ?? aIso(s.ended_at)
}

export function normalizarSuscripcion(s: StripeSubscriptionLite): SuscripcionLeida {
  return {
    id: s.id,
    stripeCustomerId: typeof s.customer === 'string' ? s.customer : (s.customer?.id ?? null),
    status: s.status,
    cancelAt: finDeCobro(s),
  }
}

export async function leerSuscripciones(
  secretKey: string,
  accountId: string | null | undefined,
  opts: { deadline?: number } = {}
): Promise<{ suscripciones: SuscripcionLeida[]; truncado: boolean }> {
  const { items, truncated } = await stripeList<StripeSubscriptionLite>(
    'subscriptions',
    new URLSearchParams({ limit: '100', status: 'all' }),
    { secretKey, accountId },
    { maxPages: 10, deadline: opts.deadline }
  )
  // Solo las que tienen un fin: las demás no pueden quedarse cortas.
  return {
    suscripciones: items.map(normalizarSuscripcion).filter((s) => s.cancelAt !== null),
    truncado: truncated,
  }
}
