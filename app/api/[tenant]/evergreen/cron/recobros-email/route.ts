import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { cliente } from '@/lib/recovery/servidor'
import { enviarInformesPendientes } from '@/lib/recovery/correo'
import { crearPresupuestoCron, cuotaAgotada } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Cron semanal (Vercel Cron, lunes 09:00 UTC) + disparo manual con Bearer CRON_SECRET.
// Recorre las subcuentas activas y envía el informe de recobro a las agencias con canal correo que
// tengan casos revisados. Una subcuenta o una agencia que falla no impide las demás.
function isCronAuthorized(req: NextRequest): boolean {
  const auth = req.headers.get('authorization')
  return !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`
}

export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: tenants, error: errTenants } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (errTenants) return NextResponse.json({ error: errTenants.message }, { status: 500 })

  const perTenant: Record<string, unknown> = {}
  const presupuesto = crearPresupuestoCron(45_000, Date.now(), (tenants || []).length)
  let indice = -1
  for (const tn of tenants || []) {
    indice++
    const cuota = presupuesto.cuotas[indice]
    if (!cuota || cuotaAgotada(cuota.deadlineMs, Date.now())) {
      perTenant[tn.slug] = {
        omitida: true,
        motivo: 'Presupuesto global del cron agotado: la siguiente pasada continúa',
      }
      continue
    }
    try {
      perTenant[tn.slug] = await enviarInformesPendientes(cliente(), tn.id)
    } catch (e) {
      perTenant[tn.slug] = { error: e instanceof Error ? e.message : 'Error al enviar los informes' }
    }
  }
  return NextResponse.json({ ok: true, tenants: perTenant })
}
