import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { CLAVE_ESTADO_DM, cuentasPermitidas, sincronizarDmGhl } from '@/lib/conversaciones/sincronizar'
import { getTenantConfigWithFallback } from '@/lib/config'
import { cfgDesdeEnv } from '@/lib/ghl/conversaciones'
import { recordSyncRun, SyncBusyError, ultimasEjecuciones } from '@/lib/integrations/sync-runs'
import { cuantasCaben, repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a importar los mensajes pendientes de una subcuenta. */
const MINIMO_MS = 12_000

// Continúa a diario la importación de DM SOLO en las subcuentas que la activaron desde el botón: traer mensajes de
// leads a la base de datos no se hace por el mero hecho de tener GHL conectado.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = clienteServicio()
    const activadas = await sb.from('integration_settings').select('tenant_id').eq('key', CLAVE_ESTADO_DM)
    if (activadas.error) throw new Error(activadas.error.message)
    const ids = (activadas.data ?? []).map((f) => f.tenant_id as string)
    const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active').in('id', ids)
    if (error) throw new Error(error.message)

    const porSubcuenta: Record<string, unknown> = {}
    // El tiempo se reparte solo entre las subcuentas listas para importar, con un mínimo útil y por
    // turnos (ver lib/perf/presupuesto-cron): repartido entre TODAS las activas, al crecer el número
    // ninguna llegaba a importar.
    const preparadas = await Promise.all(
      (tenants || []).map(async (tn) => {
        const tc = await getTenantConfigWithFallback(tn.id, true)
        return {
          ...tn,
          cfg: cfgDesdeEnv({ GHL_API_TOKEN: tc.GHL_API_TOKEN, GHL_LOCATION_ID: tc.GHL_LOCATION_ID }),
          cuentas: cuentasPermitidas(tc.GHL_DM_CUENTAS),
        }
      })
    )
    for (const tn of preparadas) {
      if (!tn.cfg) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'GHL no está configurado en esta subcuenta' }
      } else if (tn.cuentas.size === 0) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'Faltan las cuentas de Instagram/TikTok en Integraciones' }
      }
    }
    const listas = preparadas.filter((tn) => tn.cfg && tn.cuentas.size > 0)
    const ultima =
      cuantasCaben(PRESUPUESTO_MS, MINIMO_MS, listas.length) < listas.length
        ? await ultimasEjecuciones(sb, 'ghl-mensajes')
        : new Map<string, string>()
    const { atender, omitidas } = repartirTurno(listas, PRESUPUESTO_MS, MINIMO_MS, ultima, Date.now())
    for (const tn of omitidas) {
      porSubcuenta[tn.slug] = { omitida: true, motivo: 'Sin tiempo en esta pasada: va primera en la siguiente' }
    }
    for (const { item: tn, cuota } of atender) {
      const { cfg, cuentas } = tn
      if (!cfg) continue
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
