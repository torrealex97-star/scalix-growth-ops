import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { registrarOmitidasPorTiempo } from '@/lib/integrations/sync-runs'
import { cliente } from '@/lib/recovery/servidor'
import { enviarInformesPendientes } from '@/lib/recovery/correo'
import { MOTIVO_SIN_TIEMPO, marcarOmitidas, repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a preparar y enviar los informes de una subcuenta. */
const MINIMO_MS = 8_000

// Cron semanal (Vercel Cron, lunes 09:00 UTC) + disparo manual con Bearer CRON_SECRET.
// Recorre las subcuentas activas y envía el informe de recobro a las agencias con canal correo que
// tengan casos revisados. Una subcuenta o una agencia que falla no impide las demás.
function isCronAuthorized(req: NextRequest): boolean {
  const auth = req.headers.get('authorization')
  return !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`
}

export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const sb = clienteServicio()
  const { data: tenants, error: errTenants } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (errTenants) return NextResponse.json({ error: errTenants.message }, { status: 500 })

  const perTenant: Record<string, unknown> = {}
  // El tiempo se reparte con un mínimo útil y por turnos (ver lib/perf/presupuesto-cron): repartido
  // entre TODAS las subcuentas activas, al crecer el número ninguna llegaba a enviar.
  const { atender, omitidas } = repartirTurno(tenants || [], PRESUPUESTO_MS, MINIMO_MS, new Map(), Date.now())
  marcarOmitidas(perTenant, omitidas)
  await registrarOmitidasPorTiempo(sb, {
    provider: 'resend',
    job: 'recobros-email',
    omitidas,
    motivo: MOTIVO_SIN_TIEMPO,
  })
  for (const { item: tn } of atender) {
    try {
      perTenant[tn.slug] = await enviarInformesPendientes(cliente(), tn.id)
    } catch (e) {
      perTenant[tn.slug] = { error: e instanceof Error ? e.message : 'Error al enviar los informes' }
    }
  }
  return NextResponse.json({ ok: true, tenants: perTenant })
}
