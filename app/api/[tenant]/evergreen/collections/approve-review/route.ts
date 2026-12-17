import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { generateCommissionsForCollection } from '@/lib/commissions/generate'
import type { Collection, Sale } from '@/lib/types/database'

export const runtime = 'nodejs'

// Aprueba manualmente un cobro que quedó en revisión (cuota 2+ de un plan personalizado):
// lo marca elegible y genera sus comisiones reales. Solo admin/director/cobros, igual que
// payments/mark (el equipo de cobros es quien controla este pipeline).
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const { collectionId } = await req.json()
    if (!collectionId) {
      return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role
    if (!['admin', 'director', 'cobros'].includes(role || '')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const { data: coll, error: collErr } = await sb
      .from('collections')
      .select('*')
      .eq('id', collectionId)
      .eq('tenant_id', t.tenantId)
      .single()
    if (collErr || !coll) return NextResponse.json({ error: 'Cobro no encontrado' }, { status: 404 })
    // Se aprueba lo que está en revisión Y lo que no es elegible sin estar en revisión (el limbo false/false que deja
    // una importación o una carga manual: el control `cobro_sin_comision_visible` de Salud del dato lo señala).
    if (coll.is_eligible_for_commission && !coll.needs_commission_review) {
      return NextResponse.json({ error: 'Este cobro ya es elegible para comisión' }, { status: 400 })
    }
    if (coll.status !== 'collected') {
      return NextResponse.json({ error: 'Solo se aprueban cobros ya cobrados' }, { status: 400 })
    }
    // Solo el cash realmente cobrado puede comisionar: una devolución o una disputa deja el cobro
    // fuera del ledger aunque alguien lo hubiera dejado en la cola de revisión.
    if (coll.status !== 'collected') {
      return NextResponse.json(
        { error: `Solo se puede aprobar un cobro cobrado (estado actual: ${coll.status})` },
        { status: 400 }
      )
    }

    // La venta se lee ANTES de tocar el cobro: si esta lectura falla, no se ha mutado nada
    // todavía y el cobro sigue 'needs_commission_review' — se puede reintentar sin más.
    const { data: sale, error: saleErr } = await sb
      .from('sales')
      .select('id, setter_id, closer_id, affiliate_id, affiliate_commission_percent')
      .eq('id', coll.sale_id)
      .eq('tenant_id', t.tenantId)
      .single()
    if (saleErr || !sale)
      return NextResponse.json({ error: `No se pudo leer la venta del cobro: ${saleErr?.message}` }, { status: 500 })

    const now = new Date().toISOString()
    const { data: updated, error: updErr } = await sb
      .from('collections')
      .update({ is_eligible_for_commission: true, eligible_at: now, needs_commission_review: false })
      .eq('id', collectionId)
      .eq('tenant_id', t.tenantId)
      .select()
      .single()
    if (updErr || !updated)
      return NextResponse.json({ error: `No se pudo aprobar el cobro: ${updErr?.message}` }, { status: 500 })

    // A partir de aquí el flag YA está limpio en BD. Si generar la comisión falla, no dejamos el
    // cobro "aprobado sin comisión" e irrecuperable (el guard de arriba responde 400 a cualquier
    // reintento porque ya no está en revisión): se revierte al estado de revisión para que el
    // equipo pueda reintentarlo, y se informa del fallo real en vez de un ok:true falso.
    let commissionsGenerated = 0
    try {
      commissionsGenerated = await generateCommissionsForCollection(sb, t.tenantId, updated as Collection, sale as Sale)
    } catch (genErr) {
      const { error: revertErr } = await sb
        .from('collections')
        // Siempre a la cola de revisión (aunque viniera de false/false): visible y reintentable, nunca en el limbo.
        .update({ is_eligible_for_commission: false, eligible_at: null, needs_commission_review: true })
        .eq('id', collectionId)
        .eq('tenant_id', t.tenantId)
      const motivo = genErr instanceof Error ? genErr.message : String(genErr)
      if (revertErr) {
        return NextResponse.json(
          {
            error: `No se pudo generar la comisión (${motivo}) y tampoco se pudo revertir la aprobación (${revertErr.message}). El cobro quedó aprobado SIN comisión — revisar a mano.`,
          },
          { status: 500 }
        )
      }
      return NextResponse.json(
        { error: `No se pudo generar la comisión: ${motivo}. El cobro volvió a la cola de revisión.` },
        { status: 500 }
      )
    }

    const { error: auditErr } = await sb.from('audit_logs').insert({
      tenant_id: t.tenantId,
      actor_user_id: t.userId,
      entity_type: 'collection',
      entity_id: collectionId,
      action: 'approve_commission_review',
      old_values: {
        needs_commission_review: coll.needs_commission_review,
        is_eligible_for_commission: coll.is_eligible_for_commission,
      },
      new_values: { needs_commission_review: false, is_eligible_for_commission: true },
    })
    if (auditErr) {
      return NextResponse.json(
        { error: `Comisión generada pero no se pudo registrar la auditoría: ${auditErr.message}` },
        { status: 500 }
      )
    }

    return NextResponse.json({ ok: true, commissionsGenerated })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
