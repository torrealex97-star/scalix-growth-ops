import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { getTenantConfig } from '@/lib/config'
import { parseAccountIds } from '@/lib/meta/accounts'
import { computeFunnel } from '@/lib/funnels/compute'
import { FUNNEL_FAMILIES, type FunnelFamily, type StageDef } from '@/lib/funnels/definitions'
import { EVENT_MAP_KEY, parseEventMap } from '@/lib/funnels/event-map'
import { FUNNELS_CONFIG_KEY, parseFunnelsConfig, resolveFunnelDef } from '@/lib/funnels/config'
import { loadFunnelCounts } from '@/lib/funnels/queries'

export const runtime = 'nodejs'

// GET /api/[tenant]/evergreen/funnels?family=vsl&from=YYYY-MM-DD&to=YYYY-MM-DD
//
// El tenant sale SIEMPRE de la URL y lo valida requireTenant: nunca del body ni de un parámetro de
// consulta, para que no se pueda pedir el funnel de otra subcuenta cambiando un id.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  // Pertenecer a la subcuenta NO basta: esta ruta cuenta con service-role para que el funnel no
  // cambie según quién mire (ver más abajo), así que RLS no la protege. Se exige el mismo acceso
  // que a la pantalla /funnels (auditoría F02).
  const session = await requirePantalla(tenant, '/funnels')
  if ('error' in session) return session.error

  const url = new URL(req.url)
  const familyParam = url.searchParams.get('family') || 'vsl'
  if (!FUNNEL_FAMILIES.includes(familyParam as FunnelFamily)) {
    return NextResponse.json({ error: `Familia de funnel desconocida: ${familyParam}` }, { status: 400 })
  }
  const family = familyParam as FunnelFamily

  const to = url.searchParams.get('to') || new Date().toISOString().slice(0, 10)
  const from = url.searchParams.get('from') || defaultFrom(to)
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return NextResponse.json({ error: 'Las fechas deben ir en formato YYYY-MM-DD' }, { status: 400 })
  }
  if (from > to) {
    return NextResponse.json({ error: 'La fecha de inicio es posterior a la de fin' }, { status: 400 })
  }

  // Service role, pero con el tenantId de la sesión ya validada y estampado en cada consulta dentro
  // de loadFunnelCounts. Se usa para poder contar con `head: true` sin que RLS limite el recuento a
  // las filas visibles del rol, que daría un funnel distinto según quién mire la misma pantalla.
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  try {
    // El mapeo de eventos se lee de la config de ESTA subcuenta (getTenantConfig, no el que hace
    // fallback a process.env): una variable de entorno global mapearía los eventos de todas las
    // subcuentas a la vez, que es justo lo que no debe pasar.
    const cfg = await getTenantConfig(session.tenantId)
    const eventMap = parseEventMap(cfg[EVENT_MAP_KEY])
    // Configuración del funnel de ESTA subcuenta: pasos, campañas concretas y vídeo VSL.
    const parsedCfg = parseFunnelsConfig(cfg[FUNNELS_CONFIG_KEY] ?? null)
    const familyCfg = 'config' in parsedCfg ? parsedCfg.config[family] : undefined
    const def = resolveFunnelDef(family, familyCfg)

    // ¿Está llegando ALGO de tracking mientras esta familia tiene etapas sin mapear?
    // Distingue "el pixel funciona y solo falta el mapeo" (clic y listo) de "nadie ha instalado
    // el pixel" (no hay nada que mapear). Un recuento head+exact: no trae filas.
    let trackingEventsSeen: number | null = null
    if (stagesNeedTracking(def.stages)) {
      const { count, error } = await sb
        .from('canonical_events')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', session.tenantId)
        .gte('occurred_at', new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString())
      trackingEventsSeen = error ? null : (count ?? 0)
    }

    const { counts, inversion, cohorte, conciliacionVisitas, denominadoresCoste } = await loadFunnelCounts(
      sb,
      session.tenantId,
      family,
      // `to` se extiende al final del día: appointment_datetime es timestamptz, y comparar contra
      // la fecha desnuda dejaría fuera todo lo del último día salvo la medianoche exacta.
      { from, to: `${to}T23:59:59.999Z` },
      eventMap,
      // La inversión del funnel solo cuenta las cuentas de ads elegidas en Integraciones.
      parseAccountIds(cfg.META_AD_ACCOUNT_ID),
      {
        stages: def.stages,
        campaignIds: familyCfg?.campaigns ?? null,
        vslVideoId: familyCfg?.vslVideoId ?? null,
      }
    )
    return NextResponse.json({
      ...computeFunnel({ family, stages: def.stages, counts, inversion, denominadoresCoste }),
      cohorte,
      conciliacionVisitas,
      range: { from, to },
      // null = no aplicable a esta familia; número = eventos de tracking recibidos en 90 días.
      trackingEventsSeen,
      // Lo que esta subcuenta ha cambiado en la familia, para enseñarlo en la pantalla.
      configuracion: {
        pasosPersonalizados: def.pasosPersonalizados,
        campanas: familyCfg?.campaigns?.length ?? 0,
        vslVideo: !!familyCfg?.vslVideoId,
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo calcular el funnel' },
      { status: 500 }
    )
  }
}

function isIsoDate(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
}

// ¿Esta familia tiene etapas del tracking propio (fuente 'vsl')? Es la condición para saber si el
// contador de eventos recibidos es relevante: en webinar/perfil/web no lo es.
function stagesNeedTracking(stages: StageDef[]): boolean {
  return stages.some((s) => s.source === 'vsl')
}

// Por defecto, los 30 días anteriores a `to` (incluido), que es la ventana con la que se mira un
// funnel de captación.
function defaultFrom(to: string): string {
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 29)
  return d.toISOString().slice(0, 10)
}
