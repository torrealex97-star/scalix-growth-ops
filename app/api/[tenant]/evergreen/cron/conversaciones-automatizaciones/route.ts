import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { configsDeSubcuentas } from '@/lib/config'
import { depsReales } from '@/lib/conversaciones/deps-reales'
import { procesarOutboxTenant, type ResultadoOutbox } from '@/lib/conversaciones/automatizaciones-bd'
import { partirPorClaves, registrarOmitidasPorTiempo } from '@/lib/integrations/sync-runs'
import { MOTIVO_SIN_TIEMPO, marcarOmitidas, repartirTurno } from '@/lib/perf/presupuesto-cron'

const CLAVES = ['GHL_API_TOKEN', 'GHL_LOCATION_ID']

export const runtime = 'nodejs'
export const maxDuration = 60

// Pasos con espera de las automatizaciones de conversaciones. Recorre todas las subcuentas activas; el tenant
// sale de la tabla `tenants`, nunca de una sesión. GET: SOLO Bearer CRON_SECRET.
// La cadencia es diaria (el repo limita los crons de Vercel a una pasada al día): las esperas cortas también se
// ejecutan de forma oportunista al recibir cualquier mensaje de la subcuenta.
const TIME_BUDGET_MS = 45_000
/** Con menos no da tiempo a procesar la cola de una subcuenta. */
const MINIMO_MS = 10_000

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = clienteServicio()
    const { data: tenants, error } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (error) throw new Error(error.message)
    const lista = (tenants ?? []) as { id: string; slug: string }[]
    const porSubcuenta: Record<string, ResultadoOutbox | { error: string } | { omitida: true; motivo: string }> = {}
    // El tiempo se reparte solo entre las subcuentas con GHL, con mínimo útil y por turnos (ver
    // lib/perf/presupuesto-cron): repartido entre TODAS, al crecer el número ninguna llegaba a procesar.
    const preparadas = await configsDeSubcuentas(lista)
    const { conClaves: conGhl, sinClaves } = partirPorClaves(preparadas, CLAVES)
    marcarOmitidas(porSubcuenta, sinClaves, 'GHL no está configurado en esta subcuenta')
    const { atender, omitidas } = repartirTurno(conGhl, TIME_BUDGET_MS, MINIMO_MS, new Map(), Date.now())
    marcarOmitidas(porSubcuenta, omitidas)
    await registrarOmitidasPorTiempo(sb, {
      provider: 'ghl',
      job: 'conversaciones-automatizaciones',
      omitidas,
      motivo: MOTIVO_SIN_TIEMPO,
    })
    for (const { item: tn, cuota } of atender) {
      try {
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
