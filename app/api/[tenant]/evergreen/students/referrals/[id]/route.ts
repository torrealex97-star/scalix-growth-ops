import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarRecompensaReferido } from '@/lib/students/resenas'

export const runtime = 'nodejs'

// P5 — Marca la recompensa de un referido como pagada (entregada) o la revierte. Solo se puede
// marcar pagado un referido que ya tiene venta (activo): un hueco no es un cero.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Referido no válido' }, { status: 400 })
    const body = await req.json().catch(() => null)
    const validado = validarRecompensaReferido(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const { pagado, nota } = validado.data

    const { data: actual, error: actualError } = await sb
      .from('student_referrals')
      .select('id, sale_id, status')
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (actualError) return NextResponse.json({ error: 'No se pudo leer el referido' }, { status: 500 })
    if (!actual) return NextResponse.json({ error: 'Referido no encontrado' }, { status: 404 })
    const fila = actual as { id: string; sale_id: string | null; status: string }
    if (pagado && !fila.sale_id) {
      return NextResponse.json({ error: 'El referido aún no tiene venta' }, { status: 409 })
    }

    const { data, error } = await sb
      .from('student_referrals')
      .update({
        status: pagado ? 'pagado' : fila.sale_id ? 'activo' : 'registrado',
        reward_paid_at: pagado ? new Date().toISOString() : null,
        reward_note: nota,
      })
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .select('id, status, reward_paid_at, reward_note')
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar el referido: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, referido: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
