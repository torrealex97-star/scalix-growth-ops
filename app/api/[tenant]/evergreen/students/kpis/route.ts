import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarPanelKpis } from '@/lib/students/kpis-servidor'

export const runtime = 'nodejs'

// P6 — Panel de KPIs por cohorte y conectores de origen por prioridad.
// Un fallo devuelve 500, nunca cohorts vacías ni ceros falsos.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const carga = await cargarPanelKpis(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    return NextResponse.json(
      {
        ok: true,
        filas: carga.filas,
        conectores: carga.conectores,
        truncada: carga.truncada,
        generado_en: carga.generado_en,
        total_alumnos: carga.total_alumnos,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
