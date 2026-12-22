import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfig } from '@/lib/config'
import { audienciasActivas, destinosAudiencias } from '@/lib/audiencias/config'
import { SEGMENTOS, SEGMENTOS_LISTA } from '@/lib/audiencias/segmentos'
import { politicaConsentimiento } from '@/lib/conversiones/config'

export const runtime = 'nodejs'

// GET /api/[tenant]/evergreen/settings/integraciones/audiencias
//   Estado de las audiencias personalizadas para la pantalla Tracking y atribución: interruptor general, destinos
//   configurados por segmento, cuántos contactos hay en cada lista (los que la app ha subido y consta en
//   audiencia_miembros) y la última sincronización. Nunca devuelve credenciales: solo si faltan.
//   Un fallo de lectura se dice (`enLista: null`); no es «0 contactos».
// Solo admin/director (o super admin), con el tenant de la sesión.

export async function GET(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.isSuperAdmin && auth.role !== 'admin' && auth.role !== 'director') {
    return NextResponse.json({ error: 'Requiere rol de admin o director' }, { status: 403 })
  }

  const cfg = await getTenantConfig(auth.tenantId)
  const { destinos, errores } = destinosAudiencias(cfg)

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Un conteo exacto con head:true por lista configurada (como mucho 8): no se descargan filas.
  const segmentos = await Promise.all(
    SEGMENTOS_LISTA.map(async (id) => {
      const d = destinos[id] ?? {}
      const listas = await Promise.all(
        (['meta', 'google_ads'] as const).map(async (plataforma) => {
          const audienciaId = d[plataforma] ?? null
          if (!audienciaId) return { plataforma, audienciaId: null, enLista: null as number | null }
          const { count, error } = await sb
            .from('audiencia_miembros')
            .select('id', { count: 'exact', head: true })
            .eq('tenant_id', auth.tenantId)
            .eq('segmento', id)
            .eq('plataforma', plataforma)
            .eq('audiencia_id', audienciaId)
          return { plataforma, audienciaId, enLista: error ? null : (count ?? 0) }
        })
      )
      return { id, ...SEGMENTOS[id], listas }
    })
  )

  const ultima = await sb
    .from('audiencia_miembros')
    .select('sincronizado_en')
    .eq('tenant_id', auth.tenantId)
    .order('sincronizado_en', { ascending: false })
    .limit(1)

  return NextResponse.json({
    activo: audienciasActivas(cfg),
    consentimiento: politicaConsentimiento(cfg),
    errores,
    faltan: {
      meta: (cfg.META_ACCESS_TOKEN ?? '').trim() ? [] : ['META_ACCESS_TOKEN'],
      google_ads: [
        'GOOGLE_ADS_CUSTOMER_ID',
        'GOOGLE_ADS_DEVELOPER_TOKEN',
        'GOOGLE_ADS_CLIENT_ID',
        'GOOGLE_ADS_CLIENT_SECRET',
        'GOOGLE_ADS_REFRESH_TOKEN',
      ].filter((k) => !(cfg[k] ?? '').trim()),
    },
    ultimaSincronizacion: ultima.error ? null : (ultima.data?.[0]?.sincronizado_en ?? null),
    segmentos,
  })
}
