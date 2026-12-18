import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getTenantConfigWithFallback } from '@/lib/config'
import { depsReales } from '@/lib/conversaciones/deps-reales'
import { procesarOutboxTenant, type ResultadoOutbox } from '@/lib/conversaciones/automatizaciones-bd'
import { crearPresupuestoCron, cuotaAgotada } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

// Pasos con espera de las automatizaciones de conversaciones. Recorre todas las subcuentas activas; el tenant
// sale de la tabla `tenants`, nunca de una sesión. GET: SOLO Bearer CRON_SECRET.
// La cadencia es diaria (el repo limita los crons de Vercel a una pasada al día): las esperas cortas también se
// ejecutan de forma oportunista al recibir cualquier mensaje de la subcuenta.
const TIME_BUDGET_MS = 45_000

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (error) throw new Error(error.message)
    const lista = (tenants ?? []) as { id: string; slug: string }[]
    const presupuesto = crearPresupuestoCron(TIME_BUDGET_MS, Date.now(), lista.length)
    const porSubcuenta: Record<string, ResultadoOutbox | { error: string } | { omitida: true; motivo: string }> = {}
    let indice = -1
    for (const tn of lista) {
      indice++
      const cuota = presupuesto.cuotas[indice]
      if (!cuota || cuotaAgotada(cuota.deadlineMs, Date.now())) {
        porSubcuenta[tn.slug] = { omitida: true, motivo: 'Presupuesto del cron agotado' }
        continue
      }
      try {
        const cfg = await getTenantConfigWithFallback(tn.id, true)
        if (!cfg.GHL_API_TOKEN?.trim() || !cfg.GHL_LOCATION_ID?.trim()) {
          porSubcuenta[tn.slug] = { omitida: true, motivo: 'GHL no está configurado en esta subcuenta' }
          continue
        }
        const deps = await depsReales(tn.id)
        porSubcuenta[tn.slug] = await procesarOutboxTenant(sb, tn.id, deps, {
          deadline: cuota.deadlineMs,
          limite: 25,
        })
      } catch (e) {
        porSubcuenta[tn.slug] = { error: e instanceof Error ? e.message : 'Error al procesar automatizaciones' }
      }
    }
    return NextResponse.json({ ok: true, tenants: porSubcuenta })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error al procesar automatizaciones' },
      { status: 500 }
    )
  }
}
