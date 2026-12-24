import { TOLERANCIA_CUOTA_EUR } from '@/lib/sales/cuotas-cubiertas'
import { estaPagada, leerEstadoDeCuotas } from '@/lib/sales/cuotas-servidor'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import {
  generateCommissionsForCollection,
  reconcileSaleCommissions,
  saleNeedsCommissionReview,
} from '@/lib/commissions/generate'
import type { Collection, Sale } from '@/lib/types/database'

export const runtime = 'nodejs'

// Marca una cuota como pagada / morosa / normal. Solo admin/director/cobros.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const { installmentId, action } = await req.json()
    if (!installmentId || !['paid', 'delinquent', 'unflag'].includes(action)) {
      return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role
    if (!['admin', 'director', 'cobros'].includes(role || '')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const { data: inst, error: instErr } = await sb
      .from('sale_expected_installments')
      .select('*')
      .eq('id', installmentId)
      .eq('tenant_id', t.tenantId)
      .single()
    if (instErr) return NextResponse.json({ error: `No se pudo leer la cuota: ${instErr.message}` }, { status: 500 })
    if (!inst) return NextResponse.json({ error: 'Cuota no encontrada' }, { status: 404 })

    if (action === 'paid') {
      // Idempotencia: si la cuota ya está cobrada o ya tiene un cobro asociado (no revertido),
      // NO creamos otro. Evita el doble cobro por doble clic / doble submit (bug de cobros
      // duplicados: la misma cuota generaba 2 collections + 2 comisiones idénticas).
      const { data: existingColl, error: existingCollErr } = await sb
        .from('collections')
        .select('id, status')
        .eq('expected_installment_id', installmentId)
        .eq('tenant_id', t.tenantId)
        .neq('status', 'reversed')
        .limit(1)
      // Un fallo leyendo el cobro existente NO es «no hay cobro»: sin este guard se insertaba un
      // segundo cobro (y sus comisiones) por un doble clic o un reintento de red.
      if (existingCollErr)
        return NextResponse.json(
          { error: `No se pudo comprobar si la cuota ya tiene un cobro: ${existingCollErr.message}` },
          { status: 500 }
        )
      const cobroExistente = existingColl?.[0] ?? null
      // 'disputed' no es cash confirmado (docs/MONEY.md D5, igual que lib/canonical/cash.ts:
      // esCobrado = status === 'collected'). No se duplica el cobro, pero TAMPOCO se marca la
      // cuota como cobrada mientras el dinero está en el aire — antes se pintaba en verde.
      if (cobroExistente?.status === 'disputed') {
        return NextResponse.json({
          ok: true,
          status: inst.status,
          already: true,
          disputed: true,
          commissionsGenerated: 0,
        })
      }
      if (inst.status === 'collected' || cobroExistente?.status === 'collected') {
        // Asegura que la cuota queda marcada como cobrada, pero sin duplicar el cobro.
        if (inst.status !== 'collected') {
          const { error: syncErr } = await sb
            .from('sale_expected_installments')
            .update({ status: 'collected', flagged_delinquent: false })
            .eq('id', installmentId)
            .eq('tenant_id', t.tenantId)
          if (syncErr) {
            return NextResponse.json(
              { error: 'El cobro ya existe pero la cuota no se pudo sincronizar', detail: syncErr.message },
              { status: 500 }
            )
          }
        }
        // Reparación idempotente: si una pasada anterior insertó el cobro pero falló al generar
        // las comisiones, el reintento las reconstruye en vez de responder «already» con cero.
        try {
          await reconcileSaleCommissions(sb, t.tenantId, inst.sale_id)
        } catch (reconErr) {
          return NextResponse.json(
            {
              error: `El cobro ya existe pero no se pudieron reconciliar sus comisiones: ${
                reconErr instanceof Error ? reconErr.message : String(reconErr)
              }`,
            },
            { status: 500 }
          )
        }
        return NextResponse.json({ ok: true, status: 'collected', already: true, commissionsGenerated: 0 })
      }

      // Cuota de monitorización (p.ej. alumno→Sequra): NO es cash nuestro.
      // Solo marcamos que el alumno pagó a la financiera; sin collection ni comisión.
      if (inst.is_monitoring) {
        const { error: monErr } = await sb
          .from('sale_expected_installments')
          .update({ status: 'collected', flagged_delinquent: false })
          .eq('id', installmentId)
          .eq('tenant_id', t.tenantId)
        if (monErr) {
          return NextResponse.json(
            { error: 'Error al marcar la cuota de monitorización', detail: monErr.message },
            { status: 500 }
          )
        }
        return NextResponse.json({ ok: true, status: 'collected', monitoring: true })
      }
      // El dinero de esta cuota puede haber entrado ya sin enlazar (MONEY D14): crear otro cobro duplicaría
      // la caja y su comisión.
      const estado = await leerEstadoDeCuotas(sb, t.tenantId, [inst.sale_id])
      const real = estado.get(inst.id)
      if (real?.estado === 'vencida' || real?.estado === 'pendiente') {
        // Con una parte ya dentro, un cobro por la cuota entera volvería a contar esa parte.
        if (real.falta < Number(inst.expected_gross_amount || 0) - TOLERANCIA_CUOTA_EUR) {
          return NextResponse.json(
            {
              error: `De esta cuota ya ha entrado una parte: faltan ${real.falta} €. Registra ese cobro desde la venta.`,
            },
            { status: 409 }
          )
        }
      }
      if (estaPagada(real)) {
        return NextResponse.json(
          {
            error: 'Esta cuota ya está pagada: su cobro consta en la venta sin enlazar. No hace falta registrar otro.',
          },
          { status: 409 }
        )
      }
      const now = new Date().toISOString()
      // La venta se lee UNA vez, ANTES de escribir: su plan decide el fee y sus reps deciden las
      // comisiones. Un fallo aquí no puede degradarse a fee 0 ni a «sin comisiones».
      const { data: saleRow, error: saleErr } = await sb
        .from('sales')
        .select(
          'id, contact_id, setter_id, closer_id, affiliate_id, affiliate_commission_percent, payment_plans(fee_percent, method)'
        )
        .eq('id', inst.sale_id)
        .eq('tenant_id', t.tenantId)
        .single()
      if (saleErr || !saleRow)
        return NextResponse.json(
          { error: `No se pudo leer la venta de la cuota: ${saleErr?.message ?? 'no encontrada'}` },
          { status: 500 }
        )
      const plan = saleRow.payment_plans as { fee_percent?: number; method?: string | null } | null
      const feePercent = Number(plan?.fee_percent ?? 0)
      const processingFee = Number(inst.expected_gross_amount || 0) * (feePercent / 100)

      // Plan personalizado: solo el primer pago que adelanta el cliente comisiona al instante.
      // Si esta venta ya tiene un cobro elegible previo (reserva/entrada u otra cuota ya aprobada),
      // esta cuota se registra pero queda en REVISIÓN manual de cobros: no genera comisión real
      // hasta que el equipo la apruebe (ver /api/${tenant}/evergreen/collections/approve-review).
      const needsReview = await saleNeedsCommissionReview(sb, t.tenantId, inst.sale_id, plan?.method)

      // Registrar el cobro
      const { data: newCollection, error: collErr } = await sb
        .from('collections')
        .insert({
          tenant_id: t.tenantId,
          sale_id: inst.sale_id,
          expected_installment_id: inst.id,
          collected_at: now,
          gross_amount: inst.expected_gross_amount,
          commissionable_amount: inst.expected_commissionable_amount,
          processing_fee: processingFee,
          is_confirmed: true,
          is_eligible_for_commission: !needsReview,
          eligible_at: needsReview ? null : now,
          needs_commission_review: needsReview,
          payment_channel: 'online',
          status: 'collected',
          recovered: inst.status === 'overdue' || inst.flagged_delinquent,
          recovered_at: inst.status === 'overdue' || inst.flagged_delinquent ? now.slice(0, 10) : null,
        })
        .select()
        .single()
      if (collErr) {
        // 23505 = violación de collections_installment_active_key (UNIQUE parcial en
        // expected_installment_id) — dos requests casi simultáneas para la misma cuota (doble
        // clic, retry de red). La que pierde la carrera no es un error real: la cuota ya quedó
        // cobrada por la otra, así que respondemos igual que la rama de idempotencia de arriba
        // en vez de devolver un 500 que confundiría a quien reintentó por buena fe.
        if (collErr.code === '23505') {
          const { error: syncErr } = await sb
            .from('sale_expected_installments')
            .update({ status: 'collected', flagged_delinquent: false })
            .eq('id', installmentId)
            .eq('tenant_id', t.tenantId)
          if (syncErr) {
            return NextResponse.json(
              { error: 'El cobro ya existe pero la cuota no se pudo sincronizar', detail: syncErr.message },
              { status: 500 }
            )
          }
          return NextResponse.json({ ok: true, status: 'collected', already: true, commissionsGenerated: 0 })
        }
        return NextResponse.json({ error: 'Error al registrar el cobro', detail: collErr.message }, { status: 500 })
      }
      // La cuota queda cobrada SOLO si la escritura lo confirma; no se avisa "ok" si falló en
      // silencio (supabase-js no lanza, devuelve { error } — el caso crítico del backlog).
      const { error: instErr2 } = await sb
        .from('sale_expected_installments')
        .update({ status: 'collected', flagged_delinquent: false })
        .eq('id', installmentId)
        .eq('tenant_id', t.tenantId)
      if (instErr2) {
        return NextResponse.json(
          { error: 'Error al marcar la cuota como cobrada', detail: instErr2.message },
          { status: 500 }
        )
      }

      // Generar comisiones (pendientes) para este cobro — salvo que esté en revisión
      let commissionsGenerated = 0
      if (newCollection && !needsReview) {
        commissionsGenerated = await generateCommissionsForCollection(
          sb,
          t.tenantId,
          newCollection as Collection,
          saleRow as unknown as Sale
        )
      }
      return NextResponse.json({ ok: true, status: 'collected', commissionsGenerated, needsReview })
    }

    if (action === 'delinquent') {
      const { error: delErr } = await sb
        .from('sale_expected_installments')
        .update({
          flagged_delinquent: true,
          status: 'overdue',
          reminder_count: (inst.reminder_count ?? 0) + 1,
          last_reminder_at: new Date().toISOString(),
        })
        .eq('id', installmentId)
        .eq('tenant_id', t.tenantId)
      if (delErr) {
        return NextResponse.json(
          { error: 'Error al marcar la cuota como morosa', detail: delErr.message },
          { status: 500 }
        )
      }
      return NextResponse.json({ ok: true, status: 'overdue' })
    }

    // unflag
    const { error: unflagErr } = await sb
      .from('sale_expected_installments')
      .update({ flagged_delinquent: false, status: 'pending' })
      .eq('id', installmentId)
      .eq('tenant_id', t.tenantId)
    if (unflagErr) {
      return NextResponse.json({ error: 'Error al desmarcar la cuota', detail: unflagErr.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, status: 'pending' })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
