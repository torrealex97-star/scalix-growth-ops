import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { PERMISSIONS, type AppRole } from '@/lib/auth/permissions'
import { esVentaAjena } from '@/lib/collaborators/scope'
import { requireTenant } from '@/lib/auth/requireTenant'
import { pareceRevision, textoRevision } from '@/lib/payments/revision-cobro'

export const runtime = 'nodejs'

function serviceClient() {
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

// Seguimiento (notas) del pipeline de pagos: historial append-only por venta, para anotar
// llamadas de cobro, promesas de pago, acuerdos... Solo añade notas quien gestiona los cobros
// (`canManagePayments`, igual que la RLS); no se editan ni se borran una vez creadas.

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  try {
    const { tenant, id: saleId } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const sb = serviceClient()
    const { data: sale, error: saleErr } = await sb
      .from('sales')
      .select('id, contact_id, setter_id, closer_id')
      .eq('id', saleId)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (saleErr) return NextResponse.json({ error: `No se pudo leer la venta: ${saleErr.message}` }, { status: 500 })
    if (!sale || (await esVentaAjena(sb, t, sale)))
      return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 })

    const { data, error } = await sb
      .from('payment_follow_ups')
      .select('id, note, created_at, created_by, users(full_name)')
      .eq('sale_id', saleId)
      .eq('tenant_id', t.tenantId)
      .order('created_at', { ascending: false })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const notes = (data || []).map((r) => ({
      id: r.id,
      note: r.note,
      created_at: r.created_at,
      author: (r.users as { full_name?: string } | null)?.full_name || 'Alguien',
    }))
    return NextResponse.json({ notes })
  } catch (err) {
    console.error('[api/sales/id/follow-ups GET]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  try {
    const { tenant, id: saleId } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    if (!t.isSuperAdmin && !PERMISSIONS.canManagePayments(t.role as AppRole)) {
      return NextResponse.json(
        { error: 'Solo quien gestiona los cobros puede añadir notas de cobro.' },
        { status: 403 }
      )
    }

    const { note, revision } = await req.json()
    let texto = typeof note === 'string' ? note.trim() : ''
    if (revision !== undefined) {
      const r = textoRevision(String(revision), texto)
      if (!r) return NextResponse.json({ error: 'Elige qué ha pasado' }, { status: 400 })
      texto = r
    } else if (pareceRevision(texto)) {
      return NextResponse.json({ error: 'Para revisar un impago usa «¿Qué ha pasado?» en Morosidad.' }, { status: 400 })
    }
    if (!texto) return NextResponse.json({ error: 'La nota no puede estar vacía' }, { status: 400 })

    const sb = serviceClient()
    const { data: sale, error: saleErr } = await sb
      .from('sales')
      .select('id')
      .eq('id', saleId)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (saleErr) return NextResponse.json({ error: `No se pudo leer la venta: ${saleErr.message}` }, { status: 500 })
    if (!sale) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 })

    // tenant_id es NOT NULL desde la conversión multi-tenant (20260911150000) pero no tiene
    // DEFAULT — sin este campo el insert fallaba siempre con una violación NOT NULL.
    const { data, error } = await sb
      .from('payment_follow_ups')
      .insert({ tenant_id: t.tenantId, sale_id: saleId, note: texto, created_by: t.userId })
      .select('id, note, created_at')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    return NextResponse.json({ ok: true, followUp: data })
  } catch (err) {
    console.error('[api/sales/id/follow-ups POST]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
