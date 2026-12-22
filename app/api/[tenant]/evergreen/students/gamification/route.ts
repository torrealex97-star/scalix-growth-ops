import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { CAMPOS_CONFIG, cargarGamificacionAdmin } from '@/lib/students/gamificacion-servidor'
import { normalizarConfig } from '@/lib/students/gamificacion'

export const runtime = 'nodejs'

// P4 — Panel de gamificación de la subcuenta: configuración, misiones y progreso de los alumnos.
// Un fallo de lectura devuelve 500, nunca listas vacías.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const carga = await cargarGamificacionAdmin(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    return NextResponse.json({
      ok: true,
      config: carga.config,
      misiones: carga.misiones,
      alumnos: carga.alumnos,
      truncada: carga.truncada,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P4 — Guarda la configuración de gamificación de la subcuenta (puntos por hito, racha y ranking).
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
    const validado = normalizarConfig(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const c = validado.data
    const { data, error } = await sb
      .from('student_gamification_config')
      .upsert(
        {
          tenant_id: t.tenantId,
          activa: c.activa,
          ranking_activo: c.ranking_activo,
          puntos_hito: c.puntos_hito,
          puntos_racha: c.puntos_racha,
          racha_minima: c.racha_minima,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id' }
      )
      .select(CAMPOS_CONFIG)
      .single()
    if (error)
      return NextResponse.json({ error: `No se pudo guardar la configuración: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, config: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
