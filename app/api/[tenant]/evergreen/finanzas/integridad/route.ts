import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { cargarAuditoria } from '@/lib/finance/integrityLoad'

export const runtime = 'nodejs'
export const maxDuration = 45

// Auditoría de integridad app↔Stripe (solo lectura). Mide primero y corrige después: devuelve hallazgos,
// no toca datos. Ventana acotada y columnas mínimas (docs/FREE_TIER_OPERATIONS.md).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requireTenant(tenant)
  if ('error' in session) return session.error
  if (!session.isSuperAdmin && !['admin', 'director'].includes(session.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { hallazgos, truncado, avisos } = await cargarAuditoria(sb, session.tenantId)
    return NextResponse.json({ ok: hallazgos.length === 0, truncado, avisos, total: hallazgos.length, hallazgos })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo auditar' }, { status: 500 })
  }
}
