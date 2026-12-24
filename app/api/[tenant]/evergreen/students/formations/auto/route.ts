import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { asegurarFicha, crearFichasQueFaltan } from '@/lib/students/fichas-auto'
import { esUuid } from '@/lib/students/seguimiento'

export const runtime = 'nodejs'

// POST { saleId } → ficha de esa venta: quien la registró o quien gestiona alumnos.
// POST { todas: true } → las que falten: solo quien gestiona alumnos.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    const body = (await req.json().catch(() => null)) as { saleId?: unknown; todas?: unknown } | null
    const gestiona = await autorizaAlumnos(sb, t.role, t.userId)

    if (body?.todas === true) {
      if (!gestiona) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
      const r = await crearFichasQueFaltan(sb, t.tenantId, t.userId)
      if (!r.ok) return NextResponse.json({ error: `No se pudieron crear las fichas: ${r.error}` }, { status: 500 })
      return NextResponse.json({ ok: true, creadas: r.creadas })
    }

    if (!esUuid(body?.saleId)) return NextResponse.json({ error: 'Venta no válida' }, { status: 400 })
    if (!gestiona) {
      const { data, error } = await sb
        .from('sales')
        .select('created_by')
        .eq('id', body.saleId)
        .eq('tenant_id', t.tenantId)
        .maybeSingle()
      if (error) return NextResponse.json({ error: 'No se pudo leer la venta' }, { status: 500 })
      if (!data || data.created_by !== t.userId) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const r = await asegurarFicha(sb, t.tenantId, body.saleId, t.userId)
    if (!r.ok) return NextResponse.json({ error: `No se pudo crear la ficha: ${r.error}` }, { status: 500 })
    return NextResponse.json({ ok: true, formationId: r.formationId })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
