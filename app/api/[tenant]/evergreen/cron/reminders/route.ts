import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteServicio } from '@/lib/supabase/servicio'
import { registrarOmitidasPorTiempo } from '@/lib/integrations/sync-runs'
import { NextRequest, NextResponse } from 'next/server'
import { getTenantConfigWithFallback } from '@/lib/config'
import { businessToday } from '@/lib/dates/business'
import { MOTIVO_SIN_TIEMPO, marcarOmitidas, repartirTurno } from '@/lib/perf/presupuesto-cron'
import { sweepPendingDeliveries } from '@/lib/forms/webhooks'
import { reintentarOutboxAccesos } from '@/lib/students/accesos-outbox-servidor'
import { ventasConCobroAtrasado } from '@/lib/commissions/retencion-morosidad'
import { comisionesNoPagables, type ComisionAComprobar } from '@/lib/commissions/pagables'
import { ejecutarToquesAutomaticos } from '@/lib/students/toques-servidor'

export const runtime = 'nodejs'
export const maxDuration = 60

// PRESUPUESTO DE TIEMPO: maxDuration=60 NO es presupuesto de trabajo (calendly-ghl murió con 504
// gastando 35+25=60 s exactos: antes del primer fetch ya se van cold start, middleware y la
// lectura de tenants). El run se autolimita a 45 s repartidos entre subcuentas; el paso caro
// (reintentos de cancelación en Calendly) es el que se corta, y un corte NO es un fallo: el
// reintento queda pendiente para la pasada siguiente. Lo que SÍ es un fallo y responde 500
// aunque el barrido haya terminado es una escritura o lectura que no se pudo aplicar:
// supabase-js no lanza, devuelve `{ error }`, y tragarlo aquí aprobaba comisiones y marcaba
// vencidas "con éxito" sin que nada cambiara en la base.

const LOTE_APROBACION = 100 // ids por UPDATE .in(): la URL de PostgREST tiene tope de longitud
const TIME_BUDGET_MS = 45_000 // deja margen sobre maxDuration=60 para responder siempre
/** Con menos no da tiempo a los pasos de base de datos de una subcuenta. */
const MINIMO_MS = 10_000

// supabase-js no lanza en fallo: devuelve `{ error }`. Un fallo tratado como "lista vacía" o
// "cero aprobadas" silencia el paso entero (mismo criterio que #231/#236: fail ruidoso).
function errorDe(fallback: string, err: { message: string } | null): Error {
  return new Error(err?.message ? `${fallback}: ${err.message}` : fallback)
}

type TenantResult = {
  markedOverdue: number
  approvedCommissions: number
  /** Comisiones de colaboradora que siguen `pending` porque su venta tiene cobro atrasado. */
  retainedCommissions: number
  /** Comisiones que siguen `pending` porque el cobro no está cobrado, la venta no está activa o ya se pagó. */
  blockedCommissions: number
  calendlyCleanedUp: number
  /** true si se agotó el presupuesto: los reintentos de Calendly restantes quedan para la pasada siguiente. */
  cortado?: boolean
  /** Toques automáticos de clientes (día 1, día 3, día 7) procesados en esta pasada. */
  toques: { activo: boolean; enviados: number; fallidos: number; omitidos: number; cortado: boolean }
}

// Corre los tres pasos del cron de recordatorios para UNA subcuenta (todas las
// lecturas/escrituras van filtradas por tenant_id). `deadline` acota el reintento de Calendly,
// el único paso con latencia externa.
async function runForTenant(sb: SupabaseClient, tenantId: string, deadline: number): Promise<TenantResult> {
  // Hoy EN HORA DEL NEGOCIO: con la fecha UTC, una cuota que vence hoy en España se marcaba
  // vencida (o no) según la hora a la que corriera el cron.
  const today = businessToday()
  const { data, error } = await sb
    .from('sale_expected_installments')
    .update({ status: 'overdue' })
    .eq('tenant_id', tenantId)
    .eq('status', 'pending')
    .lt('due_date', today)
    .select('id')
  if (error) throw errorDe('No se pudieron marcar las cuotas vencidas', error)

  // Aprobación AUTOMÁTICA de comisiones: pasada la ventana de devolución (refund_deadline_at) y
  // sin devolución marcada, las comisiones pendientes se aprueban solas. El equipo se encarga de
  // marcar las devoluciones; si no hay ninguna, se aprueba automáticamente.
  let approvedCommissions = 0
  const { data: eligibleSales, error: eligibleErr } = await sb
    .from('sales')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .lt('refund_deadline_at', today)
  if (eligibleErr) throw errorDe('No se pudieron leer las ventas fuera de ventana de devolución', eligibleErr)
  const eligibleIds = (eligibleSales ?? []).map((s: { id: string }) => s.id)
  let retainedCommissions = 0
  let blockedCommissions = 0
  if (eligibleIds.length) {
    // Comisiones pendientes de ventas fuera de ventana. Lectura acotada: el tope explícito evita el
    // truncado silencioso de PostgREST; lo que quede fuera se procesa en la pasada siguiente.
    const { data: pend, error: pendErr } = await sb
      .from('commissions')
      .select('id, sale_id, collection_id, user_id, participant_type')
      .eq('tenant_id', tenantId)
      .eq('status', 'pending')
      .eq('direction', 'positive')
      .is('refund_id', null)
      .in('sale_id', eligibleIds)
      .limit(1000)
    if (pendErr) throw errorDe('No se pudieron leer las comisiones pendientes', pendErr)
    const pendientes = (pend ?? []) as ComisionAComprobar[]

    // GUARDA DE PAGABLES (D12): no se aprueba una comisión de un cobro que no está cobrado, de una
    // venta no activa ni de un cobro cuya comisión ya se liquidó. Se queda `pending` para revisión.
    const noPagables = await comisionesNoPagables(sb, tenantId, pendientes)
    blockedCommissions = noPagables.size
    const pagables = pendientes.filter((c) => !noPagables.has(c.id))

    // RETENCIÓN POR MOROSIDAD (decisión de Alex, 21-dic-2026): la comisión de una colaboradora no se
    // aprueba mientras su venta tenga cobro atrasado. Sigue `pending` (ni se borra ni se cancela) y se
    // aprueba sola en la pasada siguiente a ponerse el cliente al corriente. Ver retencion-morosidad.ts.
    const colabSales = [...new Set(pagables.filter((c) => c.participant_type === 'collaborator').map((c) => c.sale_id))]
    const atrasadas = colabSales.length
      ? await ventasConCobroAtrasado(sb, tenantId, colabSales, today)
      : new Set<string>()
    const aAprobar = pagables
      .filter((c) => c.participant_type !== 'collaborator' || !atrasadas.has(c.sale_id))
      .map((c) => c.id)
    retainedCommissions = pagables.length - aAprobar.length

    for (let i = 0; i < aAprobar.length; i += LOTE_APROBACION) {
      const { data: approved, error: approvedErr } = await sb
        .from('commissions')
        .update({ status: 'approved' })
        .eq('tenant_id', tenantId)
        .eq('status', 'pending')
        .in('id', aAprobar.slice(i, i + LOTE_APROBACION))
        .select('id')
      if (approvedErr) throw errorDe('No se pudieron aprobar las comisiones fuera de ventana', approvedErr)
      approvedCommissions += approved?.length ?? 0
    }
  }

  // Reintenta cancelar en Calendly los eventos antiguos que quedaron huérfanos tras una
  // reprogramación cuya cancelación falló (ver app/api/${tenant}/evergreen/appointments/reschedule).
  // Sin esto, un fallo transitorio de Calendly deja un duplicado permanente en Google Calendar.
  // Token de ESTA subcuenta: el cron recorre todas, y cada una tiene (o no) su propia cuenta de
  // Calendly. Con el token del entorno se reintentaba cancelar en la cuenta equivocada.
  const calendlyToken = (await getTenantConfigWithFallback(tenantId)).CALENDLY_API_TOKEN
  let calendlyCleanedUp = 0
  let cortado = false
  if (calendlyToken) {
    const { data: pending, error: pendingErr } = await sb
      .from('appointments')
      .select('id, calendly_cleanup_event_uuid')
      .eq('tenant_id', tenantId)
      .eq('calendly_cleanup_pending', true)
      .not('calendly_cleanup_event_uuid', 'is', null)
      .limit(50)
    if (pendingErr) throw errorDe('No se pudieron leer los reintentos de cancelación de Calendly', pendingErr)
    for (const appt of pending ?? []) {
      // Corte por presupuesto: los reintentos restantes siguen pendientes y la pasada siguiente
      // los recoge (la fila solo se limpia cuando la cancelación se confirma).
      if (Date.now() > deadline) {
        cortado = true
        break
      }
      try {
        const r = await fetch(
          `https://api.calendly.com/scheduled_events/${appt.calendly_cleanup_event_uuid}/cancellation`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${calendlyToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'Reprogramada desde la app (reintento automático)' }),
            // Un fetch colgado desbordaba el presupuesto de 45 s que este cron se impone entre iteraciones.
            signal: AbortSignal.timeout(10_000),
          }
        )
        // 404/409: el evento ya no existe o ya está cancelado — se da por resuelto igualmente.
        if (r.ok || r.status === 404 || r.status === 409) {
          const { error: flagErr } = await sb
            .from('appointments')
            .update({ calendly_cleanup_pending: false })
            .eq('id', appt.id)
            .eq('tenant_id', tenantId)
          // El flag NO se baja fire-and-forget: si no se guarda, el reintento se repetiría contra
          // Calendly para siempre (y la 2ª llamada ya es 404/409, así que nunca se enteraría de
          // que algo va mal). No se cuenta como resuelto: la pasada siguiente lo reintenta.
          if (flagErr) {
            console.error(
              `[cron/reminders] No se pudo cerrar el reintento de Calendly de la cita ${appt.id}:`,
              flagErr.message
            )
          } else {
            calendlyCleanedUp++
          }
        }
      } catch (e) {
        console.error(
          `[cron/reminders] Error reintentando cancelar evento Calendly ${appt.calendly_cleanup_event_uuid}:`,
          e
        )
      }
    }
  }

  // Toques automáticos de clientes: reutiliza este cron diario (sin añadir otro). Reclama cada
  // envío en BD antes de mandarlo; un fallo de BD se propaga para que la subcuenta conste en error.
  const toques = await ejecutarToquesAutomaticos(sb, tenantId, { hoy: today, deadline })

  return {
    markedOverdue: data?.length ?? 0,
    approvedCommissions,
    retainedCommissions,
    blockedCommissions,
    calendlyCleanedUp,
    ...(cortado ? { cortado } : {}),
    toques,
  }
}

// Marca como vencidas (overdue) las cuotas pendientes cuya fecha ya pasó.
// La vista de Morosidad las muestra para gestión/aviso mensual.
// Vercel Cron pega a una única URL estática, así que este handler recorre TODAS las
// subcuentas activas y corre los tres pasos una vez por cada una.
// Auth: Bearer CRON_SECRET.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = clienteServicio()
    const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (tenantsErr) throw errorDe('No se pudieron leer las subcuentas activas', tenantsErr)

    // El presupuesto se reparte con un mínimo útil y por turnos (helper canónico de
    // lib/perf/presupuesto-cron): el deadline de cada una se fija AL REPARTIR, no al ejecutarse, así
    // que el peor caso del run completo nunca supera TIME_BUDGET_MS aunque una subcuenta consuma su
    // franja entera. Repartido entre TODAS, al crecer el número ninguna llegaba a tiempo: las que no
    // caben se declaran omitidas y van primeras en la siguiente pasada.
    const { atender, omitidas } = repartirTurno(tenants || [], TIME_BUDGET_MS, MINIMO_MS, new Map(), Date.now())
    const perTenant: Record<string, TenantResult | { error: string } | { omitida: true; motivo: string }> = {}
    let huboFallos = false
    marcarOmitidas(perTenant, omitidas)
    await registrarOmitidasPorTiempo(sb, { provider: 'sistema', job: 'reminders', omitidas, motivo: MOTIVO_SIN_TIEMPO })
    for (const { item: tn, cuota } of atender) {
      try {
        perTenant[tn.slug] = await runForTenant(sb, tn.id, cuota.deadlineMs)
      } catch (e) {
        // Un fallo en una subcuenta no aborta el barrido de las demás, pero SI constar.
        huboFallos = true
        perTenant[tn.slug] = { error: e instanceof Error ? e.message : String(e) }
      }
    }

    // Pasos globales tras el barrido por subcuentas: un solo presupuesto de 8 s (el barrido pudo
    // gastar hasta 45 s). Una llamada externa puede tardar hasta 10 s, así que el peor caso son
    // ~55 s sobre maxDuration=60. Un fallo aquí no tumba el resto.
    const finGlobal = Date.now() + 8_000

    // P8: reintento de los avisos de accesos que fallaron (como mucho 2 s para empezar).
    let accessOutbox = { enviados: 0, pendientes: 0, fallidos: 0 }
    try {
      accessOutbox = await reintentarOutboxAccesos(sb, {
        limite: 25,
        deadline: Math.min(finGlobal, Date.now() + 2_000),
      })
    } catch (e) {
      console.error('[cron/reminders] reintento de outbox de accesos:', e)
    }

    // Reintentos de webhooks de formularios: mismo deadline global, lo que quede libre.
    let formWebhooks = 0
    try {
      formWebhooks = await sweepPendingDeliveries(sb, finGlobal)
    } catch (e) {
      console.error('[cron/reminders] reintento de webhooks de formularios:', e)
    }

    // 500 aunque el barrido haya terminado: el run de Vercel Cron en rojo es el único aviso que
    // alguien va a ver, y repetir el cron es seguro (los tres pasos son idempotentes).
    if (huboFallos) return NextResponse.json({ ok: false, tenants: perTenant, accessOutbox }, { status: 500 })
    return NextResponse.json({ ok: true, tenants: perTenant, formWebhooks, accessOutbox })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
