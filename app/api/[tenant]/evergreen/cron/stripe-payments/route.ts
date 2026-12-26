import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { syncStripePaymentsAlDia } from '@/lib/finance/stripePaymentsSync'
import { syncReservationRefunds } from '@/lib/finance/reservationRefundSync'
import { getTenantConfigWithFallback } from '@/lib/config'
import { clavesQueFaltan, recordSyncRun, SyncBusyError, ultimasEjecuciones } from '@/lib/integrations/sync-runs'
import { cuantasCaben, repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a leer los pagos recientes y avanzar el histórico de una subcuenta. */
const MINIMO_MS = 15_000
const CLAVES = ['STRIPE_SECRET_KEY']

// CRON del espejo de pagos de Stripe (fuente primaria de Cash Collected). Mismo patrón que
// stripe-customers: GET global protegido por CRON_SECRET que recorre TODAS las subcuentas activas,
// porque el planificador (Vercel Cron) pega a una URL
// estática y la autorización por Bearer es la que evita que cualquiera dispare la ingesta.
//
// Por qué existe: la primera carga del espejo (backfill histórico) y el refresco diario de
// `refunded_amount`/`status` no pueden depender de que alguien pulse el botón de Integraciones.
// El webhook cubre el tiempo real de los pagos NUEVOS; este cron es el pull que completa el
// histórico y repara lo que el push pudo perder. Lo dispara Vercel Cron a diario (vercel.json); el
// workflow .github/workflows/cron-stripe-payments.yml queda solo para lanzarlo a mano.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = clienteServicio()
    const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (tenantsErr) throw new Error(tenantsErr.message)

    const porSubcuenta: Record<string, unknown> = {}
    // El tiempo se reparte solo entre las subcuentas que usan Stripe, con un mínimo útil y por
    // turnos (ver lib/perf/presupuesto-cron): repartido entre TODAS, al crecer el número ninguna
    // llegaba a sincronizar. El reparto deja 45 s de trabajo global; la que no cabe se declara
    // omitida y la pasada siguiente continúa. Config EXPLÍCITA por subcuenta: la clave de Stripe de
    // una no puede acabar sincronizando la cuenta de otra (mismo invariant que stripe-customers).
    const preparadas = await Promise.all(
      (tenants || []).map(async (tn) => ({ ...tn, cfg: await getTenantConfigWithFallback(tn.id, true) }))
    )
    for (const tn of preparadas) {
      if (clavesQueFaltan(CLAVES, tn.cfg).length > 0) {
        // Sin clave no es un fallo: esa subcuenta simplemente no usa Stripe.
        porSubcuenta[tn.slug] = {
          omitida: true,
          motivo: 'Stripe no está configurado en esta subcuenta',
        }
      }
    }
    const conStripe = preparadas.filter((tn) => clavesQueFaltan(CLAVES, tn.cfg).length === 0)
    const ultima =
      cuantasCaben(PRESUPUESTO_MS, MINIMO_MS, conStripe.length) < conStripe.length
        ? await ultimasEjecuciones(sb, 'stripe-payments')
        : new Map<string, string>()
    const { atender, omitidas } = repartirTurno(conStripe, PRESUPUESTO_MS, MINIMO_MS, ultima, Date.now())
    for (const tn of omitidas) {
      porSubcuenta[tn.slug] = {
        omitida: true,
        motivo: 'Sin tiempo en esta pasada: va primera en la siguiente',
      }
    }
    for (const { item: tn, cuota } of atender) {
      const cfg = tn.cfg
      try {
        porSubcuenta[tn.slug] = await recordSyncRun(
          sb,
          {
            tenantId: tn.id,
            provider: 'stripe',
            job: 'stripe-payments',
            trigger: 'cron',
            secrets: [cfg.STRIPE_SECRET_KEY],
          },
          // Cada pasada refresca lo reciente y AVANZA el histórico desde el pago más antiguo del espejo
          // (varias ejecuciones hasta ponerse al día). Si Stripe tiene más de lo que cabe en una pasada,
          // eso es progreso, no avería: solo se declara fallo si la pasada queda cortada SIN avanzar.
          () =>
            syncStripePaymentsAlDia(sb, tn.id, cfg.STRIPE_SECRET_KEY!, cfg.STRIPE_ACCOUNT_ID, {
              deadline: Math.min(Date.now() + 30_000, cuota.deadlineMs),
            }),
          (r) => ({
            rowsWritten: r.written,
            failures:
              r.truncated && !r.progreso
                ? [
                    'La sincronización de Stripe quedó cortada sin avanzar el histórico: hay pagos antiguos sin registrar. Revisa los límites de uso de Stripe o ejecútala a mano.',
                  ]
                : [],
            detail: {
              pagos: r.written,
              devueltos: r.refunded,
              paginas: r.pages,
              truncado: r.truncated,
              historico_pendiente: r.truncated && r.progreso,
              frontera_antes: r.fronteraAntes,
              frontera_despues: r.fronteraDespues,
              fees_pendientes: r.feesPendientes,
            },
          })
        )
      } catch (e) {
        porSubcuenta[tn.slug] = {
          error: e instanceof Error ? e.message : 'Error al sincronizar',
          // Otra ejecución ya estaba en marcha: no es un fallo, es el candado funcionando.
          omitida: e instanceof SyncBusyError,
        }
        continue
      }
      // ABSORCIÓN de devoluciones de reserva hechas directamente en Stripe: si el espejo acaba de
      // ver refunded_amount > 0 sobre una reserva abierta, la app la registra (fila en refunds,
      // venta 'refunded', fuera de la bandeja de reservas). FUERA de recordSyncRun y con fallo
      // blando: una absorción caída no marca la pasada como avería ni tumba el sync del dinero
      // (el espejo ya es verdad; la siguiente pasada reintenta idempotente).
      try {
        const absorbed = await syncReservationRefunds(sb, tn.id)
        const resumen = porSubcuenta[tn.slug] as Record<string, unknown>
        resumen.reservas_devueltas_absorbidas = absorbed.absorbed
        resumen.reservas_para_revision = absorbed.flagged
      } catch (e) {
        ;(porSubcuenta[tn.slug] as Record<string, unknown>).aviso_reservas = `Devoluciones de reserva sin absorber: ${
          e instanceof Error ? e.message : 'error'
        }; se reintenta en la siguiente pasada.`
      }
    }
    return NextResponse.json({ ok: true, tenants: porSubcuenta })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error al sincronizar con Stripe'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
