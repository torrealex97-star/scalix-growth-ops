import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { estadoDeHechos, type CitaMinima, type EstadoReal, type VentaMinima } from '@/lib/crm/estado-real'
import { esIntento } from '@/lib/crm/intentos'
import { serviceClient } from '@/lib/forms/server'
import { createClient } from '@/lib/supabase/server'
import { fetchAllRows } from '@/lib/supabase/paginate'

export const dynamic = 'force-dynamic'

// Estado real de los contactos que la persona puede ver (y, con ?id=, cuántas veces se ha intentado contactar).
// Se calcula aquí y no en el navegador porque un closer o un setter solo leen SUS ventas y SUS actividades: con eso
// saldría «sin venta» quien compró con otra persona del equipo. Solo sale la etiqueta: ni importes, ni quién vendió.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  const id = req.nextUrl.searchParams.get('id')

  const sesion = await createClient()
  const visibles = await fetchAllRows<{ id: string }>(() => {
    const q = sesion.from('contacts').select('id').eq('tenant_id', t.tenantId)
    return (id ? q.eq('id', id) : q.is('merged_into', null)).order('id')
  })
  if (visibles.error) return NextResponse.json({ error: 'No se pudieron leer los contactos' }, { status: 500 })
  if (visibles.rows.length === 0) return NextResponse.json({ hechos: {}, intentos: 0 })

  const sb = serviceClient()
  type Cita = CitaMinima & { contact_id: string }
  type Venta = VentaMinima & { contact_id: string }
  const [citas, ventas, actividades] = await Promise.all([
    fetchAllRows<Cita>(() => {
      const q = sb.from('appointments').select('contact_id, status, appointment_datetime').eq('tenant_id', t.tenantId)
      return (id ? q.eq('contact_id', id) : q.not('contact_id', 'is', null)).order('id')
    }),
    fetchAllRows<Venta>(() => {
      const q = sb
        .from('sales')
        .select('contact_id, status, reservation_completed_at, payment_plans(method)')
        .eq('tenant_id', t.tenantId)
      return (id ? q.eq('contact_id', id) : q.not('contact_id', 'is', null)).order('id')
    }),
    id
      ? sb.from('activities').select('direction, result, notes').eq('tenant_id', t.tenantId).eq('contact_id', id)
      : null,
  ])
  // Un fallo de lectura no es «no tiene ventas»: se dice, y la pantalla conserva el estado guardado.
  if (citas.error || ventas.error || actividades?.error) {
    return NextResponse.json({ error: 'No se pudo calcular el estado' }, { status: 500 })
  }

  const agrupar = <T extends { contact_id: string }>(filas: T[]) => {
    const m = new Map<string, T[]>()
    for (const f of filas) m.set(f.contact_id, [...(m.get(f.contact_id) ?? []), f])
    return m
  }
  const citasDe = agrupar(citas.rows)
  const ventasDe = agrupar(ventas.rows)
  const hechos: Record<string, EstadoReal> = {}
  for (const c of visibles.rows) {
    const e = estadoDeHechos(citasDe.get(c.id) ?? [], ventasDe.get(c.id) ?? [])
    if (e) hechos[c.id] = e
  }
  return NextResponse.json({ hechos, intentos: (actividades?.data ?? []).filter(esIntento).length })
}
