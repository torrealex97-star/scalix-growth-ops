// SYNC DE PAGOS DE STRIPE — la mitad PULL de la fuente primaria de Cash Collected.
//
// QUÉ ES. El webhook (lib/stripe/webhook.ts) es la mitad push: registra eventos en crudo, pero a
// propósito NO escribe dinero en ninguna tabla de negocio. Este módulo es la otra mitad: lee
// PaymentIntents de la API de Stripe y mantiene `stripe_payments` (el espejo que alimenta el cash
// canónico de lib/canonical/cash.ts). Push y pull se necesitan: el push es inmediato pero frágil
// (se pierde si el endpoint cae), el pull es completo pero diferido.
//
// REGLAS DE INGESTA, heredadas del webhook para que push y pull NUNCA discrepen:
//   · El PaymentIntent es el evento canónico del dinero: los charge.directos sin intent no se
//     alcanzan por esta vía (y si existen, su webhook sí los guarda como cobro).
//   · Solo `succeeded` entra: pending/failed/void NO son cash (§2).
//   · La devolución vive DENTRO del pago (`refunded_amount`), nunca como fila aparte: restar filas
//     partiría la unidad de evento y complicaría el netting (§2: los refunds restan una vez).
//   · Upsert idempotente por (tenant_id, payment_id): reejecutar el sync es inofensivo.
//
// Paginación con presupuesto (stripeList): una ejecución de 60 s no se come años de historial sin
// decirlo — `truncated` sube y el panel lo declara en vez de vender media lista como completa.

import type { SupabaseClient } from '@supabase/supabase-js'
import { stripeList } from '@/lib/stripe/client'
import { feeEnMonedaDelCobro, fetchStripeFeesForChargeIds, type BalanceTxn } from './stripeFees'
import { alinearFeesDeCobros } from './feeAlignment'
import { esMonedaBase, obtenerTasaAEur, type TasaAEur } from './fx'
import { ultimaDevolucionPorPago, type StripeRefundLite } from './refundDates'

export type StripePaymentsSyncResult = {
  /** Pagos vistos en esta pasada (los que entraron o se refrescaron). */
  written: number
  /** `true` = quedaban más pagos por leer en Stripe; se completará en la siguiente ejecución. */
  truncated: boolean
  /** `true` = lo que quedó a medias es el LISTADO de pagos (no solo alguna comisión). */
  listadoCortado: boolean
  pages: number
  /** Pagos con devolución total o parcial detectada en esta pasada. */
  refunded: number
  /** Fees que quedaron pendientes por presupuesto (se completan en la siguiente ejecución). */
  feesPendientes: number
}

type StripeIntentRow = {
  id: string
  amount_received?: number | null
  amount?: number | null
  currency?: string | null
  created?: number | null
  status?: string | null
  customer?: string | null
  receipt_email?: string | null
  metadata?: Record<string, string> | null
  latest_charge?:
    | string
    | {
        id?: string
        amount_refunded?: number | null
        refunded?: boolean | null
        disputed?: boolean | null
        currency?: string | null
        balance_transaction?: string | BalanceTxn | null
        billing_details?: { email?: string | null } | null
      }
    | null
}

/** Centimos → euros con redondeo a 2 decimales (Stripe solo habla de la unidad mínima). */
const aEuros = (cent: number | null | undefined): number => Math.round(Number(cent ?? 0)) / 100

/**
 * Sincroniza los PaymentIntents liquidados de la cuenta de Stripe del tenant al espejo
 * `stripe_payments`. Requiere el client de servicio (el cron y las rutas admin lo crean): RLS
 * bloquearía la escritura de un client de usuario, y el sync es una operación del sistema.
 */
export async function syncStripePayments(
  sb: SupabaseClient,
  tenantId: string,
  stripeSecretKey: string,
  stripeAccountId?: string | null,
  opts: { maxPages?: number; deadline?: number; creado?: { gte?: number; lte?: number } } = {}
): Promise<StripePaymentsSyncResult> {
  const query = new URLSearchParams({ limit: '100' })
  // La comisión real viene en el MISMO listado (balance_transaction del cargo). Pedirla cargo a cargo exigía
  // una llamada por pago con su margen de seguridad y, con la cuota corta del cron, no llegaba a leer ninguna.
  query.append('expand[]', 'data.latest_charge.balance_transaction')
  // Ventana por fecha de creación (segundos Unix). Sin ella se lee de lo más nuevo hacia atrás.
  if (opts.creado?.gte != null) query.set('created[gte]', String(opts.creado.gte))
  if (opts.creado?.lte != null) query.set('created[lte]', String(opts.creado.lte))

  const listar = () =>
    stripeList<StripeIntentRow>(
      'payment_intents',
      query,
      { secretKey: stripeSecretKey, accountId: stripeAccountId },
      { maxPages: opts.maxPages ?? 20, deadline: opts.deadline }
    )
  const {
    items: intents,
    truncated,
    pages,
  } = await listar().catch(() => {
    // Una clave restringida sin permiso sobre los movimientos de saldo rechaza la expansión entera: se lee el
    // pago sin comisión antes que quedarse sin el dinero.
    query.set('expand[]', 'data.latest_charge')
    return listar()
  })

  const filasBase = intents
    .filter((i) => i.status === 'succeeded' && !!i.id)
    .map((i) => {
      const charge = typeof i.latest_charge === 'object' ? i.latest_charge : null
      const bruto = aEuros(i.amount_received ?? i.amount)
      // Devolución: amount_refunded del cargo. `refunded=true` sin amount_refunded → devolución total.
      const devuelto = charge?.refunded && !charge.amount_refunded ? bruto : aEuros(charge?.amount_refunded ?? 0)
      const estado = charge?.disputed
        ? 'disputed'
        : devuelto >= bruto && devuelto > 0
          ? 'refunded'
          : devuelto > 0
            ? 'partially_refunded'
            : 'succeeded'
      return {
        tenant_id: tenantId,
        payment_id: i.id!,
        charge_id: charge?.id ?? (typeof i.latest_charge === 'string' ? i.latest_charge : null),
        customer_id: i.customer ?? null,
        // `receipt_email` solo existe si Stripe mandó recibo; en producción venía vacío en TODOS los
        // pagos, así que el espejo no sabía de quién era ninguno. El correo de facturación del cargo
        // (ya expandido) es el mismo respaldo que usa el registrador (stripeBackfill.emailOf).
        customer_email: (i.receipt_email || charge?.billing_details?.email || '').trim().toLowerCase() || null,
        amount: bruto,
        refunded_amount: Math.min(devuelto, bruto),
        currency: (i.currency ?? 'eur').toLowerCase(),
        status: estado,
        // La marca de Stripe (created), no la del sync: es la que sitúa el cash en el periodo.
        paid_at: i.created ? new Date(i.created * 1000).toISOString() : null,
        metadata: i.metadata ?? null,
      }
    })

  // FEE REAL por pago (balance_transaction del charge): la base de comisión de todo el
  // equipo es el comisionable MENOS este fee, y el motor la lee del espejo. Presupuesto REAL:
  // el deadline solo cubría la paginación — el bucle de fees (secuencial, hasta 20 s por
  // llamada) y el upsert iban después sin presupuesto: una muerte por maxDuration perdía la
  // página entera y el reintento empezaba de cero. Ahora el bucle consulta el reloj antes de
  // cada llamada y el upsert del dinero se garantiza ANTES del corte.
  const chargeIds = filasBase.filter((f) => f.charge_id).map((f) => f.charge_id as string)

  // Fees que el espejo YA tiene: el fee de un charge es inmutable en Stripe, re-leerlo de la
  // API cada día es presupuesto quemado. Una lectura del estado previo ahorra el bucle entero
  // cuando no hay pagos nuevos (el caso común). Fail-ruidoso: sin este dato no se puede
  // decidir qué pedir ni qué conservar.
  const feesEnListado = new Map<string, number>()
  for (const i of intents) {
    const charge = typeof i.latest_charge === 'object' ? i.latest_charge : null
    if (!charge?.id || typeof charge.balance_transaction !== 'object') continue
    const fee = feeEnMonedaDelCobro(charge.balance_transaction, charge.currency ?? i.currency)
    if (fee != null) feesEnListado.set(charge.id, fee)
  }
  const yaConFee = new Set<string>()
  for (let i = 0; i < chargeIds.length; i += 200) {
    const loteIds = chargeIds.slice(i, i + 200)
    if (loteIds.length === 0) continue
    const { data: previos, error } = await sb
      .from('stripe_payments')
      .select('charge_id')
      .eq('tenant_id', tenantId)
      .not('stripe_fee', 'is', null)
      .in('charge_id', loteIds)
    if (error) throw new Error(`No se pudo leer el estado de fees del espejo: ${error.message}`)
    for (const r of previos ?? []) if (r.charge_id) yaConFee.add(r.charge_id)
  }

  const { fees: feesDeStripe, deadlineReached } = await fetchStripeFeesForChargeIds(
    stripeSecretKey,
    stripeAccountId,
    chargeIds,
    // Solo se piden aparte los que ni están en el espejo ni han venido en el listado.
    { deadline: opts.deadline, yaConFee: new Set([...yaConFee, ...feesEnListado.keys()]), maxFees: 200 }
  )
  for (const [chargeId, fee] of feesEnListado) feesDeStripe.set(chargeId, fee)

  // Persistencia INCREMENTAL garantizada: el dinero de la página leída se escribe SIEMPRE
  // (idempotente por (tenant_id, payment_id), refresca refunded_amount/status). El fee solo
  // se toca cuando se sabe su valor; si la lectura falló o el presupuesto se agotó, la clave
  // NO se incluye → PostgREST no toca la columna en el conflicto (conserva el fee del espejo)
  // y en filas nuevas queda NULL (el motor usa su fallback). Nunca se pisa un fee bueno con
  // null por una lectura caída, y lo pendiente se retoma en la siguiente ejecución.
  let feesPendientes = 0
  const filas = filasBase.map((f) => {
    const feeDeEste = f.charge_id ? feesDeStripe.get(f.charge_id) : undefined
    const yaTenia = f.charge_id != null && yaConFee.has(f.charge_id)
    const fila = { ...f } as (typeof filasBase)[number] & { stripe_fee?: number | null }
    if (feeDeEste != null) {
      fila.stripe_fee = feeDeEste
    } else if (!yaTenia) {
      if (!deadlineReached) fila.stripe_fee = null
      else feesPendientes++
    }
    return fila
  })

  // FECHA DE LA DEVOLUCIÓN (F05). Solo se pide la lista de refunds si hay algún pago devuelto. Si la
  // lectura falla o queda recortada, `refunded_at` NO se incluye en la fila (PostgREST no toca la
  // columna): se conserva lo que ya hubiera en el espejo en vez de pisarlo con null.
  let fechasDevolucion: Map<string, string> | null = null
  if (filas.some((f) => f.refunded_amount > 0)) {
    try {
      const refundsRes = await stripeList<StripeRefundLite>(
        'refunds',
        new URLSearchParams({ limit: '100' }),
        { secretKey: stripeSecretKey, accountId: stripeAccountId },
        { maxPages: 10, deadline: opts.deadline }
      )
      if (!refundsRes.truncated) fechasDevolucion = ultimaDevolucionPorPago(refundsRes.items)
    } catch {
      fechasDevolucion = null
    }
  }
  const filasConDevolucion = filas.map((f) => {
    if (!fechasDevolucion) return f
    if (f.refunded_amount <= 0) return { ...f, refunded_at: null as string | null }
    const cuando = fechasDevolucion.get(f.payment_id)
    return cuando ? { ...f, refunded_at: cuando } : f
  })

  // TIPO DE CAMBIO (F04 · MONEY D2): los pagos en otra moneda guardan el tipo del BCE a la fecha del
  // cobro y su fecha. Una consulta por (moneda, día); sin tipo, la columna NO se incluye y el pago se
  // reporta como no convertido en vez de contarse como EUR.
  const tasas = new Map<string, TasaAEur | null>()
  const filasConFecha: ((typeof filasConDevolucion)[number] & { fx_rate_to_eur?: number; fx_rate_date?: string })[] = []
  for (const f of filasConDevolucion) {
    if (esMonedaBase(f.currency) || !f.paid_at) {
      filasConFecha.push(f)
      continue
    }
    const dia = f.paid_at.slice(0, 10)
    const clave = `${f.currency}|${dia}`
    if (!tasas.has(clave)) tasas.set(clave, await obtenerTasaAEur(f.currency, dia))
    const t = tasas.get(clave)
    filasConFecha.push(t ? { ...f, fx_rate_to_eur: t.rate, fx_rate_date: t.date } : f)
  }

  // UPSERT por (tenant_id, payment_id): reejecutar nunca duplica; refresca refunded_amount/status
  // por si la devolución llegó entre ejecuciones y el webhook no pudo escribir el espejo.
  let written = 0
  const CHUNK = 200
  // Las filas se agrupan por el CONJUNTO de columnas que llevan (con/sin `refunded_at`, con/sin tipo de
  // cambio…): en un upsert masivo, una clave ausente en unas filas y presente en otras se rellena con
  // null y pisaría el dato que el espejo ya tiene.
  const grupos = [
    ...filasConFecha
      .reduce((m, f) => {
        const firma = Object.keys(f).sort().join(',')
        m.set(firma, [...(m.get(firma) ?? []), f])
        return m
      }, new Map<string, typeof filasConFecha>())
      .values(),
  ]
  for (const grupo of grupos) {
    for (let i = 0; i < grupo.length; i += CHUNK) {
      const lote = grupo.slice(i, i + CHUNK)
      if (lote.length === 0) continue
      const { error } = await sb.from('stripe_payments').upsert(lote, { onConflict: 'tenant_id,payment_id' })
      if (error) throw new Error(error.message)
      written += lote.length
    }
  }

  // El espejo ya tiene el fee real: se vuelca al cobro (lo que lee el P&L). Es mejora, no dinero nuevo:
  // si falla, el espejo ya está escrito y el próximo sync lo reintenta.
  try {
    await alinearFeesDeCobros(sb, tenantId)
  } catch {
    // reintento en la siguiente ejecución
  }

  return {
    written,
    truncated: truncated || deadlineReached,
    listadoCortado: truncated,
    pages,
    refunded: filas.filter((f) => f.refunded_amount > 0).length,
    feesPendientes,
  }
}

// ── PONERSE AL DÍA EN VARIAS EJECUCIONES ────────────────────────────────────────────────────────
// Stripe lista de lo más nuevo a lo más viejo. `syncStripePayments` sin ventana relee SIEMPRE las mismas
// páginas más recientes: si el historial no cabe en una ejecución, `truncated` quedaba verdadero para siempre,
// la pasada se registraba como `escritura_parcial` cada día y lo antiguo nunca se alcanzaba. Aquí cada pasada
// hace dos cosas: (1) refresca los últimos días (devoluciones y estados que el webhook pudo perder) y
// (2) continúa el histórico desde el pago más antiguo que el espejo ya tiene, de modo que cada ejecución avanza.

/** Días recientes que se refrescan en cada pasada. */
export const DIAS_RECIENTES = 14

/** Segundos Unix de hace `dias` días. Puro: el reloj entra por parámetro. */
export const inicioVentanaReciente = (ahoraMs: number, dias = DIAS_RECIENTES): number =>
  Math.floor((ahoraMs - dias * 86_400_000) / 1000)

/** Segundos Unix de una fecha ISO, o null si no es una fecha. */
export const aSegundosUnix = (iso: string | null | undefined): number | null => {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

/**
 * ¿Avanzó el histórico? Sí si la frontera (el pago más antiguo del espejo) retrocedió, o si había espejo vacío y
 * ahora hay pagos. Una pasada que sigue truncada SIN avanzar es la única que se declara fallo.
 */
export function huboProgreso(antes: string | null, despues: string | null): boolean {
  if (!despues) return false
  if (!antes) return true
  return Date.parse(despues) < Date.parse(antes)
}

async function pagoMasAntiguo(sb: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data, error } = await sb
    .from('stripe_payments')
    .select('paid_at')
    .eq('tenant_id', tenantId)
    .not('paid_at', 'is', null)
    .order('paid_at', { ascending: true })
    .limit(1)
  if (error) throw new Error(`No se pudo leer el pago más antiguo del espejo: ${error.message}`)
  return (data?.[0] as { paid_at: string } | undefined)?.paid_at ?? null
}

export type StripePaymentsAlDiaResult = StripePaymentsSyncResult & {
  /** El histórico avanzó en esta pasada (o el espejo estaba vacío y ya tiene pagos). */
  progreso: boolean
  /** Pago más antiguo del espejo antes y después: la frontera del histórico. */
  fronteraAntes: string | null
  fronteraDespues: string | null
}

export async function syncStripePaymentsAlDia(
  sb: SupabaseClient,
  tenantId: string,
  stripeSecretKey: string,
  stripeAccountId: string | null | undefined,
  opts: { deadline: number; ahoraMs?: number }
): Promise<StripePaymentsAlDiaResult> {
  const ahora = opts.ahoraMs ?? Date.now()
  const fronteraAntes = await pagoMasAntiguo(sb, tenantId)

  let resultado: StripePaymentsSyncResult
  const frontera = aSegundosUnix(fronteraAntes)
  if (frontera == null) {
    // Espejo vacío: primera carga, de lo más nuevo hacia atrás con todo el presupuesto. La siguiente pasada
    // ya tiene frontera y continúa desde ahí.
    resultado = await syncStripePayments(sb, tenantId, stripeSecretKey, stripeAccountId, { deadline: opts.deadline })
  } else {
    // (1) Refresco de lo reciente, con un tercio del tiempo que queda.
    const restante = Math.max(opts.deadline - Date.now(), 0)
    const reciente = await syncStripePayments(sb, tenantId, stripeSecretKey, stripeAccountId, {
      deadline: Date.now() + Math.floor(restante / 3),
      maxPages: 5,
      creado: { gte: inicioVentanaReciente(ahora) },
    })
    // (2) Histórico: desde la frontera hacia atrás (el borde se relee: el upsert es idempotente).
    const historico = await syncStripePayments(sb, tenantId, stripeSecretKey, stripeAccountId, {
      deadline: opts.deadline,
      creado: { lte: frontera },
    })
    resultado = {
      written: reciente.written + historico.written,
      // Lo reciente cortado también cuenta: quedaron pagos recientes sin refrescar. Una comisión pendiente NO es
      // un corte: se declara aparte en `feesPendientes` y la siguiente pasada la recoge.
      truncated: historico.listadoCortado || reciente.listadoCortado,
      listadoCortado: historico.listadoCortado || reciente.listadoCortado,
      pages: reciente.pages + historico.pages,
      refunded: reciente.refunded + historico.refunded,
      feesPendientes: reciente.feesPendientes + historico.feesPendientes,
    }
  }

  const fronteraDespues = await pagoMasAntiguo(sb, tenantId)
  return { ...resultado, progreso: huboProgreso(fronteraAntes, fronteraDespues), fronteraAntes, fronteraDespues }
}
