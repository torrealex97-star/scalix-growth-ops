import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteServicio } from '@/lib/supabase/servicio'
import { registrarOmitidasPorTiempo } from '@/lib/integrations/sync-runs'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { analizarConversacionesTenant, type ResultadoAnalisisTenant } from '@/lib/conversaciones/analisis-bd'
import { MOTIVO_SIN_TIEMPO, marcarOmitidas, repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Análisis diario de conversaciones reales (IG/TikTok/GHL): quién es perfil, quién agenda y por qué, y qué setter
// humano la atendió. NO depende de que el agente de IA esté encendido.
//   GET  → Vercel Cron / proceso de plataforma. SOLO Bearer CRON_SECRET. Recorre todas las subcuentas activas.
//   POST → disparo manual desde la pantalla (sesión + requireTenant + admin/director): ejecuta SOLO esta subcuenta.
const TIME_BUDGET_MS = 45_000
/** Con menos no da tiempo a analizar las conversaciones de una subcuenta. */
const MINIMO_MS = 12_000

function serviceClient() {
  return clienteServicio()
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
    // El tiempo se reparte con un mínimo útil y por turnos (ver lib/perf/presupuesto-cron): repartido
    // entre TODAS las subcuentas activas, al crecer el número ninguna llegaba a analizarse.
    const { atender, omitidas } = repartirTurno(lista, TIME_BUDGET_MS, MINIMO_MS, new Map(), Date.now())
    const porSubcuenta: Record<
      string,
      ResultadoAnalisisTenant | { omitida: true; motivo: string } | { error: string }
    > = {}
    marcarOmitidas(porSubcuenta, omitidas)
    await registrarOmitidasPorTiempo(sb, {
      provider: 'ia',
      job: 'conversaciones-analisis',
      omitidas,
      motivo: MOTIVO_SIN_TIEMPO,
    })
    for (const { item: tn, cuota } of atender) {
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
