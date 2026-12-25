import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { auditarTracking } from '@/lib/tracking/auditoria'
import type { AuditAtribucion, AuditCita } from '@/lib/tracking/auditoria'
import { leerTodas } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 30

const DIAS = 60

// Auditoría de tracking (solo lectura): citas pasadas sin estado y UTMs con marcadores sin rellenar. Ventana acotada
// y columnas mínimas (docs/FREE_TIER_OPERATIONS.md). No toca datos.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requireTenant(tenant)
  if ('error' in session) return session.error
  if (!session.isSuperAdmin && !['admin', 'director'].includes(session.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const t = session.tenantId
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - DIAS * 86400000).toISOString()
    const [citas, atribuciones] = await Promise.all([
      leerTodas(() =>
        sb
          .from('appointments')
          .select('id,contact_id,appointment_datetime,status,utm_source,utm_medium,utm_campaign,utm_content,utm_term')
          .eq('tenant_id', t)
          .gte('appointment_datetime', desde)
          .lte('appointment_datetime', ahora.toISOString())
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('contact_attributions')
          .select('id,contact_id,utm_source,utm_medium,utm_campaign,utm_content,utm_term')
          .eq('tenant_id', t)
          .gte('created_at', desde)
          .order('id')
      ),
    ])
    const error = [citas, atribuciones].find((r) => r.error)?.error
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const hallazgos = auditarTracking({
      ahora: ahora.toISOString(),
      citas: (citas.data ?? []) as AuditCita[],
      atribuciones: (atribuciones.data ?? []) as AuditAtribucion[],
    })
    return NextResponse.json({ ok: hallazgos.length === 0, truncado: false, total: hallazgos.length, hallazgos })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo auditar' }, { status: 500 })
  }
}
