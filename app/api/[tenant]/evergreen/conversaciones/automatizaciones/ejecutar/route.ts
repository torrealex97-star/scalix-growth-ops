import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import { depsReales } from '@/lib/conversaciones/deps-reales'
import { procesarOutboxTenant } from '@/lib/conversaciones/automatizaciones-bd'
import { getTenantConfigWithFallback } from '@/lib/config'

export const runtime = 'nodejs'
export const maxDuration = 30

const permitido = (rol: string) => (ROLES_IA as readonly string[]).includes(rol)

// Procesa a mano los pasos con espera que ya tocan en ESTA subcuenta (mismo trabajo que el cron, acotado a 15 s).
// Útil para probar una automatización recién creada sin esperar a la pasada diaria.
export async function POST(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  if (!sesion.isSuperAdmin && !permitido(sesion.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cfg = await getTenantConfigWithFallback(sesion.tenantId, true)
  if (!cfg.GHL_API_TOKEN?.trim() || !cfg.GHL_LOCATION_ID?.trim())
    return NextResponse.json(
      { error: 'GHL no está configurado en esta subcuenta: no se puede enviar' },
      { status: 409 }
    )
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const deps = await depsReales(sesion.tenantId)
  const r = await procesarOutboxTenant(sb, sesion.tenantId, deps, {
    deadline: Date.now() + 15_000,
    limite: 10,
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 500 })
  return NextResponse.json(r)
}
