import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getTenantConfigWithFallback } from '@/lib/config'
import { leerTodas } from '@/lib/supabase/paginate'
import { recordSyncRun, SyncBusyError } from '@/lib/integrations/sync-runs'
import { getInstagramConfig } from '@/lib/instagram/client'
import { pasadaOficial, perfilesDelRadar } from '@/lib/social/radar-oficial'
import { createResearchJob, getApifyConfig, reconcileResearchJobs } from '@/lib/social/apify'
import {
  isRadarAutoEnabled,
  parseRadarUsernames,
  radarDailyDedupeScope,
  RADAR_AUTO_JOB,
  RADAR_AUTO_MAX_JOBS_PER_RUN,
  sortTenantsByOldestRun,
} from '@/lib/social/radar-auto'

export const runtime = 'nodejs'
export const maxDuration = 60

type Tenant = { id: string; slug: string }
type Prepared = { tenant: Tenant; cfg: NonNullable<ReturnType<typeof getApifyConfig>>; usernames: string[] }

function svc(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function launchRadar(sb: SupabaseClient, prepared: Prepared) {
  const { tenant, cfg, usernames } = prepared
  return recordSyncRun(
    sb,
    {
      tenantId: tenant.id,
      provider: 'apify',
      job: RADAR_AUTO_JOB,
      trigger: 'cron',
      secrets: [cfg.token],
    },
    async () => {
      // El webhook sigue siendo la vía rápida. Esta conciliación bounded recupera runs terminales
      // si Apify no pudo entregarlo y, al reutilizar el mismo procesador idempotente, no duplica
      // datos ni lanza un segundo Actor.
      const reconciliation = await reconcileResearchJobs(sb, cfg, tenant.id)
      const result = await createResearchJob(
        sb,
        tenant.id,
        'instagram',
        { usernames, resultsLimit: cfg.resultsLimit, jobType: 'profile' },
        cfg,
        { dedupeScope: radarDailyDedupeScope() }
      )
      if (!result.ok) {
        if (result.code === 'limites') {
          return { deferred: true, reused: false, jobId: null, profiles: usernames.length, reconciliation }
        }
        throw Object.assign(new Error(result.error), { code: result.code })
      }
      return { ...result, deferred: false, profiles: usernames.length, reconciliation }
    },
    (result) => ({
      rowsWritten: null,
      detail: {
        jobId: result.jobId,
        profiles: result.profiles,
        asynchronous: true,
        deferred: result.deferred,
        reconciliation: result.reconciliation,
      },
    })
  )
}

/** ¿Se leyó por la conexión oficial? `false` si la subcuenta no la tiene o no pudo leer ningún perfil. */
async function leerOficial(sb: SupabaseClient, tenant: Tenant, local: Record<string, string>, plazo: number) {
  try {
    const env = await getTenantConfigWithFallback(tenant.id, true)
    const cfg = getInstagramConfig(env)
    if (!cfg) return false
    const usuarios = await perfilesDelRadar(sb, tenant.id, { ...local, IG_HANDLE: env.IG_HANDLE })
    if (!usuarios.length) return false
    const r = await pasadaOficial(sb, tenant.id, cfg, usuarios, plazo, 'cron')
    // Sin tiempo para esta subcuenta no es un fallo: irá la primera mañana. No se paga Apify por eso.
    return r.leidos.length > 0 || r.fallidos.length === 0
  } catch (e) {
    if (e instanceof SyncBusyError) return true
    console.warn('[cron/social-radar] lectura oficial fallida:', e instanceof Error ? e.message : e)
    return false
  }
}

// Comprobación diaria de Radar. Primero se lee por la conexión oficial de Instagram, sin coste. Solo si no pudo leer a
// nadie se recurre a Apify. El workflow puede invocar esta ruta sin coste: un Actor solo se
// lanza cuando LA SUBCUENTA ha activado APIFY_RADAR_AUTO_ENABLED y ha declarado perfiles. La flag
// se lee sin fallback de entorno para que una variable global nunca active gastos a todos los tenants.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const sb = svc()
  const plazo = Date.now() + 50_000
  const [
    { data: tenants, error: tenantsError },
    { data: runs, error: runsError },
    { data: radarSettings, error: settingsError },
    { data: seguidos, error: seguidosError },
  ] = await Promise.all([
    sb.from('tenants').select('id, slug').eq('status', 'active'),
    sb
      .from('integration_sync_runs')
      .select('tenant_id, started_at')
      .eq('job', RADAR_AUTO_JOB)
      .order('started_at', { ascending: false })
      .limit(500),
    sb
      .from('integration_settings')
      .select('tenant_id, key, value')
      .in('key', ['APIFY_RADAR_AUTO_ENABLED', 'APIFY_RADAR_USERNAMES']),
    leerTodas(() => sb.from('ig_competitors').select('tenant_id').order('id')),
  ])
  if (tenantsError || runsError || settingsError || seguidosError) {
    return NextResponse.json({ error: 'No se pudo preparar el Radar automático' }, { status: 500 })
  }

  const lastRunAt = new Map<string, string>()
  for (const run of runs || []) {
    if (!lastRunAt.has(run.tenant_id)) lastRunAt.set(run.tenant_id, run.started_at)
  }
  const localSettings = new Map<string, Record<string, string>>()
  for (const setting of radarSettings || []) {
    const current = localSettings.get(setting.tenant_id) || {}
    if (setting.value) current[setting.key] = setting.value
    localSettings.set(setting.tenant_id, current)
  }

  const prepared: Prepared[] = []
  let incomplete = 0
  let deferred = 0
  const orderedTenants = sortTenantsByOldestRun((tenants || []) as Tenant[], lastRunAt)
  const siguePerfiles = new Set((seguidos || []).map((s) => s.tenant_id as string))
  const permiteGasto = (id: string) => isRadarAutoEnabled(localSettings.get(id)?.APIFY_RADAR_AUTO_ENABLED)
  const conRadar = orderedTenants.filter((tenant) => permiteGasto(tenant.id) || siguePerfiles.has(tenant.id))
  let oficiales = 0
  const enabledTenants: Tenant[] = []
  for (const tenant of conRadar) {
    const leido = await leerOficial(sb, tenant, localSettings.get(tenant.id) || {}, plazo)
    if (leido) oficiales++
    else if (permiteGasto(tenant.id)) enabledTenants.push(tenant)
  }
  for (const tenant of enabledTenants) {
    if (prepared.length >= RADAR_AUTO_MAX_JOBS_PER_RUN) {
      deferred++
      continue
    }
    // La preferencia que autoriza gasto es exclusivamente tenant-local; token y actor sí pueden
    // usar el fallback global existente para conservar compatibilidad con instalaciones antiguas.
    const local = localSettings.get(tenant.id) || {}
    const env = await getTenantConfigWithFallback(tenant.id, true)
    const cfg = getApifyConfig(env)
    const usernames = cfg
      ? parseRadarUsernames(local.APIFY_RADAR_USERNAMES, [env.IG_HANDLE], cfg.maxProfilesPerRun)
      : []
    if (!cfg || !usernames.length) {
      incomplete++
      continue
    }
    prepared.push({ tenant, cfg, usernames })
  }

  const settled = await Promise.allSettled(prepared.map((item) => launchRadar(sb, item)))
  let launched = 0
  let reused = 0
  let failed = 0
  let busy = 0
  settled.forEach((result) => {
    if (result.status === 'fulfilled') {
      if (result.value.deferred) busy++
      else if (result.value.reused) reused++
      else launched++
      return
    }
    if (result.reason instanceof SyncBusyError) busy++
    else failed++
  })

  // Los jobs reutilizados se cuentan aparte. No se expone ningún tenant, token, runId o URL en
  // el response que queda registrado por GitHub Actions.
  return NextResponse.json(
    {
      ok: failed === 0,
      checked: (tenants || []).length,
      oficiales,
      eligible: prepared.length,
      launched,
      reused,
      busy,
      failed,
      skipped: { disabled: orderedTenants.length - conRadar.length, incomplete, deferred },
      cap: RADAR_AUTO_MAX_JOBS_PER_RUN,
    },
    { status: failed > 0 ? 500 : 200 }
  )
}
