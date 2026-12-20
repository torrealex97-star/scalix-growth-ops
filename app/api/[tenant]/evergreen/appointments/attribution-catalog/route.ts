import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { PERMISSIONS, type AppRole } from '@/lib/auth/permissions'
import { anunciosParaCatalogo, type EntidadMeta } from '@/lib/meta/diccionario'

export const runtime = 'nodejs'

const MAX_IDS = 300
const META_ID = /^\d{10,30}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type CatalogRequest = {
  campaignExternalIds?: unknown
  campaignInternalIds?: unknown
  adExternalIds?: unknown
}

function ids(value: unknown, pattern: RegExp): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_IDS) return null
  const normalized = [...new Set(value)]
  if (!normalized.every((item): item is string => typeof item === 'string' && pattern.test(item))) return null
  return normalized
}

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/**
 * Devuelve solo etiquetas mínimas de Meta para las agendas que ya están en pantalla. La ruta
 * server-side evita abrir por RLS el gasto y las métricas publicitarias a todos los roles de ventas.
 */
export async function POST(request: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !PERMISSIONS.canViewAppointments(auth.role as AppRole)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as CatalogRequest | null
  if (!body) return NextResponse.json({ error: 'Cuerpo inválido' }, { status: 400 })
  const campaignExternalIds = ids(body.campaignExternalIds, META_ID)
  const campaignInternalIds = ids(body.campaignInternalIds, UUID)
  const adExternalIds = ids(body.adExternalIds, META_ID)
  if (!campaignExternalIds || !campaignInternalIds || !adExternalIds) {
    return NextResponse.json({ error: `Identificadores inválidos (máximo ${MAX_IDS} por tipo)` }, { status: 400 })
  }

  try {
    const sb = serviceClient()
    const emptyCampaigns = Promise.resolve({ data: [], error: null })
    const byExternal = campaignExternalIds.length
      ? sb
          .from('campaigns')
          .select('id,external_id,name')
          .eq('tenant_id', auth.tenantId)
          .in('external_id', campaignExternalIds)
      : emptyCampaigns
    const byInternal = campaignInternalIds.length
      ? sb.from('campaigns').select('id,external_id,name').eq('tenant_id', auth.tenantId).in('id', campaignInternalIds)
      : emptyCampaigns
    const adsByExternalId = adExternalIds.length
      ? sb
          .from('campaign_ads')
          .select('external_id,campaign_external_id,name,adset_name')
          .eq('tenant_id', auth.tenantId)
          .in('external_id', adExternalIds)
      : Promise.resolve({ data: [], error: null })

    const [externalResult, internalResult, adsByIdResult] = await Promise.all([byExternal, byInternal, adsByExternalId])
    const queryError = externalResult.error ?? internalResult.error ?? adsByIdResult.error
    if (queryError) throw queryError

    const campaigns = new Map<string, { id: string; external_id: string | null; name: string }>()
    for (const row of [...(externalResult.data ?? []), ...(internalResult.data ?? [])]) campaigns.set(row.id, row)

    // Sin ad_id de un toque real, el único rastro es utm_content con el NOMBRE del anuncio — y
    // para que ese nombre pueda casar con algo (resolverAnuncioPorUtm, lib/contacts/resolver-anuncio.ts)
    // hace falta el catálogo de anuncios de la campaña ya resuelta, no solo los que ya conocíamos por ID.
    const campaignExternalIdsResueltas = [...campaigns.values()]
      .map((c) => c.external_id)
      .filter((v): v is string => Boolean(v))
    const ads = new Map<
      string,
      { external_id: string; campaign_external_id: string | null; name: string; adset_name: string | null }
    >()
    for (const row of adsByIdResult.data ?? []) ads.set(row.external_id, row)
    if (campaignExternalIdsResueltas.length) {
      const { data: adsByCampaign, error: errAdsByCampaign } = await sb
        .from('campaign_ads')
        .select('external_id,campaign_external_id,name,adset_name')
        .eq('tenant_id', auth.tenantId)
        .in('campaign_external_id', campaignExternalIdsResueltas)
      if (errAdsByCampaign) throw errAdsByCampaign
      for (const row of adsByCampaign ?? []) ads.set(row.external_id, row)
    }

    // Respaldo: un ad_id que ya no está en `campaign_ads` (anuncio antiguo, sin actividad reciente o borrado)
    // sigue teniendo nombre en el diccionario de entidades. Best-effort: si la tabla aún no existe o falla, el
    // catálogo sigue siendo el de siempre (no se rompe la pantalla por un respaldo).
    const faltantes = adExternalIds.filter((id) => !ads.has(id))
    if (faltantes.length) {
      try {
        const { data: anunciosDic, error: errAnuncios } = await sb
          .from('meta_entidades')
          .select('nivel,external_id,nombre,campana_external_id,conjunto_external_id')
          .eq('tenant_id', auth.tenantId)
          .eq('nivel', 'anuncio')
          .in('external_id', faltantes)
        if (!errAnuncios && anunciosDic?.length) {
          const conjuntoIds = [
            ...new Set(anunciosDic.map((a) => a.conjunto_external_id).filter((v): v is string => Boolean(v))),
          ]
          const { data: conjuntosDic } = conjuntoIds.length
            ? await sb
                .from('meta_entidades')
                .select('nivel,external_id,nombre')
                .eq('tenant_id', auth.tenantId)
                .eq('nivel', 'conjunto')
                .in('external_id', conjuntoIds)
            : { data: [] }
          for (const ref of anunciosParaCatalogo(anunciosDic as EntidadMeta[], (conjuntosDic ?? []) as EntidadMeta[])) {
            if (!ads.has(ref.external_id)) ads.set(ref.external_id, ref)
          }
        }
      } catch {
        // Respaldo opcional: se ignora.
      }
    }

    return NextResponse.json(
      { campaigns: [...campaigns.values()], ads: [...ads.values()] },
      { headers: { 'Cache-Control': 'private, max-age=60, stale-while-revalidate=300' } }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo resolver la atribución publicitaria', requestId: auth.requestId },
      { status: 500 }
    )
  }
}
