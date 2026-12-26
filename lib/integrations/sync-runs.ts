// Historial de ejecuciones de las sincronizaciones: quién corrió, cuándo, con qué resultado y —
// sobre todo — con qué error si falló.
//
// POR QUÉ EXISTE. El panel mandaba "revisa el último error del sync" y ese error no se guardaba en
// ningún sitio: una sync de Meta que fallaba por credenciales dejaba `campaigns` vacía y el panel
// solo sabía decir "está vacía". Con esto, "vacía" pasa a tener causa: nunca se ejecutó, falló con
// este mensaje, o corrió bien y el proveedor no devolvió nada.
//
// Dos reglas duras:
//   · Nada de credenciales en el historial. `redactSecrets` limpia el mensaje ANTES de guardarlo.
//   · Si la tabla no existe (migración sin aplicar), la sync NO se cae: se ejecuta sin historial.
import type { SupabaseClient } from '@supabase/supabase-js'
import { cuantasCaben } from '@/lib/perf/presupuesto-cron'

type SyncRunStatus = 'running' | 'ok' | 'error' | 'timeout'
export type SyncTrigger = 'cron' | 'manual' | 'historico'

export type SyncRunSummary = {
  job: string
  provider: string
  status: SyncRunStatus
  trigger: SyncTrigger
  startedAt: string
  finishedAt: string | null
  rowsWritten: number | null
  errorCode: string | null
  errorMessage: string | null
}

/** Una ejecución "en curso" más vieja que esto se da por muerta (la lambda se corta a los 60 s: margen amplio). */
const STALE_RUN_MS = 30 * 60 * 1000

/** Códigos por los que MERECE la pena reintentar: el fallo es del transporte, no de la petición. */
const RETRYABLE_CODES = new Set(['limite_de_uso', 'red', 'timeout'])

export function isRetryableCode(code: string | undefined | null): boolean {
  return !!code && RETRYABLE_CODES.has(code)
}

/**
 * Borra del texto cualquier credencial que se le pase, además de los patrones que delatan un token
 * incrustado en una URL. Un mensaje de error es lo más fácil de filtrar a un log: la Graph API pone
 * el `access_token` en el query string, así que cualquier error que arrastre la URL lo lleva dentro.
 */
export function redactSecrets(message: string, secrets: Array<string | undefined | null> = []): string {
  let out = message ?? ''
  for (const s of secrets) {
    const value = (s ?? '').trim()
    if (value.length < 8) continue // un valor cortísimo no es una credencial y borrarlo destrozaría el texto
    out = out.split(value).join('[oculto]')
  }
  // Credenciales en query string o cabeceras, incluso si no nos las pasaron.
  out = out.replace(
    /(access_token|appsecret_proof|api_key|apikey|token|secret|authorization)=[^&\s"']+/gi,
    '$1=[oculto]'
  )
  out = out.replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{6,}/g, '[oculto]')
  out = out.replace(/\bBearer\s+[A-Za-z0-9._\-]{8,}/gi, 'Bearer [oculto]')
  return out
}

/** Lo que una sync reporta de sí misma al terminar. `failures` = fallos parciales (no todo o nada). */
export type SyncOutcome = {
  rowsWritten?: number | null
  failures?: string[]
  /** Código de error real (p. ej. limite_de_uso) cuando hay fallos parciales. */
  errorCode?: string
  detail?: Record<string, unknown>
}

/**
 * La subcuenta no tiene las credenciales que esta sincronización necesita, así que NO se ejecuta y
 * —esto es lo importante— NO se registra ninguna ejecución.
 *
 * POR QUÉ NO SE REGISTRA. Antes se intentaba igual y el proveedor respondía "falta el token": una
 * fila `error` por subcuenta y por pasada, 19 en catorce días, todas esperadas (la subcuenta propia
 * y la de pruebas no usan Meta ni Instagram). Un error de configuración previsible que se apunta
 * como avería esconde las averías de verdad, que es justo lo contrario de para lo que existe este
 * historial (S0.7 §3.5). El panel ya sabe decir "sin credenciales" mirando la configuración: no
 * necesita que nadie falle para enterarse.
 */
export class SyncOmitidaError extends Error {
  readonly code = 'sin_credenciales'
  readonly faltan: string[]
  constructor(job: string, faltan: string[]) {
    super(`${job}: esta subcuenta no tiene ${faltan.join(', ')}, así que no se sincroniza.`)
    this.name = 'SyncOmitidaError'
    this.faltan = faltan
  }
}

/**
 * Claves de configuración que faltan. Una entrada de tipo lista significa "cualquiera de estas"
 * (Instagram funciona con su token propio o con el de Meta). Devuelve NOMBRES de claves, nunca
 * valores: este resultado acaba en un mensaje y en la pantalla.
 */
export function clavesQueFaltan(
  requeridas: Array<string | string[]>,
  cfg: Record<string, string | undefined>
): string[] {
  const tiene = (k: string) => !!cfg[k]?.trim()
  const faltan: string[] = []
  for (const req of requeridas) {
    if (Array.isArray(req)) {
      if (!req.some(tiene)) faltan.push(req.join(' o '))
    } else if (!tiene(req)) {
      faltan.push(req)
    }
  }
  return faltan
}

/**
 * Parte las subcuentas en las que tienen todas las claves de la integración y las que no. Las que
 * no las tienen son una omisión declarada (no avería) y no gastan turno del cron.
 */
export function partirPorClaves<T extends { cfg: Record<string, string | undefined> }>(
  items: T[],
  claves: Array<string | string[]>
): { conClaves: T[]; sinClaves: T[] } {
  const conClaves: T[] = []
  const sinClaves: T[] = []
  for (const it of items) {
    if (clavesQueFaltan(claves, it.cfg).length === 0) conClaves.push(it)
    else sinClaves.push(it)
  }
  return { conClaves, sinClaves }
}

export class SyncBusyError extends Error {
  readonly code = 'ya_en_curso'
  constructor(job: string) {
    super(`Ya hay una sincronización de ${job} en curso. Espera a que termine.`)
    this.name = 'SyncBusyError'
  }
}

function codeOf(err: unknown): string | null {
  const code = (err as { code?: unknown })?.code
  return typeof code === 'string' ? code : null
}

/**
 * Barrido GLOBAL de ejecuciones colgadas: cierra como 'timeout' cualquier 'running' más viejo que
 * STALE_RUN_MS, en TODAS las subcuentas y jobs. Nota en el propio error_message (visible en el
 * panel de salud): nadie tiene que cerrar a mano un run que una lambda muerta dejó 'running' —
 * el caso meta-ads de 2026-09-21 (2h21m en 'running' porque su job no volvió a correr y el
 * barrido viejo solo limpiaba el camino del job que se lanzaba).
 *
 * Se dispara desde cada sync (recordSyncRun) y desde la lectura del panel (lastRunsByJob): cualquier
 * punto de entrada limpia antes de trabajar. Llamar con .catch(() => {}): fallar el barrido jamás
 * debe romper la operación que lo invoca.
 */
export async function reclaimAllStaleRuns(sb: SupabaseClient): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_RUN_MS).toISOString()
  const { error } = await sb
    .from('integration_sync_runs')
    .update({
      status: 'timeout',
      // `finished_at` se queda a NULL A PROPÓSITO. El barrido no sabe cuándo murió la función: solo
      // que ya no está. Sellar aquí la hora del barrido producía duraciones de hasta 24 h para
      // pasadas que duraron 60 s (S0.7 §3.6), y una cifra inventada es peor que un hueco. El
      // cerrojo de "una sola en curso" es parcial sobre status='running', así que con el estado ya
      // basta para liberarlo.
      finished_at: null,
      error_code: 'timeout',
      error_message:
        'La ejecución se cortó antes de terminar (se agotó el tiempo de la función). Cerrado automáticamente por el barrido de colgados; no se sabe cuánto duró.',
    })
    .eq('status', 'running')
    .lt('started_at', cutoff)
  // Si el barrido falla, las ejecuciones colgadas siguen bloqueando el cerrojo de "una sola en
  // curso" y nadie se entera — quien llama ya la invoca con .catch(() => {}), así que esto es
  // lo único que deja rastro.
  if (error) console.warn('[sync-runs] el barrido de ejecuciones colgadas falló:', error.message)
}

/**
 * Ejecuta `work` dejando constancia de la ejecución. Devuelve lo que devuelva `work`.
 *
 * · Si ya hay otra ejecución del mismo job en curso, lanza `SyncBusyError` sin ejecutar nada.
 * · Si `work` lanza, guarda el error (redactado) y vuelve a lanzar: quien llama decide el HTTP.
 * · Si `work` devuelve fallos parciales, la ejecución queda como 'error' PERO no se pierde lo escrito.
 */
export async function recordSyncRun<T>(
  sb: SupabaseClient,
  spec: {
    tenantId: string
    provider: string
    job: string
    trigger: SyncTrigger
    /** Credenciales a redactar de cualquier mensaje antes de guardarlo. */
    secrets?: Array<string | undefined | null>
    /**
     * Claves que esta subcuenta necesita para que la pasada tenga sentido. Si falta alguna, se
     * lanza `SyncOmitidaError` SIN abrir ejecución: una subcuenta que no usa el proveedor no está
     * averiada (ver `SyncOmitidaError`).
     */
    requiere?: { claves: Array<string | string[]>; cfg: Record<string, string | undefined> }
  },
  work: () => Promise<T>,
  outcome?: (result: T) => SyncOutcome
): Promise<T> {
  const scrub = (msg: string) => redactSecrets(msg, spec.secrets).slice(0, 2000)
  if (spec.requiere) {
    const faltan = clavesQueFaltan(spec.requiere.claves, spec.requiere.cfg)
    if (faltan.length > 0) throw new SyncOmitidaError(spec.job, faltan)
  }
  await reclaimAllStaleRuns(sb).catch(() => {})

  const { data: started, error: startErr } = await sb
    .from('integration_sync_runs')
    .insert({
      tenant_id: spec.tenantId,
      provider: spec.provider,
      job: spec.job,
      status: 'running',
      trigger: spec.trigger,
    })
    .select('id')
    .single()

  // 23505 = violación de unique → el cerrojo: ya hay una ejecución en curso.
  if (startErr?.code === '23505') throw new SyncBusyError(spec.job)
  // Cualquier otro fallo al abrir el historial (tabla sin migrar, permisos) NO debe impedir la
  // sincronización: se ejecuta sin registro y se deja constancia en el log del servidor.
  const runId = started?.id as string | undefined
  if (!runId) {
    if (startErr) console.warn(`[sync-runs] no se pudo registrar la ejecución de ${spec.job}: ${startErr.message}`)
    return work()
  }

  const finish = async (fields: Record<string, unknown>) => {
    const { error } = await sb
      .from('integration_sync_runs')
      .update({ finished_at: new Date().toISOString(), ...fields })
      .eq('id', runId)
    // Si esto falla, la ejecución se queda en 'running' y el cerrojo de "una sola en curso"
    // bloquea el próximo sync hasta que el barrido de colgados la cierre (STALE_RUN_MS).
    if (error) console.warn(`[sync-runs] no se pudo cerrar la ejecución ${runId}:`, error.message)
  }

  try {
    const result = await work()
    const summary = outcome?.(result) ?? {}
    const failures = summary.failures ?? []
    await finish({
      status: failures.length > 0 ? 'error' : 'ok',
      rows_written: summary.rowsWritten ?? null,
      error_code: failures.length > 0 ? (summary.errorCode ?? 'escritura_parcial') : null,
      error_message: failures.length > 0 ? scrub(failures[0]) : null,
      detail: { ...(summary.detail ?? {}), fallos: failures.length ? failures.slice(0, 20).map(scrub) : undefined },
    })
    return result
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error desconocido'
    await finish({ status: 'error', error_code: codeOf(err), error_message: scrub(message) })
    throw err
  }
}

type RunRow = {
  job: string
  provider: string
  status: SyncRunStatus
  trigger: SyncTrigger
  started_at: string
  finished_at: string | null
  rows_written: number | null
  error_code: string | null
  error_message: string | null
}

function toSummary(row: RunRow): SyncRunSummary {
  return {
    job: row.job,
    provider: row.provider,
    status: row.status,
    trigger: row.trigger,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    rowsWritten: row.rows_written,
    errorCode: row.error_code,
    errorMessage: row.error_message,
  }
}

/**
 * Última vez que corrió cada subcuenta para este job (para el turno rotatorio de los crons: las
 * que llevan más tiempo sin hacerse van primero). Un fallo de lectura lanza: sin historial no se
 * puede decidir el turno y adivinar dejaría siempre fuera a las mismas.
 */
export async function ultimasEjecuciones(sb: SupabaseClient, job: string): Promise<Map<string, string>> {
  const { data, error } = await sb
    .from('integration_sync_runs')
    .select('tenant_id, started_at, status')
    .eq('job', job)
    .order('started_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(`No se pudo leer el último turno de ${job}: ${error.message}`)
  const ultima = new Map<string, string>()
  // Una omisión por falta de tiempo (status 'omitida') no es una pasada hecha: si contara como
  // turno, la subcuenta omitida iría la ÚLTIMA en la pasada siguiente en vez de la primera.
  for (const run of (data ?? []) as { tenant_id: string; started_at: string; status?: string }[]) {
    if (run.status === 'omitida') continue
    if (!ultima.has(run.tenant_id)) ultima.set(run.tenant_id, run.started_at)
  }
  return ultima
}

/**
 * Deja registro en el historial de que una subcuenta no entró en el turno de esta pasada por falta
 * de tiempo (no es un fallo: va primera en la siguiente). Mejor esfuerzo: si la tabla aún no admite
 * el estado 'omitida' o falla la escritura, la pasada del cron sigue igual.
 */
export async function registrarOmitidasPorTiempo(
  sb: SupabaseClient,
  spec: { provider: string; job: string; omitidas: Array<{ id: string }>; motivo: string }
): Promise<void> {
  if (spec.omitidas.length === 0) return
  const ahora = new Date().toISOString()
  const filas = spec.omitidas.map((tn) => ({
    tenant_id: tn.id,
    provider: spec.provider,
    job: spec.job,
    status: 'omitida',
    trigger: 'cron',
    started_at: ahora,
    finished_at: ahora,
    rows_written: 0,
    error_code: 'sin_tiempo',
    error_message: spec.motivo,
    detail: { omitida: true, motivo: spec.motivo },
  }))
  const { error } = await sb.from('integration_sync_runs').insert(filas)
  if (error)
    console.warn(`[sync-runs] no se pudieron registrar ${filas.length} omisiones de ${spec.job}: ${error.message}`)
}

/**
 * Historial de turno solo cuando hace falta: si caben todas las subcuentas elegibles no se lee la
 * tabla. Con más subcuentas que turnos, las que llevan más tiempo sin hacerse van primero.
 */
export async function ultimasEjecucionesSiHaceFalta(
  sb: SupabaseClient,
  job: string,
  nElegibles: number,
  presupuestoMs: number,
  minimoMs: number
): Promise<Map<string, string>> {
  if (!job || cuantasCaben(presupuestoMs, minimoMs, nElegibles) >= nElegibles) return new Map()
  return ultimasEjecuciones(sb, job)
}

/**
 * Última ejecución de cada job de una subcuenta. `{}` solo si la tabla todavía no existe; cualquier
 * otro fallo lanza para que el panel no pinte «nunca ejecutada» cuando en realidad no pudo leer.
 */
export async function lastRunsByJob(
  sb: SupabaseClient,
  tenantId: string
): Promise<Record<string, SyncRunSummary | null>> {
  // El panel es el espejo del estado de las syncs: barre colgados ANTES de leer, para que un run
  // muerto no aparezca 'running' para siempre. Si el barrido falla, la lectura sigue igual.
  await reclaimAllStaleRuns(sb).catch(() => {})
  const { data, error } = await sb
    .from('integration_sync_runs')
    .select('job,provider,status,trigger,started_at,finished_at,rows_written,error_code,error_message')
    .eq('tenant_id', tenantId)
    .order('started_at', { ascending: false })
    .limit(300)
  if (error) {
    const code = (error as { code?: string }).code
    const tablaAusente = code === '42P01' || /no existe|does not exist|relation .* does not exist/i.test(error.message)
    if (tablaAusente) return {}
    throw new Error(`No se pudo leer el historial de sincronizaciones: ${error.message}`)
  }
  if (!data) return {}
  const out: Record<string, SyncRunSummary | null> = {}
  for (const row of data as RunRow[]) {
    // La omisión por falta de tiempo no es una pasada: no puede tapar la última ejecución real.
    if ((row.status as string) === 'omitida') continue
    if (!out[row.job]) out[row.job] = toSummary(row)
  }
  return out
}

/**
 * Últimas ejecuciones REALES de cada job (sin las omisiones por falta de tiempo), para que Salud de
 * datos pueda mirar dos pasadas seguidas y no solo la última. Mismo criterio de error que
 * `lastRunsByJob`.
 */
export async function historialPorJob(
  sb: SupabaseClient,
  tenantId: string,
  porJob = 2
): Promise<Record<string, SyncRunSummary[]>> {
  await reclaimAllStaleRuns(sb).catch(() => {})
  const { data, error } = await sb
    .from('integration_sync_runs')
    .select('job,provider,status,trigger,started_at,finished_at,rows_written,error_code,error_message')
    .eq('tenant_id', tenantId)
    .order('started_at', { ascending: false })
    .limit(300)
  if (error) {
    const code = (error as { code?: string }).code
    const tablaAusente = code === '42P01' || /no existe|does not exist|relation .* does not exist/i.test(error.message)
    if (tablaAusente) return {}
    throw new Error(`No se pudo leer el historial de sincronizaciones: ${error.message}`)
  }
  if (!data) return {}
  const out: Record<string, SyncRunSummary[]> = {}
  for (const row of data as RunRow[]) {
    if ((row.status as string) === 'omitida') continue
    const lista = (out[row.job] ??= [])
    if (lista.length < porJob) lista.push(toSummary(row))
  }
  return out
}
