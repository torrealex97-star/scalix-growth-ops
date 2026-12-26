import { NextRequest, NextResponse } from 'next/server'
import { clienteServicio } from '@/lib/supabase/servicio'
import { runInstagramSync } from '@/lib/instagram/sync'
import { getTenantConfigWithFallback } from '@/lib/config'
import { clavesQueFaltan, recordSyncRun, SyncBusyError, SyncOmitidaError } from '@/lib/integrations/sync-runs'
import { comprobarYGuardar } from '@/lib/integrations/comprobaciones'
import { comprobarSaludInstagram } from '@/lib/instagram/salud'
import { crearPresupuestoCron, cuantasCaben, cuotaAgotada, porAntiguedad } from '@/lib/perf/presupuesto-cron'

export const runtime = 'nodejs'
export const maxDuration = 60

const PRESUPUESTO_MS = 45_000
/** Con menos no da tiempo a leer las publicaciones: solo se guardarían los seguidores. */
const MINIMO_MS = 22_000
const CLAVES = [['INSTAGRAM_ACCESS_TOKEN', 'META_ACCESS_TOKEN'], 'IG_USER_ID']

// Cron diario → sincroniza el Instagram orgánico. Se dispara por Supabase pg_cron
// (Vercel es Hobby = solo crons diarios), igual que el cron de Meta.
// Inyecta Authorization: Bearer CRON_SECRET.
//
// BUGFIX (regresión de la migración multi-tenant, no hardening rutinario): runInstagramSync
// ahora exige tenantId — filtra/estampa tenant_id en ig_media/ig_account_daily/ig_audience/
// fb_media/ig_conversations_daily/youtube_uploads, que son NOT NULL en esas tablas. Vercel Cron
// pega a una única URL estática, así que este handler recorre TODAS las subcuentas activas y
// corre la sync una vez por cada una (mismo patrón que cron/monthly), cargando primero las
// credenciales de Instagram de ESA subcuenta vía ensureConfig(tenantId).
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  try {
    const sb = clienteServicio()
    const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
    if (tenantsErr) throw new Error(tenantsErr.message)

    // Vercel Hobby corta a 60s: en el cron sincronizamos solo los media recientes
    // (los antiguos ya están backfilleados y sus métricas apenas cambian) y en modo
    // light (FB solo views, sin summaries por reel). Snapshot de cuenta + demografía
    // se refrescan siempre. El backfill completo se hace en local.
    const perTenant: Record<string, unknown> = {}
    // El tiempo se reparte solo entre las subcuentas con Instagram y nunca por debajo del mínimo útil. Repartido entre
    // todas, al dar de alta la sexta tocaban 7,5 s a cada una y ninguna se sincronizaba (19 al 26-dic-2026).
    // Config EXPLÍCITA por subcuenta: con process.env, una sin token heredaba el de la anterior.
    const conInstagram = (
      await Promise.all(
        (tenants || []).map(async (tn) => ({ ...tn, cfg: await getTenantConfigWithFallback(tn.id, true) }))
      )
    ).filter((tn) => clavesQueFaltan(CLAVES, tn.cfg).length === 0)
    const caben = cuantasCaben(PRESUPUESTO_MS, MINIMO_MS, conInstagram.length)
    const ultima = new Map<string, string>()
    if (caben < conInstagram.length) {
      const { data, error } = await sb
        .from('integration_sync_runs')
        .select('tenant_id, started_at')
        .eq('job', 'instagram')
        .order('started_at', { ascending: false })
        .limit(1000)
      if (error) throw new Error(error.message)
      for (const run of data ?? []) if (!ultima.has(run.tenant_id)) ultima.set(run.tenant_id, run.started_at)
    }
    const turno = porAntiguedad(conInstagram, ultima)
    for (const tn of turno.slice(caben)) {
      console.warn(`[cron/instagram] ${tn.slug} queda para la siguiente pasada`)
      perTenant[tn.slug] = { omitida: true, motivo: 'Sin tiempo en esta pasada: va primera en la siguiente' }
    }
    const presupuesto = crearPresupuestoCron(PRESUPUESTO_MS, Date.now(), caben)
    let indice = -1
    for (const tn of turno.slice(0, caben)) {
      indice++
      const { cfg } = tn
      const cuota = presupuesto.cuotas[indice]
      if (!cuota || cuotaAgotada(cuota.deadlineMs, Date.now())) {
        perTenant[tn.slug] = { omitida: true, motivo: 'Presupuesto global del cron agotado' }
        continue
      }
      // El veredicto de «Comprobar ahora» se guarda ANTES de sincronizar: si la función se corta por
      // tiempo a mitad de la sincronización, el estado ya está registrado. Sin esto, «Sin comprobar»
      // duraba hasta que alguien pulsaba «Probar».
      await comprobarYGuardar(sb, tn.id, 'instagram', () => comprobarSaludInstagram(cfg), 8_000)
      try {
        perTenant[tn.slug] = await recordSyncRun(
          sb,
          {
            tenantId: tn.id,
            provider: 'instagram',
            job: 'instagram',
            trigger: 'cron',
            secrets: [cfg.INSTAGRAM_ACCESS_TOKEN, cfg.META_ACCESS_TOKEN, cfg.META_APP_SECRET],
            // Sin credenciales no se ejecuta NI se registra: una subcuenta que no usa este
            // proveedor está sin configurar, no averiada (S0.7 §3.5).
            requiere: { claves: CLAVES, cfg },
          },
          () =>
            runInstagramSync(sb, tn.id, cfg, {
              mediaLimit: 25,
              light: true,
              presupuestoMs: Math.min(40_000, Math.max(0, cuota.deadlineMs - Date.now())),
            }),
          (r) => ({
            rowsWritten: r.mediaSynced,
            // Guardar los seguidores y ninguna publicación no es una pasada buena: así salió «ok» el 24-dic.
            failures:
              r.mediaPendientes > 0 && r.mediaSynced === 0
                ? [...r.failures, 'No dio tiempo a actualizar las publicaciones']
                : r.failures,
            detail: {
              pendientes: r.mediaPendientes,
              fbReels: r.fbReelsSynced,
              seguidores: r.followers,
              youtube: r.youtubeUploaded,
            },
          })
        )
      } catch (e) {
        perTenant[tn.slug] = {
          error: e instanceof Error ? e.message : 'Error al sincronizar',
          omitida: e instanceof SyncBusyError || e instanceof SyncOmitidaError,
        }
      }
    }
    return NextResponse.json({ ok: true, tenants: perTenant })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error al sincronizar con Instagram'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
