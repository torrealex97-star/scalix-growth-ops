import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { isYoutubeConfigured, loadYoutubeEnv } from '@/lib/youtube/client'
import { leerCanal } from '@/lib/youtube/canal'

export const runtime = 'nodejs'

const ALLOWED_ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']

// Vídeos del canal de YouTube de ESTA subcuenta (conexión «youtube», solo lectura). Sin tabla: se lee
// en vivo (3 unidades de cuota por carga) y el navegador lo guarda 5 minutos.
export async function GET(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ALLOWED_ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const env = await loadYoutubeEnv(sb, t.tenantId, 'youtube')
  if (!isYoutubeConfigured(env)) {
    // loadYoutubeEnv devuelve {} tanto si no hay conexión como si el token ya no se puede renovar
    // (permiso revocado/caducado). Son remedios distintos: mirar si la fila existe.
    const { data: fila } = await sb
      .from('google_oauth_connections')
      .select('status')
      .eq('tenant_id', t.tenantId)
      .eq('provider', 'youtube')
      .maybeSingle()
    if (fila?.status === 'conectada')
      return NextResponse.json(
        {
          conectado: true,
          error:
            'El permiso de YouTube caducó o se retiró. Vuelve a conectar el canal en Configuración › Integraciones.',
        },
        { status: 502 }
      )
    // No conectado no es un error: la pantalla enseña cómo conectarlo.
    return NextResponse.json({ conectado: false })
  }
  try {
    const { canal, videos } = await leerCanal(env)
    return NextResponse.json(
      { conectado: true, canal, videos },
      { headers: { 'Cache-Control': 'private, max-age=300' } }
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // Token revocado o permiso retirado: el remedio es reconectar, no reintentar.
    const reconectar = /invalid_grant|unauthori[sz]ed|insufficient|forbidden|401|403/i.test(msg)
    return NextResponse.json(
      {
        conectado: true,
        error: reconectar
          ? 'YouTube rechazó la conexión (permiso caducado o retirado). Vuelve a conectar el canal en Configuración › Integraciones.'
          : `No se pudo leer el canal: ${msg}`,
      },
      { status: 502 }
    )
  }
}
