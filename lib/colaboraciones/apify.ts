// Lanzamiento y procesado de búsquedas de colaboraciones con actores de Apify.
//
// Igual que la capa de investigación social (lib/social/apify.ts): el token es por subcuenta
// (Integraciones, con fallback a env), los actores son configurables y el resultado se normaliza
// a un modelo propio. Lo que devuelve un actor nunca se guarda en bruto: solo los campos
// normalizados mínimos de `colab_prospects`.

import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ApifyService, apifyFinalStatus, type ApifyFinalStatus, type ApifyRun } from '@/lib/social/apify'
import {
  LIMITES_COLAB,
  consultaDeBusqueda,
  consultaWebDeBusqueda,
  expandirItemsApify,
  normalizarProspecto,
  type BusquedaColaborador,
  type PlataformaColab,
  type ProspectoNormalizado,
  type TipoColaborador,
} from './tipos'

export const ACTORES_POR_DEFECTO: Record<PlataformaColab, string> = {
  youtube: 'influencer-data/influencer-search',
  instagram: 'influencer-data/influencer-search',
  tiktok: 'influencer-data/influencer-search',
  linkedin: 'bebity/linkedin-premium-actor',
  google_maps: 'compass/crawler-google-places',
  podcast: 'apify/google-search-scraper',
  empleo: 'automatic/linkedin-jobs-scraper',
  web: 'apify/google-search-scraper',
}

export const CLAVES_ACTOR: Record<PlataformaColab, string> = {
  youtube: 'APIFY_COLAB_YOUTUBE_ACTOR_ID',
  instagram: 'APIFY_COLAB_INSTAGRAM_ACTOR_ID',
  tiktok: 'APIFY_COLAB_TIKTOK_ACTOR_ID',
  linkedin: 'APIFY_COLAB_LINKEDIN_ACTOR_ID',
  google_maps: 'APIFY_COLAB_GOOGLE_MAPS_ACTOR_ID',
  podcast: 'APIFY_COLAB_PODCAST_ACTOR_ID',
  empleo: 'APIFY_COLAB_EMPLEO_ACTOR_ID',
  web: 'APIFY_COLAB_WEB_ACTOR_ID',
}

export type ColabApifyConfig = {
  token: string
  actores: Record<PlataformaColab, string>
}

export function getColabApifyConfig(
  env: Record<string, string | undefined> | null | undefined
): ColabApifyConfig | null {
  const token = env?.APIFY_API_TOKEN?.trim()
  if (!token) return null
  const actores = {} as Record<PlataformaColab, string>
  for (const plataforma of Object.keys(CLAVES_ACTOR) as PlataformaColab[]) {
    actores[plataforma] = env?.[CLAVES_ACTOR[plataforma]]?.trim() || ACTORES_POR_DEFECTO[plataforma]
  }
  return { token, actores }
}

function sinVacios(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue
    out[k] = v
  }
  return out
}

function codigoPais(valor: string): string | undefined {
  return /^[a-z]{2}$/i.test(valor) ? valor.toLowerCase() : undefined
}

function codigoIdioma(valor: string): string | undefined {
  return /^[a-z]{2}(-[a-z]{2})?$/i.test(valor) ? valor.toLowerCase() : undefined
}

/** Input del actor por plataforma. Los defaults conocidos se ajustan al esquema de cada uno. */
export function construirInputApify(busqueda: BusquedaColaborador): Record<string, unknown> {
  const consulta = consultaDeBusqueda(busqueda)
  const lugar = [busqueda.ciudad, busqueda.pais].filter(Boolean).join(', ')
  const idioma = codigoIdioma(busqueda.idioma) || 'es'

  if (busqueda.plataforma === 'instagram' || busqueda.plataforma === 'tiktok' || busqueda.plataforma === 'youtube') {
    return sinVacios({
      platform: busqueda.plataforma,
      keywords: consulta,
      followersMin: busqueda.seguidoresMin ?? undefined,
      followersMax: busqueda.seguidoresMax ?? undefined,
      creatorLanguage: codigoIdioma(busqueda.idioma),
      audienceLocations: busqueda.pais ? [busqueda.pais] : undefined,
      maxResults: busqueda.limite,
    })
  }

  if (busqueda.plataforma === 'linkedin') {
    return sinVacios({
      action: 'get-profiles',
      keywords: [consulta],
      jobTitle: busqueda.cargo || undefined,
      location: busqueda.pais ? [lugar || busqueda.pais] : undefined,
      limit: busqueda.limite,
    })
  }

  if (busqueda.plataforma === 'google_maps') {
    return sinVacios({
      searchStringsArray: [consulta],
      locationQuery: lugar || undefined,
      maxCrawledPlacesPerSearch: busqueda.limite,
      language: idioma,
      skipClosedPlaces: true,
    })
  }

  if (busqueda.plataforma === 'empleo') {
    return sinVacios({
      keywords: consulta,
      location: lugar || undefined,
      maxItems: busqueda.limite,
      datePosted: 'pastMonth',
    })
  }

  return sinVacios({
    queries: consultaWebDeBusqueda(busqueda),
    resultsPerPage: Math.min(busqueda.limite, 100),
    maxPagesPerQuery: 1,
    countryCode: codigoPais(busqueda.pais),
    languageCode: idioma,
  })
}

export type CrearBusquedaResultado =
  | { ok: true; jobId: string; runId: string; reutilizado: boolean }
  | { ok: false; error: string; codigo: 'sin_configurar' | 'limites' | 'proveedor_error' }

export async function crearBusquedaColaborador(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  busqueda: BusquedaColaborador,
  cfg: ColabApifyConfig
): Promise<CrearBusquedaResultado> {
  const { count, error: countError } = await sb
    .from('colab_search_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .in('estado', ['pendiente', 'procesando'])
  if (countError) return { ok: false, error: 'No se pudo comprobar las búsquedas en curso', codigo: 'proveedor_error' }
  if ((count ?? 0) >= LIMITES_COLAB.maxConcurrentes) {
    return { ok: false, error: 'Ya hay búsquedas en curso: espera a que terminen', codigo: 'limites' }
  }

  const ventana = String(Math.floor(Date.now() / (10 * 60 * 1000)))
  const idempotencyKey = createHash('sha256')
    .update(`${tenantId}:${JSON.stringify(busqueda)}:${ventana}`)
    .digest('hex')

  const { data: job, error: insertError } = await sb
    .from('colab_search_jobs')
    .insert({
      tenant_id: tenantId,
      proveedor: 'apify',
      plataforma: busqueda.plataforma,
      tipo: busqueda.tipo,
      actor_id: cfg.actores[busqueda.plataforma],
      estado: 'pendiente',
      input_json: busqueda,
      idempotency_key: idempotencyKey,
      created_by: userId,
    })
    .select('id')
    .single()

  if (insertError?.code === '23505') {
    const { data: existente, error: readError } = await sb
      .from('colab_search_jobs')
      .select('id, run_id, estado')
      .eq('tenant_id', tenantId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()
    if (readError) return { ok: false, error: 'No se pudo recuperar la búsqueda ya lanzada', codigo: 'proveedor_error' }
    const reutilizable =
      existente?.run_id && ['pendiente', 'procesando', 'completada'].includes(String(existente.estado))
    if (reutilizable && existente?.run_id) {
      return { ok: true, jobId: existente.id, runId: existente.run_id, reutilizado: true }
    }
    return {
      ok: false,
      error: 'La misma búsqueda falló hace poco: cambia el tema o espera unos minutos',
      codigo: 'limites',
    }
  }
  if (insertError || !job) {
    return { ok: false, error: insertError?.message || 'No se pudo crear la búsqueda', codigo: 'proveedor_error' }
  }

  let run: ApifyRun | null = null
  const startedAt = new Date().toISOString()
  const guardarRun = async (actorRun: ApifyRun) => {
    const { data: guardado, error } = await sb
      .from('colab_search_jobs')
      .update({
        estado: 'procesando',
        run_id: actorRun.id,
        dataset_id: actorRun.defaultDatasetId || null,
        started_at: startedAt,
        error: null,
      })
      .eq('id', job.id)
      .eq('tenant_id', tenantId)
      .select('id')
      .maybeSingle()
    return !error && !!guardado
  }

  try {
    run = await ApifyService.runActor(cfg.actores[busqueda.plataforma], construirInputApify(busqueda), cfg.token)
    if (!run?.id) throw new Error('Apify devolvió un run sin identificador')
    if (!(await guardarRun(run))) throw new Error('No se pudo asociar el run de Apify a la búsqueda')
    return { ok: true, jobId: job.id, runId: run.id, reutilizado: false }
  } catch (e) {
    if (run?.id && (await guardarRun(run))) {
      return { ok: true, jobId: job.id, runId: run.id, reutilizado: false }
    }
    const mensaje = e instanceof Error ? e.message : 'Error del proveedor'
    const { error: failError } = await sb
      .from('colab_search_jobs')
      .update({ estado: 'fallida', error: mensaje, completed_at: new Date().toISOString() })
      .eq('id', job.id)
      .eq('tenant_id', tenantId)
    if (failError) console.error('No se pudo guardar el fallo de la búsqueda de colaboraciones:', failError.message)
    return { ok: false, error: mensaje, codigo: 'proveedor_error' }
  }
}

type JobColab = {
  id: string
  tenant_id: string
  plataforma: PlataformaColab
  tipo: TipoColaborador
  estado: string
  dataset_id: string | null
  started_at: string | null
}

export type ProcesarBusquedaResultado = { ok: boolean; jobId?: string; registros?: number; error?: string }

export async function procesarResultadoColab(
  sb: SupabaseClient,
  cfg: ColabApifyConfig,
  runId: string,
  opts?: { finalStatus?: ApifyFinalStatus; errorMessage?: string }
): Promise<ProcesarBusquedaResultado> {
  const { data: jobData, error: jobError } = await sb
    .from('colab_search_jobs')
    .select('id, tenant_id, plataforma, tipo, estado, dataset_id, started_at')
    .eq('proveedor', 'apify')
    .eq('run_id', runId)
    .maybeSingle()
  if (jobError) return { ok: false, error: 'No se pudo consultar la búsqueda' }
  if (!jobData) return { ok: false, error: 'run desconocido' }
  const job = jobData as JobColab
  if (job.estado === 'completada') return { ok: true, jobId: job.id, registros: 0 }

  const final = opts?.finalStatus || 'completed'
  if (final !== 'completed') {
    const { error } = await sb
      .from('colab_search_jobs')
      .update({
        estado: final === 'aborted' ? 'abortada' : 'fallida',
        error: opts?.errorMessage || null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('tenant_id', job.tenant_id)
    if (error) return { ok: false, error: 'No se pudo guardar el estado final de la búsqueda', jobId: job.id }
    return { ok: true, jobId: job.id, registros: 0 }
  }

  // Claim atómico con lease: un webhook duplicado no procesa el mismo dataset dos veces.
  const leaseMs = 5 * 60 * 1000
  if (job.estado === 'procesando' && job.started_at) {
    const edad = Date.now() - Date.parse(job.started_at)
    if (Number.isFinite(edad) && edad < leaseMs) {
      return { ok: false, error: 'La búsqueda ya está siendo procesada', jobId: job.id }
    }
  }
  const claimedAt = new Date().toISOString()
  let claim = sb
    .from('colab_search_jobs')
    .update({ estado: 'procesando', started_at: claimedAt, completed_at: null, error: null })
    .eq('id', job.id)
    .eq('tenant_id', job.tenant_id)
    .eq('estado', job.estado)
  claim = job.started_at ? claim.eq('started_at', job.started_at) : claim.is('started_at', null)
  const { data: claimed, error: claimError } = await claim.select('id').maybeSingle()
  if (claimError || !claimed) {
    return { ok: false, error: 'La búsqueda fue reclamada por otro proceso', jobId: job.id }
  }

  try {
    let datasetId = job.dataset_id || undefined
    if (!datasetId) {
      const run = await ApifyService.getRun(runId, cfg.token)
      datasetId = run.defaultDatasetId
      if (!datasetId) throw new Error('El run no tiene dataset')
    }
    const items = await ApifyService.fetchDatasetItems(datasetId, cfg.token, 1000)
    const expandidos = expandirItemsApify(items)
    const contexto = { plataforma: job.plataforma, tipo: job.tipo }
    const porClave = new Map<string, ProspectoNormalizado>()
    for (const item of expandidos) {
      const normalizado = normalizarProspecto(item, contexto)
      if (!normalizado) continue
      const previo = porClave.get(normalizado.dedupeKey)
      if (!previo) {
        porClave.set(normalizado.dedupeKey, normalizado)
      } else if (!previo.email && normalizado.email) {
        porClave.set(normalizado.dedupeKey, {
          ...previo,
          email: normalizado.email,
          emailOrigen: normalizado.emailOrigen,
        })
      }
    }

    const ahora = new Date().toISOString()
    let guardados = 0
    for (const p of porClave.values()) {
      const row: Record<string, unknown> = {
        tenant_id: job.tenant_id,
        job_id: job.id,
        plataforma: job.plataforma,
        tipo: job.tipo,
        nombre: p.nombre,
        handle: p.handle,
        url_perfil: p.urlPerfil,
        telefono: p.telefono,
        seguidores: p.seguidores,
        nicho: p.nicho,
        pais: p.pais,
        ciudad: p.ciudad,
        bio: p.bio,
        dedupe_key: p.dedupeKey,
        metadata_json: p.metadata,
        updated_at: ahora,
      }
      // No se envían estado/notas/fecha_contacto: un re-sync no pisa el trabajo manual.
      if (p.email) {
        row.email = p.email
        row.email_origen = p.emailOrigen
      }
      const { error: upError } = await sb
        .from('colab_prospects')
        .upsert(row, { onConflict: 'tenant_id,plataforma,dedupe_key' })
      if (upError) throw new Error(`No se pudo guardar el prospecto ${p.nombre}`)
      guardados++
    }

    const { data: completed, error: completionError } = await sb
      .from('colab_search_jobs')
      .update({
        estado: 'completada',
        resultados: guardados,
        error: null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('tenant_id', job.tenant_id)
      .eq('estado', 'procesando')
      .eq('started_at', claimedAt)
      .select('id')
      .maybeSingle()
    if (completionError || !completed) throw new Error('No se pudo confirmar la búsqueda completada')
    return { ok: true, jobId: job.id, registros: guardados }
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : 'Error procesando el dataset'
    const { error } = await sb
      .from('colab_search_jobs')
      .update({ estado: 'fallida', error: mensaje, completed_at: new Date().toISOString() })
      .eq('id', job.id)
      .eq('tenant_id', job.tenant_id)
      .eq('estado', 'procesando')
      .eq('started_at', claimedAt)
    if (error) console.error('No se pudo guardar el fallo de la búsqueda de colaboraciones:', error.message)
    return { ok: false, error: mensaje, jobId: job.id }
  }
}

export type ReconciliarBusquedasResumen = {
  revisadas: number
  completadas: number
  fallidas: number
  pendientes: number
  errores: number
}

/** Red de seguridad para runs cuyo webhook no llegó. Reutiliza el mismo procesador idempotente. */
export async function reconciliarBusquedasColab(
  sb: SupabaseClient,
  cfg: ColabApifyConfig,
  tenantId: string,
  maxJobs = 3
): Promise<ReconciliarBusquedasResumen> {
  const resumen: ReconciliarBusquedasResumen = {
    revisadas: 0,
    completadas: 0,
    fallidas: 0,
    pendientes: 0,
    errores: 0,
  }
  const { data: jobs, error } = await sb
    .from('colab_search_jobs')
    .select('id, run_id, created_at')
    .eq('tenant_id', tenantId)
    .eq('proveedor', 'apify')
    .in('estado', ['pendiente', 'procesando'])
    .order('created_at', { ascending: true })
    .limit(Math.min(Math.max(1, maxJobs), 5))
  if (error) throw new Error('No se pudieron consultar las búsquedas pendientes de Apify')

  for (const job of jobs || []) {
    const runId = job.run_id as string | null
    resumen.revisadas++
    if (!runId) {
      const edad = Date.now() - Date.parse(String(job.created_at))
      if (Number.isFinite(edad) && edad > 10 * 60 * 1000) {
        const { error: staleError } = await sb
          .from('colab_search_jobs')
          .update({
            estado: 'fallida',
            error: 'No se pudo asociar el run de Apify',
            completed_at: new Date().toISOString(),
          })
          .eq('id', job.id)
          .eq('tenant_id', tenantId)
          .eq('estado', 'pendiente')
        if (staleError) resumen.errores++
        else resumen.fallidas++
      } else {
        resumen.pendientes++
      }
      continue
    }
    try {
      const run = await ApifyService.getRun(runId, cfg.token)
      const finalStatus = apifyFinalStatus(run.status)
      if (!finalStatus) {
        resumen.pendientes++
        continue
      }
      const result = await procesarResultadoColab(sb, cfg, runId, {
        finalStatus,
        errorMessage: run.statusMessage || undefined,
      })
      if (!result.ok) {
        resumen.errores++
        continue
      }
      if (finalStatus === 'completed') resumen.completadas++
      else resumen.fallidas++
    } catch {
      // Un fallo de red no convierte un run válido en fallido; la próxima pasada lo reintenta.
      resumen.errores++
    }
  }
  return resumen
}
