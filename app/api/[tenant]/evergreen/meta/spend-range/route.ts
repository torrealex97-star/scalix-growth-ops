import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { parseAccountIds } from '@/lib/meta/accounts'
import { leadDate } from '@/lib/analytics'
import { leadsCrmPorCampana, type AtribucionMeta, type CampanaMeta } from '@/lib/ads/leads-crm'
import { totalesDeGastoSegunAmbito } from '@/lib/ads/spend-scope'
import { fetchAllRows } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'

const ALLOWED_ROLES = ['super_admin', 'admin', 'director', 'manager', 'marketing', 'adscripcion']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_CAMPANAS = 200

// Agrega el gasto DIARIO (campaign_daily) por campaña dentro de un rango [from, to].
// Devuelve un mapa campaignId → { spend, impressions, clicks, leads } para que la página de
// Campañas muestre el gasto REAL del periodo (este mes / trimestre / año), no el total histórico.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role
    if (!role || !ALLOWED_ROLES.includes(role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const from = req.nextUrl.searchParams.get('from')
    const to = req.nextUrl.searchParams.get('to')
    // Ámbito del embudo de Ads: cuenta y campañas seleccionadas en la pantalla. Sin esto, el gasto
    // total y el gasto sin campaña salían de todas las cuentas activas aunque el ROAS estuviera filtrado.
    const account = req.nextUrl.searchParams.get('account')?.trim() || null
    const campanasParam = (req.nextUrl.searchParams.get('campaigns') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
    // La selección hecha en Configuración es la fuente de verdad para toda la app. La tabla conserva
    // históricos de cuentas que estuvieron conectadas antes; filtrar solo por tenant mezclaba esas
    // cuentas antiguas en el dashboard aunque ya no estuvieran seleccionadas.
    const cfg = await getTenantConfigWithFallback(t.tenantId)
    const activeAccountIds = parseAccountIds(cfg.META_AD_ACCOUNT_ID)
    if (account && activeAccountIds.length > 0 && !activeAccountIds.includes(account)) {
      return NextResponse.json({ error: 'Cuenta publicitaria no activa en esta subcuenta' }, { status: 400 })
    }
    if (campanasParam.length > MAX_CAMPANAS || campanasParam.some((value) => !UUID.test(value))) {
      return NextResponse.json({ error: 'Campañas no válidas' }, { status: 400 })
    }

    // Paginación defensiva por si hay muchas filas (campañas × días). Se reconstruye la query
    // en cada página (los builders de supabase-js no se reutilizan tras await).
    // Nota: además del gasto, agregamos alcance, clics en el enlace y visitas a la página
    // (reach / link_clicks / landing_views) para que TODAS las métricas del embudo respondan al
    // filtro de periodo, no solo la inversión. Estas columnas existen en campaign_daily (v33).
    type RangeAgg = {
      spend: number
      impressions: number
      clicks: number
      leads: number
      reach: number
      link_clicks: number
      landing_views: number
      leadsCrm: number
    }
    const byCampaign: Record<string, RangeAgg> = {}
    const PAGE = 1000
    let offset = 0
    for (let guard = 0; guard < 200; guard++) {
      // select('*') para tolerar bases sin las columnas nuevas hasta que se aplique la migración.
      let q = sb.from('campaign_daily').select('*').eq('tenant_id', t.tenantId)
      if (activeAccountIds.length > 0) q = q.in('account_id', activeAccountIds)
      // La cuenta elegida en la pantalla acota la lectura: el ámbito es el del embudo, no el global.
      if (account) q = q.eq('account_id', account)
      if (from) q = q.gte('date', from)
      if (to) q = q.lte('date', to)
      const { data, error } = await q.range(offset, offset + PAGE - 1)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      const rows = (data ?? []) as Array<Record<string, unknown>>
      for (const r of rows) {
        const cid = String(r.campaign_id ?? '')
        if (!cid) continue
        const acc = byCampaign[cid] || {
          spend: 0,
          impressions: 0,
          clicks: 0,
          leads: 0,
          reach: 0,
          link_clicks: 0,
          landing_views: 0,
          leadsCrm: 0,
        }
        acc.spend += Number(r.spend) || 0
        acc.impressions += Number(r.impressions) || 0
        acc.clicks += Number(r.clicks) || 0
        acc.leads += Number(r.leads) || 0
        acc.reach += Number(r.reach) || 0
        acc.link_clicks += Number(r.link_clicks) || 0
        acc.landing_views += Number(r.landing_views) || 0
        byCampaign[cid] = acc
      }
      if (rows.length < PAGE) break
      offset += PAGE
    }

    // Leads del CRM del periodo: contactos únicos atribuidos por UTM a las campañas Meta
    // seleccionadas. Es la misma unidad que `funnel_leads` del embudo de Ads, pero acotada al
    // rango pedido (antes el embudo mostraba el acumulado histórico aunque hubiera periodo).
    const [campanasRes, contactosRes, atribRes] = await Promise.all([
      fetchAllRows<{ id: string; external_id: string | null; name: string | null; account_id: string | null }>(() =>
        sb
          .from('campaigns')
          .select('id, external_id, name, account_id')
          .eq('tenant_id', t.tenantId)
          .eq('provider', 'meta')
          .order('id')
      ),
      fetchAllRows<{
        id: string
        created_at: string | null
        first_seen_at: string | null
        first_contact_at: string | null
      }>(() =>
        sb
          .from('contacts')
          .select('id, created_at, first_seen_at, first_contact_at')
          .eq('tenant_id', t.tenantId)
          .order('id')
      ),
      fetchAllRows<AtribucionMeta & Record<string, unknown>>(() =>
        sb
          .from('contact_attributions')
          .select(
            'contact_id, utm_source, utm_campaign, first_utm_source, first_utm_campaign, last_utm_source, last_utm_campaign'
          )
          .eq('tenant_id', t.tenantId)
          .order('id')
      ),
    ])
    const fallo = [campanasRes, contactosRes, atribRes].find((r) => r.error || r.truncated)
    if (fallo)
      return NextResponse.json({ error: fallo.error ?? 'Lectura incompleta de leads del CRM' }, { status: 500 })

    const campanasMeta: CampanaMeta[] = campanasRes.rows
      .filter((c) => activeAccountIds.length === 0 || (!!c.account_id && activeAccountIds.includes(c.account_id)))
      .map((c) => ({ id: String(c.id), externalId: c.external_id, name: c.name }))
    const dentro = (d: string) => (!from || d >= from) && (!to || d <= to)
    const contactos = contactosRes.rows.flatMap((c) => {
      const d = leadDate(c).slice(0, 10)
      if (d && !dentro(d)) return []
      return [{ id: String(c.id), date: d }]
    })
    const leadsCrm = leadsCrmPorCampana(contactos, atribRes.rows, campanasMeta)
    for (const cid of Object.keys(byCampaign)) byCampaign[cid].leadsCrm = leadsCrm[cid]?.total ?? 0

    // Gasto total y gasto sin campaña del MISMO ámbito que ve el embudo: cuenta elegida (ya
    // acotada en la query) y campañas seleccionadas. Se declara junto al ROAS para separar falta
    // de atribución de mal retorno sin mezclar el gasto global con un ROAS filtrado.
    const idsConocidas = new Set(campanasMeta.map((c) => c.id))
    const { spendTotal, spendSinCampana } = totalesDeGastoSegunAmbito(
      byCampaign,
      idsConocidas,
      campanasParam.length > 0 ? new Set(campanasParam) : null
    )

    return NextResponse.json({ ok: true, byCampaign, activeAccountIds, spendTotal, spendSinCampana })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
