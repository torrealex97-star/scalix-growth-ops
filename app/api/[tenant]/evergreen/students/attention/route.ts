import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarAtencion } from '@/lib/students/seguimiento-servidor'

export const runtime = 'nodejs'

// P2 — Bandeja «necesitan atención». Solo lectura: evalúa señales reales y no inventa ceros en las
// que no tienen fuente canónica. Solo admin/dirección/manager/CSM (o «también CSM»).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const carga = await cargarAtencion(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    return NextResponse.json({
      ok: true,
      alumnos: carga.alumnos,
      resumen: carga.resumen,
      muestra_completa: carga.muestra_completa,
      generado_en: carga.generado_en,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
