import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { contactosDeEtapa, type CitaEtapa, type EtapaContactos, type VentaEtapa } from '@/lib/ads/etapas-contactos'
import type { AtribucionMeta } from '@/lib/ads/leads-crm'

export const runtime = 'nodejs'

const ALLOWED_ROLES = ['super_admin', 'admin', 'director', 'manager', 'marketing', 'adscripcion']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_CAMPANAS = 200
const MAX_FILAS = 500
const ETAPAS: EtapaContactos[] = ['agendas', 'asistencias', 'cierres']

// GET /api/[tenant]/evergreen/meta/campaign-contacts?etapa=agendas|asistencias|cierres&campaigns=uuid,...
// Lista las personas que componen una etapa del embudo de Ads para las campañas seleccionadas.
// Usa el mismo cruce por UTM que la sincronización de Meta, así que el total coincide con la etapa.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!t.role || !ALLOWED_ROLES.includes(t.role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const etapa = req.nextUrl.searchParams.get('etapa') as EtapaContactos | null
    if (!etapa || !ETAPAS.includes(etapa)) {
      return NextResponse.json({ error: 'etapa no válida (agendas, asistencias o cierres)' }, { status: 400 })
    }
    const ids = (req.nextUrl.searchParams.get('campaigns') ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v.length > 0)
    if (ids.length === 0 || ids.length > MAX_CAMPANAS || ids.some((v) => !UUID.test(v))) {
      return NextResponse.json({ error: 'Campañas no válidas' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

    const { data: campanas, error: errCampanas } = await sb
      .from('campaigns')
      .select('id, external_id, name')
      .eq('tenant_id', t.tenantId)
      .in('id', ids)
    if (errCampanas) return NextResponse.json({ error: errCampanas.message }, { status: 500 })
    if (!campanas || campanas.length === 0) return NextResponse.json({ rows: [], total: 0, truncated: false })

    // Mismas lecturas (y mismo filtro de subcuenta) que la sincronización de Meta.
    const [
      { rows: attributions, error: errAttr },
      { rows: citas, error: errCitas },
      { rows: ventas, error: errVentas },
    ] = await Promise.all([
      fetchAllRows<AtribucionMeta>(() =>
        sb
          .from('contact_attributions')
          .select(
            'contact_id, utm_source, utm_campaign, first_utm_source, first_utm_campaign, last_utm_source, last_utm_campaign'
          )
          .eq('tenant_id', t.tenantId)
      ),
      fetchAllRows<CitaEtapa>(() =>
        sb.from('appointments').select('contact_id, status, appointment_datetime').eq('tenant_id', t.tenantId)
      ),
      fetchAllRows<VentaEtapa>(() =>
        sb.from('sales').select('contact_id, status, sale_date, gross_amount').eq('tenant_id', t.tenantId)
      ),
    ])
    const fallo = errAttr ?? errCitas ?? errVentas
    if (fallo) return NextResponse.json({ error: fallo }, { status: 500 })

    const todas = contactosDeEtapa({
      campanas: campanas.map((c) => ({
        id: String(c.id),
        externalId: (c.external_id as string | null) ?? null,
        name: (c.name as string | null) ?? null,
      })),
      attributions,
      citas,
      ventas,
      etapa,
    })
    const recorte = todas.slice(0, MAX_FILAS)

    // Ficha mínima de cada contacto, en lotes para no armar URLs enormes.
    const contactoIds = [...new Set(recorte.map((f) => f.contact_id))]
    const porId = new Map<string, { full_name: string | null; email: string | null; phone: string | null }>()
    for (let i = 0; i < contactoIds.length; i += 100) {
      const lote = contactoIds.slice(i, i + 100)
      const { data, error } = await sb
        .from('contacts')
        .select('id, full_name, email, phone')
        .eq('tenant_id', t.tenantId)
        .in('id', lote)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      for (const c of data ?? []) {
        porId.set(String(c.id), {
          full_name: (c.full_name as string | null) ?? null,
          email: (c.email as string | null) ?? null,
          phone: (c.phone as string | null) ?? null,
        })
      }
    }

    return NextResponse.json({
      rows: recorte.map((f) => ({
        contactId: f.contact_id,
        nombre: porId.get(f.contact_id)?.full_name ?? 'Sin nombre',
        email: porId.get(f.contact_id)?.email ?? null,
        telefono: porId.get(f.contact_id)?.phone ?? null,
        fecha: f.fecha,
        detalle: f.detalle,
      })),
      total: todas.length,
      truncated: todas.length > MAX_FILAS,
    })
  } catch (err) {
    console.error('[api/meta/campaign-contacts GET]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
