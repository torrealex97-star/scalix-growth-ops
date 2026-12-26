import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { registrarOmitidasPorTiempo } from '@/lib/integrations/sync-runs'
import { getInstagramConfig } from '@/lib/instagram/client'
import { runYoutubeSync } from '@/lib/youtube/backfill'
import { configsDeSubcuentas } from '@/lib/config'
import { loadYoutubeEnv } from '@/lib/youtube/client'
import { MOTIVO_SIN_TIEMPO, marcarOmitidas, repartirTurno } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a subir un reel y verificar su estado. */
const MINIMO_MS = 15_000

// Copia de reels a YouTube Shorts lanzada a mano. Mismas reglas que el sync de Instagram: solo subcuentas con la copia
// activada y reels publicados desde entonces (lib/youtube/backfill.ts). Con Authorization: Bearer CRON_SECRET.
//
// BUGFIX (regresión de la migración multi-tenant, no hardening rutinario): runYoutubeSync ahora
// exige tenantId — filtra/estampa tenant_id en youtube_uploads e ig_media, que son NOT NULL en
// esa tabla. Vercel Cron pega a una única URL estática, así que este handler recorre TODAS las
// subcuentas activas y corre el backfill una vez por cada una (mismo patrón que cron/monthly),
// cargando primero las credenciales de Instagram de ESA subcuenta vía ensureConfig(tenantId).
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  try {
    const sb = clienteServicio()
    const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (tenantsErr) throw new Error(tenantsErr.message)

    const perTenant: Record<string, number | null | { omitida: true; motivo: string }> = {}
    // El tiempo se reparte solo entre las subcuentas con Instagram, con un mínimo útil y por turnos
    // (ver lib/perf/presupuesto-cron): subir un reel es un efecto externo y no puede encadenarse por
    // todas las subcuentas. Config explícita por subcuenta (ver cron/instagram): process.env no se
    // limpia entre iteraciones y la segunda subcuenta heredaba el token de la primera.
    const preparadas = (await configsDeSubcuentas(tenants || [])).map((tn) => ({
      ...tn,
      ig: getInstagramConfig(tn.cfg),
    }))
    for (const tn of preparadas) {
      if (!tn.ig) perTenant[tn.slug] = null
    }
    const conInstagram = preparadas.filter((tn) => tn.ig !== null)
    const { atender, omitidas } = repartirTurno(conInstagram, PRESUPUESTO_MS, MINIMO_MS, new Map(), Date.now())
    marcarOmitidas(perTenant, omitidas)
    await registrarOmitidasPorTiempo(sb, {
      provider: 'youtube',
      job: 'youtube-backfill',
      omitidas,
      motivo: MOTIVO_SIN_TIEMPO,
    })
    for (const { item: tn, cuota } of atender) {
      if (!tn.ig) continue
      const youtubeEnv = await loadYoutubeEnv(sb, tn.id, 'youtube_publish')
      perTenant[tn.slug] = await runYoutubeSync(sb, tn.ig, tn.id, youtubeEnv, { deadlineMs: cuota.deadlineMs })
    }
    return NextResponse.json({ ok: true, uploaded: perTenant, at: new Date().toISOString() })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Error en backfill de YouTube' },
      { status: 500 }
    )
  }
}
