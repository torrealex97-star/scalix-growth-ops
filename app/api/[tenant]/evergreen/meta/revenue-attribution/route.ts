import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { cargarAtribucion, LecturaIncompleta } from '@/lib/meta/revenue-attribution-load'

export const runtime = 'nodejs'

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'adscripcion']
// La dimensión Colaboradoras expone datos de PERSONAS (nombres y emparejamiento
// contacto→colaboradora, la base de comisiones). marketing/adscripcion pueden entrar a la ruta
// y ver campañas/anuncios/cohortes, pero no esta dimensión: solo gestión y super admin.
const COLAB_ROLES = new Set(['admin', 'director', 'manager'])
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
// Cabe en la URL (unos 11 KB). Con 100, una subcuenta con más campañas se quedaba sin datos.
const MAX_CAMPANAS = 300
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await requireTenant(tenant)
    if ('error' in auth) return auth.error
    if (!auth.isSuperAdmin && (!auth.role || !ALLOWED_ROLES.includes(auth.role))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const from = req.nextUrl.searchParams.get('from')
    const to = req.nextUrl.searchParams.get('to')
    // metrics=bookings: el consumidor solo pide el embudo CRM (agendas/asistencias/cierres), así que
    // se saltan las lecturas de cash (collections/refunds/stripe_payments) — las más caras cuando la
    // cohorte de agendas es grande. Las ventas se siguen leyendo porque el conteo de cierres sale de
    // ellas; solo el dinero queda fuera y el resultado lo declara con cashIncluded: false.
    const metrics = req.nextUrl.searchParams.get('metrics')
    // Permiso específico de la dimensión: sin él no se lee collaborator_profiles ni se construye el
    // mapa de personas — el build recibe null, colaboradores sale vacía y filas de personas jamás
    // llegan a roles que no deben verlas.
    const puedeVerColaboradoras = auth.isSuperAdmin || (!!auth.role && COLAB_ROLES.has(auth.role))
    if (metrics !== null && metrics !== '' && metrics !== 'bookings') {
      return NextResponse.json({ error: "metrics solo admite 'bookings'" }, { status: 400 })
    }
    const includeCash = metrics !== 'bookings'
    const hasCampaignScope = req.nextUrl.searchParams.has('campaigns')
    const requestedCampaignIds = (req.nextUrl.searchParams.get('campaigns') ?? '')
      .split(',')
      .filter((value) => value.length > 0)
    if ((from && !ISO_DATE.test(from)) || (to && !ISO_DATE.test(to)) || (from && to && from > to)) {
      return NextResponse.json({ error: 'Rango de fechas no válido' }, { status: 400 })
    }
    if (requestedCampaignIds.length > MAX_CAMPANAS || requestedCampaignIds.some((value) => !UUID.test(value))) {
      return NextResponse.json({ error: 'Filtro de campañas no válido' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const result = await cargarAtribucion(sb, auth.tenantId, {
      from,
      to,
      campanas: hasCampaignScope ? requestedCampaignIds : null,
      includeCash,
      puedeVerColaboradoras,
    })

    return NextResponse.json({
      ok: true,
      ...result,
      metrics: includeCash ? 'full' : 'bookings',
      period: {
        from,
        to,
        cohort: 'appointment_datetime',
        downstream: 'hasta hoy, máximo 90 días cuando la venta no tiene appointment_id explícito',
        spend: from && to ? 'campaign_daily del mismo periodo' : 'no comparable sin periodo',
      },
    })
  } catch (error) {
    if (error instanceof LecturaIncompleta) return NextResponse.json({ error: error.message }, { status: 503 })
    console.error('[api/meta/revenue-attribution GET]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Error inesperado' }, { status: 500 })
  }
}
