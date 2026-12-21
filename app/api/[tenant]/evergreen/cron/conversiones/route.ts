import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ejecutarBarrido, type ResumenBarrido } from '@/lib/conversiones/barrido'

export const runtime = 'nodejs'
export const maxDuration = 60

// Barrido de conversiones: envía a las plataformas de anuncios (Meta, TikTok, Google Ads) los hechos del negocio que
// aún no se han enviado. Idempotente (tabla conversion_envios) y apagado por defecto: una subcuenta sin
// CONVERSIONES_ACTIVAS no envía nada y su pasada termina al instante.
//
// Dos superficies con alcances DELIBERADAMENTE distintos (mismo patrón que cron/analyze-calls):
//   GET  → proceso de plataforma (Vercel Cron). SOLO Bearer CRON_SECRET. Recorre todas las subcuentas activas.
//   POST → disparo manual desde la UI. Sesión + requireTenant(slug de la URL). Ejecuta ÚNICAMENTE esa subcuenta.
const TIEMPO_TOTAL_MS = 50_000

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

  const fin = Date.now() + TIEMPO_TOTAL_MS
  const porSubcuenta: Record<string, ResumenBarrido | { error: string }> = {}
  for (const t of tenants ?? []) {
    try {
      porSubcuenta[t.slug] = await ejecutarBarrido({
        sb,
        tenantId: t.id,
        tiempoMaxMs: Math.max(5_000, fin - Date.now()),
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
    const resumen = await ejecutarBarrido({
      sb: serviceClient(),
      tenantId: session.tenantId,
      tiempoMaxMs: TIEMPO_TOTAL_MS,
    })
    return NextResponse.json({ ok: true, ...resumen })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error en el barrido de conversiones' },
      { status: 500 }
    )
  }
}
