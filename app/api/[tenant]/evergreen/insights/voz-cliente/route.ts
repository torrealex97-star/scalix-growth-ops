import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { addDaysYmd, businessEndOfDay, businessStartOfDay, businessToday } from '@/lib/dates/business'
import { leerVozCliente } from '@/lib/insights/voz-cliente-datos'

export const runtime = 'nodejs'
export const maxDuration = 30

const YMD = /^\d{4}-\d{2}-\d{2}$/

// GET ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (o ?dias=90) → qué dicen los clientes potenciales y los clientes (temas medidos + ideas de
// contenido). Los porcentajes llevan su base. Las citas literales (anonimizadas) solo las ve
// admin/director; el resto recibe únicamente los recuentos.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  const q = req.nextUrl.searchParams
  const dias = Math.min(365, Math.max(7, Number(q.get('dias')) || 90))
  const fecha = (clave: string, porDefecto: string) => {
    const v = q.get(clave)
    return v && YMD.test(v) ? v : porDefecto
  }
  const desde = businessStartOfDay(fecha('desde', addDaysYmd(businessToday(), 1 - dias)))
  const hasta = businessEndOfDay(fecha('hasta', businessToday()))
  if (!desde || !hasta || desde > hasta) return NextResponse.json({ error: 'Fechas no válidas' }, { status: 400 })
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  try {
    const conCitas = ['admin', 'director'].includes(auth.role ?? '')
    return NextResponse.json(
      await leerVozCliente(sb, auth.tenantId, { desde: desde.toISOString(), hasta: hasta.toISOString(), conCitas })
    )
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error' }, { status: 500 })
  }
}
