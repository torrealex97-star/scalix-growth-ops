import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getTenantConfigWithFallback } from '@/lib/config'
import { apiActiva } from '@/lib/recovery/api'
import { sincronizarAgenciasApi } from '@/lib/recovery/api-servidor'
import { crearPresupuestoCron, cuotaAgotada } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Cron diario (Vercel Cron, 08:15 UTC) + disparo manual con Bearer CRON_SECRET.
// Sincroniza el estado de los casos abiertos de cada agencia con canal API. Solo actúa en
// subcuentas con RECOBROS_API_ACTIVA encendido; una subcuenta o una agencia que falla no impide
// las demás y un corte de presupuesto se declara para que continúe la pasada siguiente.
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
      const cfg = await getTenantConfigWithFallback(tn.id, true)
      if (!apiActiva(cfg)) {
        perTenant[tn.slug] = { omitida: true, motivo: 'Canal API de recobro apagado' }
        continue
      }
      perTenant[tn.slug] = await sincronizarAgenciasApi(sb, tn.id, null, cuota.deadlineMs)
    } catch (e) {
      perTenant[tn.slug] = { error: e instanceof Error ? e.message : 'Error al sincronizar por API' }
    }
  }
  return NextResponse.json({ ok: true, tenants: perTenant })
}
