import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { normalizarConfigReferidos } from '@/lib/students/resenas'

export const runtime = 'nodejs'

const CAMPOS = 'activa, enlace_base, recompensa_momento, recompensa_descripcion'

// P5 — Guarda la configuración de referidos de la subcuenta (interruptor, URL base, momento y
// descripción de la recompensa).
export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = await req.json().catch(() => null)
    const validado = normalizarConfigReferidos(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const c = validado.data
    const { data, error } = await sb
      .from('student_referral_config')
      .upsert(
        {
          tenant_id: t.tenantId,
          activa: c.activa,
          enlace_base: c.enlace_base,
          recompensa_momento: c.recompensa_momento,
          recompensa_descripcion: c.recompensa_descripcion,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id' }
      )
      .select(CAMPOS)
      .single()
    if (error)
      return NextResponse.json({ error: `No se pudo guardar la configuración: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, config: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
