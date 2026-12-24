import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { esUuid } from '@/lib/students/seguimiento'
import { validarValoracion } from '@/lib/students/valoracion'

export const runtime = 'nodejs'

// Ruta propia y no la de contactos: esa es del CRM y no admite a customer success. Aquí solo se escriben los cuatro
// campos del seguimiento, y solo de un contacto que tiene una venta en esta subcuenta.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string; contactId: string }> }) {
  try {
    const { tenant, contactId } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(contactId)) return NextResponse.json({ error: 'Alumno no válido' }, { status: 400 })
    const validado = validarValoracion(await req.json().catch(() => null))
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })

    const venta = await sb
      .from('sales')
      .select('id')
      .eq('tenant_id', t.tenantId)
      .eq('contact_id', contactId)
      .neq('status', 'cancelled')
      .limit(1)
    if (venta.error) return NextResponse.json({ error: 'No se pudo leer al alumno' }, { status: 500 })
    if (!venta.data?.length) return NextResponse.json({ error: 'Alumno no encontrado' }, { status: 404 })

    const { data, error } = await sb
      .from('contacts')
      .update({ ...validado.data, updated_at: new Date().toISOString() })
      .eq('id', contactId)
      .eq('tenant_id', t.tenantId)
      .select('id')
    if (error) return NextResponse.json({ error: `No se pudo guardar: ${error.message}` }, { status: 500 })
    if (!data?.length) return NextResponse.json({ error: 'Alumno no encontrado' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
