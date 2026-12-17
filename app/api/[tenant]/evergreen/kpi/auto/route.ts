import { NextRequest, NextResponse } from 'next/server'
import { addDaysYmd, businessStartOfDay, parseYmd } from '@/lib/dates/business'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import type { KpiAutoMetrics } from '@/lib/kpi/auto'

export const runtime = 'nodejs'

// Métricas del KPI diario calculadas automáticamente desde la app para un
// usuario y una fecha (agendas atribuidas por setter_id/closer_id + ventas +
// cash collected del closer). Usa service role para no depender de RLS.
// GET /api/${tenant}/evergreen/kpi/auto?date=YYYY-MM-DD[&userId=...(solo líderes)]
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const date = req.nextUrl.searchParams.get('date')
    if (!date || !parseYmd(date)) {
      return NextResponse.json({ error: 'Falta date (YYYY-MM-DD)' }, { status: 400 })
    }

    const sb = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // Por defecto, el propio usuario. Un líder puede pedir el de otro.
    let targetId = t.userId
    const asked = req.nextUrl.searchParams.get('userId')
    if (asked && asked !== t.userId) {
      const role = t.role
      if (['admin', 'director', 'manager'].includes(role || '')) targetId = asked
    }

    // El día es el del negocio: `T00:00:00` sin zona se leía en UTC y el día de Madrid empieza 1-2 h antes.
    const start = businessStartOfDay(date)
    const end = businessStartOfDay(addDaysYmd(date, 1))
    if (!start || !end) return NextResponse.json({ error: 'Fecha no válida' }, { status: 400 })

    const SHOW = ['show', 'completed']

    const [setterAll, closerAll, salesRes, collRes] = await Promise.all([
      sb
        .from('appointments')
        .select('status')
        .eq('setter_id', targetId)
        .eq('tenant_id', t.tenantId)
        .gte('appointment_datetime', start.toISOString())
        .lt('appointment_datetime', end.toISOString()),
      sb
        .from('appointments')
        .select('status')
        .eq('closer_id', targetId)
        .eq('tenant_id', t.tenantId)
        .gte('appointment_datetime', start.toISOString())
        .lt('appointment_datetime', end.toISOString()),
      sb.from('sales').select('id').eq('closer_id', targetId).eq('tenant_id', t.tenantId).eq('sale_date', date),
      sb
        .from('collections')
        .select('gross_amount, sales!inner(closer_id)')
        .eq('sales.closer_id', targetId)
        .eq('tenant_id', t.tenantId)
        .gte('collected_at', start.toISOString())
        .lt('collected_at', end.toISOString()),
    ])

    // Un fallo de lectura no es «cero agendas/ventas/cash»: devolver 0 haría que el informe
    // automático del closer se guardara con cifras inventadas.
    const queryError = [setterAll, closerAll, salesRes, collRes].find((r) => r.error)?.error
    if (queryError) {
      return NextResponse.json({ error: `No se pudieron leer los KPI: ${queryError.message}` }, { status: 500 })
    }

    const setterAppts = setterAll.data ?? []
    const closerAppts = closerAll.data ?? []
    const metrics: KpiAutoMetrics = {
      setter_agendas: setterAppts.length,
      setter_shows: setterAppts.filter((a) => SHOW.includes(String(a.status))).length,
      closer_appointments: closerAppts.length,
      closer_shows: closerAppts.filter((a) => SHOW.includes(String(a.status))).length,
      closer_sales: (salesRes.data ?? []).length,
      closer_cash: (collRes.data ?? []).reduce(
        (s, c) => s + (Number((c as { gross_amount: number }).gross_amount) || 0),
        0
      ),
    }

    return NextResponse.json({ ok: true, date, userId: targetId, metrics })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
