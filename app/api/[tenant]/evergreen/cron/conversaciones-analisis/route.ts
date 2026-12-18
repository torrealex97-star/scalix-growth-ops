import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { analizarConversacionesTenant, type ResultadoAnalisisTenant } from '@/lib/conversaciones/analisis-bd'
import { crearPresupuestoCron, cuotaAgotada } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Análisis diario de conversaciones reales (IG/TikTok/GHL): quién es perfil, quién agenda y por qué, y qué setter
// humano la atendió. NO depende de que el agente de IA esté encendido.
//   GET  → Vercel Cron / proceso de plataforma. SOLO Bearer CRON_SECRET. Recorre todas las subcuentas activas.
//   POST → disparo manual desde la pantalla (sesión + requireTenant + admin/director): ejecuta SOLO esta subcuenta.
const TIME_BUDGET_MS = 45_000

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function analizarSubcuenta(
  sb: SupabaseClient,
  tenantId: string,
  deadline: number
): Promise<ResultadoAnalisisTenant> {
  return analizarConversacionesTenant(sb, tenantId, { deadline })
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = serviceClient()
    const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (error) throw new Error(error.message)
    const lista = (tenants ?? []) as { id: string; slug: string }[]
    const presupuesto = crearPresupuestoCron(TIME_BUDGET_MS, Date.now(), lista.length)
    const porSubcuenta: Record<
      string,
      ResultadoAnalisisTenant | { omitida: true; motivo: string } | { error: string }
    > = {}
    for (let i = 0; i < lista.length; i++) {
      const tn = lista[i]
      const cuota = presupuesto.cuotas[i]
      if (!cuota || cuotaAgotada(cuota.deadlineMs, Date.now())) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'Presupuesto del cron agotado: continúa en la próxima pasada' }
        continue
      }
      try {
        porSubcuenta[tn.slug] = await analizarSubcuenta(sb, tn.id, cuota.deadlineMs)
      } catch (e) {
        porSubcuenta[tn.slug] = { error: e instanceof Error ? e.message : 'Error al analizar conversaciones' }
      }
    }
    return NextResponse.json({ ok: true, tenants: porSubcuenta })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error al analizar conversaciones' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_IA as readonly string[]).includes(rol))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  try {
    const r = await analizarSubcuenta(serviceClient(), sesion.tenantId, Date.now() + TIME_BUDGET_MS)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error al analizar conversaciones' },
      { status: 500 }
    )
  }
}
