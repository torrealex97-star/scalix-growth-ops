import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_GESTION } from '@/lib/conversaciones/acciones'
import { cuentasPermitidas, sincronizarDmGhl } from '@/lib/conversaciones/sincronizar'
import { getTenantConfigWithFallback } from '@/lib/config'
import { cfgDesdeEnv } from '@/lib/ghl/conversaciones'
import { recordSyncRun, SyncBusyError } from '@/lib/integrations/sync-runs'

export const runtime = 'nodejs'
export const maxDuration = 60

// Importa los DM de Instagram y TikTok desde GHL. Cada pulsación avanza el barrido; la primera lo activa para el cron.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_GESTION as readonly string[]).includes(rol))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const tc = await getTenantConfigWithFallback(sesion.tenantId, true)
  const cfg = cfgDesdeEnv({ GHL_API_TOKEN: tc.GHL_API_TOKEN, GHL_LOCATION_ID: tc.GHL_LOCATION_ID })
  if (!cfg) return NextResponse.json({ error: 'Conecta GHL en Integraciones antes de importar' }, { status: 400 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  try {
    const r = await recordSyncRun(
      sb,
      {
        tenantId: sesion.tenantId,
        provider: 'ghl',
        job: 'ghl-mensajes',
        trigger: 'manual',
        secrets: [cfg.token],
      },
      () =>
        sincronizarDmGhl(sb, sesion.tenantId, cfg, {
          cuentas: cuentasPermitidas(tc.GHL_DM_CUENTAS),
          deadline: Date.now() + 45_000,
        }),
      (x) => ({
        rowsWritten: x.mensajes,
        failures: [
          ...(x.fallidas > 0 ? [`${x.fallidas} conversaciones no se pudieron importar`] : []),
          ...(x.omitidas > 0 ? [`${x.omitidas} conversaciones se omiten tras varios intentos`] : []),
        ],
        detail: x,
      })
    )
    return NextResponse.json(r)
  } catch (e) {
    const ocupada = e instanceof SyncBusyError
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo importar' },
      { status: ocupada ? 409 : 502 }
    )
  }
}
