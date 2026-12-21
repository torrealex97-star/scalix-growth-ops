import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ejecutarSincronizacionAudiencias, type ResumenAudiencias } from '@/lib/audiencias/sincronizar'

export const runtime = 'nodejs'
export const maxDuration = 60

// Sincronización de audiencias personalizadas (Meta, Google Ads): altas y bajas de cada lista según el segmento de hoy.
// Idempotente (tabla audiencia_miembros) y apagada por defecto: sin AUDIENCIAS_ACTIVAS y sin destinos explícitos
// no toca ninguna audiencia.
//
// Dos superficies con alcances DELIBERADAMENTE distintos (mismo patrón que cron/analyze-calls):
//   GET  → proceso de plataforma (Vercel Cron). SOLO Bearer CRON_SECRET. Recorre todas las subcuentas activas.
//   POST → disparo manual desde la UI. Sesión + requireTenant(slug de la URL). Ejecuta ÚNICAMENTE esa subcuenta.

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const sb = serviceClient()
  const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const porSubcuenta: Record<string, ResumenAudiencias | { error: string }> = {}
  for (const t of tenants ?? []) {
    try {
      porSubcuenta[t.slug] = await ejecutarSincronizacionAudiencias({
        sb,
        tenantId: t.id,
      })
    } catch (e) {
      // Un fallo en una subcuenta no aborta las demás, pero sí consta.
      porSubcuenta[t.slug] = { error: e instanceof Error ? e.message : String(e) }
    }
  }
  return NextResponse.json({ ok: true, tenants: porSubcuenta })
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requireTenant(tenant)
  if ('error' in session) return session.error
  if (!session.isSuperAdmin && session.role !== 'admin' && session.role !== 'director') {
    return NextResponse.json({ error: 'Requiere rol de admin o director' }, { status: 403 })
  }
  // El tenant NUNCA sale del body; la respuesta solo habla de esta subcuenta.
  try {
    const resumen = await ejecutarSincronizacionAudiencias({
      sb: serviceClient(),
      tenantId: session.tenantId,
    })
    return NextResponse.json({ ok: true, ...resumen })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error en la sincronización de audiencias' },
      { status: 500 }
    )
  }
}
