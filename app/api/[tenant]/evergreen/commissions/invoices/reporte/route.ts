import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { leerInformeCaller, mesFacturacionValido } from '@/lib/cold-calling/facturacion'

export const runtime = 'nodejs'

// CC-5 — INFORME POR CALLER DEL PERIODO (llamadas, seguimientos y ventas).
// Cada persona puede leer el suyo; admin/director puede consultar el de una cold caller de su
// subcuenta. Si algo falla se devuelve error (nunca un informe con ceros inventados).
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await requireTenant(tenant)
    if ('error' in auth) return auth.error

    const url = new URL(req.url)
    const period = url.searchParams.get('period')
    if (!mesFacturacionValido(period)) {
      return NextResponse.json({ error: 'Mes no válido para el informe' }, { status: 400 })
    }
    const objetivo = url.searchParams.get('userId') || auth.userId
    const esAdmin = auth.role === 'admin' || auth.role === 'director' || auth.isSuperAdmin
    if (objetivo !== auth.userId && !esAdmin) {
      return NextResponse.json({ error: 'No puedes ver el informe de otra persona' }, { status: 403 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { data: miembro, error: miembroErr } = await sb
      .from('tenant_members')
      .select('user_id')
      .eq('tenant_id', auth.tenantId)
      .eq('user_id', objetivo)
      .maybeSingle()
    if (miembroErr) {
      return NextResponse.json({ error: `No se pudo comprobar la persona: ${miembroErr.message}` }, { status: 500 })
    }
    if (!miembro) return NextResponse.json({ error: 'Persona no encontrada en la subcuenta' }, { status: 404 })

    const { data: persona, error: personaErr } = await sb
      .from('users')
      .select('roles(key)')
      .eq('id', objetivo)
      .maybeSingle()
    if (personaErr) {
      return NextResponse.json(
        { error: `No se pudo leer el rol de la persona: ${personaErr.message}` },
        { status: 500 }
      )
    }
    const rolCrudo = (persona as { roles?: { key?: string } | { key?: string }[] | null } | null)?.roles
    const rolClave = (Array.isArray(rolCrudo) ? rolCrudo[0]?.key : rolCrudo?.key) ?? null
    if (rolClave !== 'cold_caller') {
      return NextResponse.json({ error: 'El informe solo existe para cold callers' }, { status: 400 })
    }

    const informe = await leerInformeCaller(sb, auth.tenantId, objetivo, period)
    return NextResponse.json({ ok: true, informe })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Error interno' }, { status: 500 })
  }
}
