import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'

import { requirePantalla } from '@/lib/auth/requirePantalla'
import { esUuid, filtroVentaDeCita } from '@/lib/sales/venta-de-cita'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const LIDERAZGO = ['admin', 'director', 'manager']

// ¿Tiene ya venta esta llamada? (ficha C-18). Va por service-role porque un closer no ve las ventas de otro: con sus
// credenciales, una venta ajena parecería no existir y se le invitaría a duplicarla. Solo devuelve sí o no, nunca la venta.
// `tenant_id` va explícito en todas las consultas.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  // Quien no entra en Registro no puede dar de alta la venta: recibe 403 y la pantalla no le ofrece el botón.
  const t = await requirePantalla(tenant, '/ventas/registro')
  if ('error' in t) return t.error
  const error = (msg: string, status: number) => NextResponse.json({ error: msg }, { status })

  const citaId = req.nextUrl.searchParams.get('appointmentId')
  if (!esUuid(citaId)) return error('Agenda no válida', 400)

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const falla = (ctx: string, e: { message: string }) => {
    console.error(`[appointments/venta] ${ctx}:`, e.message)
    return error('No se pudo comprobar la venta de esta llamada', 500)
  }

  const { data: cita, error: errCita } = await sb
    .from('appointments')
    .select('id, contact_id, appointment_datetime, setter_id, closer_id')
    .eq('tenant_id', t.tenantId)
    .eq('id', citaId)
    .maybeSingle()
  if (errCita) return falla('agenda', errCita)
  if (!cita) return error('Agenda no encontrada', 404)

  // Mismo alcance que al marcarla (appointments/update): dirección y visibilidad de equipo, o la propia.
  const esSuya = cita.setter_id === t.userId || cita.closer_id === t.userId
  if (!t.isSuperAdmin && !LIDERAZGO.includes(t.role ?? '') && !esSuya) {
    const { data: u, error: errU } = await sb.from('users').select('data_scope').eq('id', t.userId).maybeSingle()
    if (errU) return falla('alcance', errU)
    if (u?.data_scope !== 'team') return error('Solo puedes consultar tus propias agendas', 403)
  }

  const { data: ventas, error: errVentas } = await sb
    .from('sales')
    .select('id')
    .eq('tenant_id', t.tenantId)
    .neq('status', 'cancelled')
    .or(filtroVentaDeCita(cita))
    .limit(1)
  if (errVentas) return falla('ventas', errVentas)

  return NextResponse.json({ registrada: ventas.length > 0 })
}
