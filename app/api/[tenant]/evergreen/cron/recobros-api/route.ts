import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { getTenantConfigWithFallback } from '@/lib/config'
import { apiActiva } from '@/lib/recovery/api'
import { sincronizarAgenciasApi } from '@/lib/recovery/api-servidor'
import { repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a consultar a las agencias de una subcuenta. */
const MINIMO_MS = 10_000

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
  const sb = clienteServicio()
  const { data: tenants, error: errTenants } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (errTenants) return NextResponse.json({ error: errTenants.message }, { status: 500 })

  const perTenant: Record<string, unknown> = {}
  // El tiempo se reparte solo entre las subcuentas con el canal API encendido, con un mínimo útil y
  // por turnos (ver lib/perf/presupuesto-cron): repartido entre TODAS, al crecer el número ninguna
  // llegaba a sincronizar.
  const preparadas = await Promise.all(
    (tenants || []).map(async (tn) => ({ ...tn, cfg: await getTenantConfigWithFallback(tn.id, true) }))
  )
  for (const tn of preparadas) {
    if (!apiActiva(tn.cfg)) {
      perTenant[tn.slug] = { omitida: true, motivo: 'Canal API de recobro apagado' }
    }
  }
  const conApi = preparadas.filter((tn) => apiActiva(tn.cfg))
  const { atender, omitidas } = repartirTurno(conApi, PRESUPUESTO_MS, MINIMO_MS, new Map(), Date.now())
  for (const tn of omitidas) {
    perTenant[tn.slug] = {
      omitida: true,
      motivo: 'Sin tiempo en esta pasada: va primera en la siguiente',
    }
  }
  for (const { item: tn, cuota } of atender) {
    try {
      perTenant[tn.slug] = await sincronizarAgenciasApi(sb, tn.id, null, cuota.deadlineMs)
    } catch (e) {
      perTenant[tn.slug] = { error: e instanceof Error ? e.message : 'Error al sincronizar por API' }
    }
  }
  return NextResponse.json({ ok: true, tenants: perTenant })
}
