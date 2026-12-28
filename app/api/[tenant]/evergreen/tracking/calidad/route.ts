import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { requireTenant } from '@/lib/auth/requireTenant'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { calidadTracking, rutaDe, type AgendaTracking, type SesionWeb } from '@/lib/data-health/calidad-tracking'

export const runtime = 'nodejs'

// GET /api/[tenant]/evergreen/tracking/calidad?days=30
// Salud del tracking del tenant: sesiones sin utm, utm rotos, páginas muertas, ad_id ausente y agendas
// sin setter. Solo lectura. Proyección mínima y tenant explícito (service-role: RLS no protege aquí).
const DIA_MS = 86_400_000
const MAX_DIAS = 90
const HISTORIAL_MINIMO = 14
const RUTAS_VIGILADAS = 8
const MAX_PAGINAS = 20

type FilaSesion = {
  started_at: string
  landing_url: string | null
  utm_source: string | null
  utm_medium: string | null
  fbclid: string | null
  ttclid: string | null
  gclid: string | null
  referrer: string | null
  ad_id: string | null
}
type FilaAgenda = { created_at: string; utm_source: string | null; setter_id: string | null }

/** Contacto de prueba: utm sin rellenar escrito como `xxxxx`. */
const esPrueba = (utm: string | null) => !!utm && /^x{3,}$/i.test(utm.trim())

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  // Cifras de toda la empresa: solo las pinta el inicio de dirección.
  if (!t.isSuperAdmin && !isLeadership(t.role as AppRole)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  }

  const dias = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 30, 1), MAX_DIAS)
  const ahora = new Date()
  // La detección de páginas muertas necesita historial: se lee al menos 14 días aunque se pida menos.
  const desde = new Date(ahora.getTime() - Math.max(dias, HISTORIAL_MINIMO) * DIA_MS).toISOString()
  const desdeAgendas = new Date(ahora.getTime() - dias * DIA_MS).toISOString()

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const [ses, ag] = await Promise.all([
    fetchAllRows<FilaSesion>(
      () =>
        sb
          .from('analytics_sessions')
          .select(
            'started_at,landing_url,utm_source,utm_medium,fbclid,ttclid,gclid,referrer,ad_id:raw_parameters->>ad_id'
          )
          .eq('tenant_id', t.tenantId)
          .gte('started_at', desde)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<FilaAgenda>(
      () =>
        sb
          .from('appointments')
          .select('created_at,utm_source,setter_id')
          .eq('tenant_id', t.tenantId)
          .gte('created_at', desdeAgendas)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
  ])
  if (ses.error || ag.error) {
    return NextResponse.json({ error: 'No se pudo leer el tracking', requestId: t.requestId }, { status: 500 })
  }

  const sesiones: SesionWeb[] = ses.rows.map((s) => ({
    landingUrl: s.landing_url,
    utmSource: s.utm_source,
    utmMedium: s.utm_medium,
    startedAt: s.started_at,
    adId: s.ad_id,
    esPago: !!s.fbclid || /paid|cpc|ppc/i.test(s.utm_medium ?? ''),
    referrer: s.referrer,
    conClid: !!s.fbclid || !!s.ttclid || !!s.gclid,
  }))
  const agendas: AgendaTracking[] = ag.rows.map((a) => ({
    createdAt: a.created_at,
    utmSource: a.utm_source,
    setterId: a.setter_id,
    esPrueba: esPrueba(a.utm_source),
  }))

  // Rutas con más tráfico en el historial: si una deja de recibir sesiones, se avisa. Se deducen de los
  // datos para no fijar a mano la ruta de ningún cliente.
  const porRuta = new Map<string, number>()
  for (const s of sesiones) {
    const r = rutaDe(s.landingUrl)
    if (r) porRuta.set(r, (porRuta.get(r) ?? 0) + 1)
  }
  const rutasVigiladas = [...porRuta.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, RUTAS_VIGILADAS)
    .map(([r]) => r)

  // El informe de sesiones se limita al periodo pedido; el historial largo solo sirve a las páginas muertas.
  const corte = ahora.getTime() - dias * DIA_MS
  const enPeriodo = sesiones.filter((s) => Date.parse(s.startedAt) >= corte)
  const informe = calidadTracking({ sesiones, agendas, ahora, rutasVigiladas })
  const informePeriodo = calidadTracking({ sesiones: enPeriodo, agendas, ahora, rutasVigiladas: [] })

  return NextResponse.json({
    dias,
    truncado: ses.truncated || ag.truncated,
    informe: { ...informePeriodo, paginasMuertas: informe.paginasMuertas, alertas: mezclar(informePeriodo, informe) },
  })
}

/** Alertas del periodo + las de páginas muertas (calculadas con el historial largo). */
function mezclar(
  periodo: ReturnType<typeof calidadTracking>,
  historial: ReturnType<typeof calidadTracking>
): ReturnType<typeof calidadTracking>['alertas'] {
  const muertas = historial.alertas.filter((a) => a.codigo === 'pagina_muerta')
  return [...periodo.alertas.filter((a) => a.codigo !== 'pagina_muerta'), ...muertas]
}
