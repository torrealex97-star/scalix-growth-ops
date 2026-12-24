import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'

import { gastoDelMes } from '@/lib/ads/gasto-mensual'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { businessYm } from '@/lib/dates/business'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Lleva a Finanzas el gasto de una campaña MANUAL (fichas C-04, C-09 y C-15). La base de datos solo deja escribir
// gastos a dirección, y así sigue: marketing y el manager no pueden tocar Gastos. Esta ruta apunta una única cosa, el gasto de una
// campaña que ya existe en ESTA subcuenta, y el importe sale de la campaña guardada, nunca de la petición.
// El cliente es service-role: `tenant_id` va explícito en todas las consultas.

// Con el manager (abajo), los mismos roles que pueden escribir campañas en la base de datos.
const ROLES = ['admin', 'director', 'marketing']
const esUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requirePantalla(tenant, '/marketing/adquisicion/campanas')
  if ('error' in t) return t.error
  const error = (msg: string, status: number) => NextResponse.json({ error: msg }, { status })
  // Manager de verdad, no un director recortado a `manager`: a ese la base de datos le niega los gastos de aquí.
  const esManager = t.role === 'manager' && t.rolGlobal === 'manager'
  if (!t.isSuperAdmin && !esManager && !ROLES.includes(t.role ?? ''))
    return error('Tu rol no puede apuntar gastos de campañas', 403)

  const body = (await req.json().catch(() => null)) as { campaignId?: unknown } | null
  if (!esUuid(body?.campaignId)) return error('Campaña no válida', 400)

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const falla = (ctx: string, e: { message: string }) => {
    console.error(`[campanas/gasto] ${ctx}:`, e.message)
    return error('No se pudo apuntar el gasto', 500)
  }

  const { data: campana, error: errCampana } = await sb
    .from('campaigns')
    .select('id, name, adspend, provider')
    .eq('tenant_id', t.tenantId)
    .eq('id', body.campaignId)
    .maybeSingle()
  if (errCampana) return falla('campaña', errCampana)
  if (!campana) return error('Campaña no encontrada', 404)
  // El gasto de Meta lo apunta su sincronización, con el dato real de cada mes.
  if (campana.provider === 'meta') return error('El gasto de esta campaña lo apunta la sincronización de Meta', 409)

  const period = businessYm()
  const autoSource = `campaign:${campana.id}`
  const { data: otros, error: errOtros } = await sb
    .from('expenses')
    .select('amount')
    .eq('tenant_id', t.tenantId)
    .eq('auto_source', autoSource)
    .neq('period', period)
  if (errOtros) return falla('meses anteriores', errOtros)

  const importe = gastoDelMes(
    Number(campana.adspend) || 0,
    (otros ?? []).map((g) => Number(g.amount) || 0)
  )
  if (importe === null) return error('El gasto acumulado es menor que lo ya apuntado en meses anteriores', 409)

  const { error: errGasto } = await sb.from('expenses').upsert(
    {
      tenant_id: t.tenantId,
      concept: `Ads - ${campana.name}`,
      category: 'publicidad',
      subcategory: 'ads',
      amount: importe,
      expense_date: `${period}-01`,
      auto_source: autoSource,
      period,
      status: 'pagado',
    },
    { onConflict: 'auto_source,period', ignoreDuplicates: false }
  )
  if (errGasto) return falla('apuntar', errGasto)
  return NextResponse.json({ ok: true, importe, period })
}
