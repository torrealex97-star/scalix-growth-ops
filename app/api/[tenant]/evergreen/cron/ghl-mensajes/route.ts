import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { CLAVE_ESTADO_DM, cuentasPermitidas, sincronizarDmGhl } from '@/lib/conversaciones/sincronizar'
import { getTenantConfigWithFallback } from '@/lib/config'
import { cfgDesdeEnv } from '@/lib/ghl/conversaciones'
import { recordSyncRun, SyncBusyError } from '@/lib/integrations/sync-runs'
import { crearPresupuestoCron, cuotaAgotada } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Continúa a diario la importación de DM SOLO en las subcuentas que la activaron desde el botón: traer mensajes de
// leads a la base de datos no se hace por el mero hecho de tener GHL conectado.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const activadas = await sb.from('integration_settings').select('tenant_id').eq('key', CLAVE_ESTADO_DM)
    if (activadas.error) throw new Error(activadas.error.message)
    const ids = (activadas.data ?? []).map((f) => f.tenant_id as string)
    const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active').in('id', ids)
    if (error) throw new Error(error.message)

    const porSubcuenta: Record<string, unknown> = {}
    const presupuesto = crearPresupuestoCron(45_000, Date.now(), (tenants || []).length)
    let indice = -1
    for (const tn of tenants || []) {
      indice++
      const cuota = presupuesto.cuotas[indice]
      if (!cuota || cuotaAgotada(cuota.deadlineMs, Date.now())) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'Presupuesto del cron agotado: continúa mañana' }
        continue
      }
      const tc = await getTenantConfigWithFallback(tn.id, true)
      const cfg = cfgDesdeEnv({ GHL_API_TOKEN: tc.GHL_API_TOKEN, GHL_LOCATION_ID: tc.GHL_LOCATION_ID })
      if (!cfg) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'GHL no está configurado en esta subcuenta' }
        continue
      }
      const cuentas = cuentasPermitidas(tc.GHL_DM_CUENTAS)
      if (cuentas.size === 0) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'Faltan las cuentas de Instagram/TikTok en Integraciones' }
        continue
      }
      try {
        porSubcuenta[tn.slug] = await recordSyncRun(
          sb,
          { tenantId: tn.id, provider: 'ghl', job: 'ghl-mensajes', trigger: 'cron', secrets: [cfg.token] },
          () => sincronizarDmGhl(sb, tn.id, cfg, { cuentas, deadline: cuota.deadlineMs }),
          (x) => ({
            rowsWritten: x.mensajes,
            failures: [
              ...(x.fallidas > 0 ? [`${x.fallidas} conversaciones no se pudieron importar`] : []),
              ...(x.omitidas > 0 ? [`${x.omitidas} conversaciones se omiten tras varios intentos`] : []),
            ],
            detail: x,
          })
        )
      } catch (e) {
        porSubcuenta[tn.slug] = {
          error: e instanceof Error ? e.message : 'Error al importar',
          omitida: e instanceof SyncBusyError,
        }
      }
    }
    return NextResponse.json({ ok: true, tenants: porSubcuenta })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error al importar' }, { status: 500 })
  }
}
