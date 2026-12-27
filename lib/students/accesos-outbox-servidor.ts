import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfigWithFallback } from '@/lib/config'
import { getCompanyProfile } from '@/lib/contracts/company'
import { sendStudentOnboardingEmail } from '@/lib/email/resend'
import {
  fireCourseAccessWebhook,
  fireOnboardingWebhook,
  onboardingWebhookConfigured,
  type GhlEnv,
  type OnboardingWebhookPayload,
} from '@/lib/ghl'
import {
  esEventoAccesoOutbox,
  etiquetaEventoAcceso,
  trasFalloAcceso,
  type EstadoAccesoOutbox,
  type EventoAccesoOutbox,
} from './accesos-outbox'

// P8 — Outbox de accesos (servidor, service-role).
//
// Un fallo al avisar a la plataforma de formación se guarda en `student_access_outbox`. El cron
// diario y el botón «Reintentar ahora» reclaman la fila con un UPDATE condicional antes de enviar:
// dos ejecuciones a la vez no pueden mandar el mismo aviso dos veces. Un fallo posterior al envío
// puede repetir el webhook, pero el correo de accesos queda protegido por `contracts.accesos_enviados_at`.
// Supabase-js no lanza: todas las lecturas y escrituras comprueban `{ error }`.

const TABLA = 'student_access_outbox'
const MAX_ERROR = 500
/** Tiempo que una fila reclamada queda bloqueada para otro reintento (5 min). */
const LEASE_MS = 5 * 60_000
const CAMPOS_OUTBOX =
  'id, tenant_id, event, contract_id, sale_id, contact_id, payload, status, attempts, last_error, next_retry_at, sent_at, created_at'

type FilaOutbox = {
  id: string
  tenant_id: string
  event: string
  contract_id: string | null
  sale_id: string | null
  contact_id: string | null
  payload: unknown
  status: EstadoAccesoOutbox
  attempts: number
  last_error: string | null
  next_retry_at: string
  sent_at: string | null
  created_at: string
}

export type AvisoAcceso = {
  id: string
  evento: string
  etiqueta: string
  cliente: string | null
  error: string | null
  intentos: number
  estado: EstadoAccesoOutbox
  siguienteIntento: string | null
  creadoEn: string
}

export type DatosFalloAcceso = {
  tenantId: string
  event: EventoAccesoOutbox
  contractId?: string | null
  saleId?: string | null
  contactId?: string | null
  payload: Record<string, unknown>
  error: string
}

function recortar(texto: string): string {
  return texto.length > MAX_ERROR ? texto.slice(0, MAX_ERROR) : texto
}

function payloadDe(fila: FilaOutbox): Record<string, unknown> {
  return fila.payload && typeof fila.payload === 'object' ? (fila.payload as Record<string, unknown>) : {}
}

/**
 * Guarda un fallo de entrega. Si ya hay una fila pendiente o fallida para el mismo contrato o
 * (venta, evento), la actualiza en vez de duplicarla. Best-effort: nunca lanza.
 */
export async function registrarFalloAcceso(sb: SupabaseClient, datos: DatosFalloAcceso): Promise<boolean> {
  try {
    if (!esEventoAccesoOutbox(datos.event)) return false
    const esContrato = datos.event === 'contract.signed'
    if (esContrato ? !datos.contractId : !datos.saleId) return false
    const errorTexto = recortar(datos.error)
    const ahora = new Date()

    const base = sb
      .from(TABLA)
      .select('id, attempts')
      .eq('tenant_id', datos.tenantId)
      .eq('event', datos.event)
      .in('status', ['pending', 'failed'])
    const consulta = esContrato
      ? base.eq('contract_id', datos.contractId as string)
      : base.eq('sale_id', datos.saleId as string)
    const { data: existente, error: leerError } = await consulta
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (leerError) console.error('[accesos-outbox] no se pudo leer la fila pendiente:', leerError.message)

    if (existente) {
      const attempts = ((existente as { attempts?: number }).attempts ?? 0) + 1
      const siguiente = trasFalloAcceso(attempts, ahora)
      const { error: updateError } = await sb
        .from(TABLA)
        .update({
          attempts,
          last_error: errorTexto,
          status: siguiente.status,
          next_retry_at: (siguiente.nextRetryAt ?? ahora).toISOString(),
          payload: datos.payload,
        })
        .eq('id', (existente as { id: string }).id)
        .eq('tenant_id', datos.tenantId)
      if (updateError) console.error('[accesos-outbox] no se pudo actualizar el fallo:', updateError.message)
      return !updateError
    }

    const siguiente = trasFalloAcceso(1, ahora)
    const { error: insertError } = await sb.from(TABLA).insert({
      tenant_id: datos.tenantId,
      event: datos.event,
      contract_id: datos.contractId ?? null,
      sale_id: datos.saleId ?? null,
      contact_id: datos.contactId ?? null,
      payload: datos.payload,
      status: siguiente.status,
      attempts: 1,
      last_error: errorTexto,
      next_retry_at: (siguiente.nextRetryAt ?? ahora).toISOString(),
    })
    if (insertError) console.error('[accesos-outbox] no se pudo guardar el fallo:', insertError.message)
    return !insertError
  } catch (e) {
    console.error('[accesos-outbox] error registrando el fallo:', e instanceof Error ? e.message : e)
    return false
  }
}

/**
 * Cierra el aviso pendiente cuando un envío directo posterior ya salió bien (por ejemplo, el usuario
 * pulsa otra vez «Conceder acceso» y funciona): así el cron no repite el webhook más tarde.
 */
export async function resolverFalloAcceso(
  sb: SupabaseClient,
  datos: { tenantId: string; event: EventoAccesoOutbox; saleId?: string | null; contractId?: string | null }
): Promise<boolean> {
  const esContrato = datos.event === 'contract.signed'
  const referencia = esContrato ? datos.contractId : datos.saleId
  if (!referencia) return false
  const base = sb
    .from(TABLA)
    .update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null })
    .eq('tenant_id', datos.tenantId)
    .eq('event', datos.event)
    .in('status', ['pending', 'failed'])
  const consulta = esContrato ? base.eq('contract_id', referencia) : base.eq('sale_id', referencia)
  const { error } = await consulta
  if (error) {
    console.error('[accesos-outbox] no se pudo cerrar el aviso tras un envío correcto:', error.message)
    return false
  }
  return true
}

async function enviarFila(env: GhlEnv, fila: FilaOutbox): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!onboardingWebhookConfigured(env)) {
    return { ok: false, skipped: true, error: 'Webhook de accesos sin configurar' }
  }
  const payload = payloadDe(fila)
  if (fila.event === 'contract.signed') {
    return fireOnboardingWebhook(env, payload as unknown as OnboardingWebhookPayload)
  }
  const action = fila.event === 'course_access.grant' ? 'grant' : 'revoke'
  return fireCourseAccessWebhook(env, action, payload as unknown as Parameters<typeof fireCourseAccessWebhook>[2])
}

// Al confirmarse un envío se aplican las marcas de negocio y, solo la primera vez, el correo de
// accesos. El marcador condicional evita duplicar el correo si un reintento repite el webhook.
async function aplicarExito(sb: SupabaseClient, fila: FilaOutbox, ahora: string): Promise<void> {
  const payload = payloadDe(fila)
  if (fila.event === 'contract.signed') {
    if (!fila.contract_id) return
    const { data: marcados, error } = await sb
      .from('contracts')
      .update({ accesos_enviados_at: ahora, onboarding_webhook_ok: true })
      .eq('id', fila.contract_id)
      .eq('tenant_id', fila.tenant_id)
      .is('accesos_enviados_at', null)
      .select('id')
    if (error) {
      console.error('[accesos-outbox] no se pudo marcar accesos enviados:', error.message)
      return
    }
    if (!marcados?.length) return

    const email = typeof payload.email === 'string' ? payload.email.trim() : ''
    if (!email) return
    try {
      const company = await getCompanyProfile(sb, fila.tenant_id)
      const nombre = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'Cliente'
      const envio = await sendStudentOnboardingEmail({ to: email, studentName: nombre, company })
      if (!envio.ok) console.error('[accesos-outbox] accesos enviados pero falló el correo:', envio.error)
    } catch (e) {
      console.error('[accesos-outbox] accesos enviados pero falló el correo:', e instanceof Error ? e.message : e)
    }
    return
  }
  if (!fila.sale_id) return
  const patch =
    fila.event === 'course_access.grant'
      ? { course_access_granted_at: ahora, course_access_revoked_at: null }
      : { course_access_revoked_at: ahora }
  const { error } = await sb.from('sales').update(patch).eq('id', fila.sale_id).eq('tenant_id', fila.tenant_id)
  if (error) console.error('[accesos-outbox] no se pudo marcar el acceso en la venta:', error.message)
}

/**
 * Reclama la fila en BD antes de ejecutar el efecto externo. El UPDATE condicional es atómico:
 * exige el mismo número de intentos y que la fecha de reintento ya haya vencido, y deja una espera
 * de 5 minutos como bloqueo. Si otra ejecución la reclamó antes, no devuelve fila.
 */
async function reclamarFila(sb: SupabaseClient, fila: FilaOutbox, ahoraIso: string): Promise<FilaOutbox | null> {
  const leaseHasta = new Date(Date.parse(ahoraIso) + LEASE_MS).toISOString()
  const { data, error } = await sb
    .from(TABLA)
    .update({ attempts: fila.attempts + 1, next_retry_at: leaseHasta })
    .eq('id', fila.id)
    .eq('tenant_id', fila.tenant_id)
    .in('status', ['pending', 'failed'])
    .eq('attempts', fila.attempts)
    .lte('next_retry_at', ahoraIso)
    .select(CAMPOS_OUTBOX)
    .maybeSingle()
  if (error) throw new Error(`No se pudo reclamar el aviso de accesos: ${error.message}`)
  return (data as FilaOutbox | null) ?? null
}

async function procesarFila(
  sb: SupabaseClient,
  fila: FilaOutbox,
  envs: Map<string, GhlEnv>
): Promise<'sent' | 'failed' | 'pending'> {
  const ahora = new Date()
  const ahoraIso = ahora.toISOString()
  let env = envs.get(fila.tenant_id)
  if (!env) {
    env = await getTenantConfigWithFallback(fila.tenant_id)
    envs.set(fila.tenant_id, env)
  }
  const res = await enviarFila(env, fila)
  if (res.ok) {
    await aplicarExito(sb, fila, ahoraIso)
    const { error } = await sb
      .from(TABLA)
      .update({ status: 'sent', sent_at: ahoraIso, last_error: null })
      .eq('id', fila.id)
      .eq('tenant_id', fila.tenant_id)
      .eq('attempts', fila.attempts)
    if (error) {
      console.error('[accesos-outbox] se envió pero no se marcó como enviado:', error.message)
      return 'pending'
    }
    return 'sent'
  }

  // Sin webhook configurado no tiene sentido gastar reintentos: queda fallido y visible.
  const siguiente = res.skipped
    ? { status: 'failed' as const, nextRetryAt: null }
    : trasFalloAcceso(fila.attempts, ahora)
  const { error } = await sb
    .from(TABLA)
    .update({
      status: siguiente.status,
      last_error: recortar(res.error ?? 'Error desconocido'),
      next_retry_at: (siguiente.nextRetryAt ?? ahora).toISOString(),
    })
    .eq('id', fila.id)
    .eq('tenant_id', fila.tenant_id)
    .eq('attempts', fila.attempts)
  if (error) console.error('[accesos-outbox] no se pudo guardar el reintento:', error.message)
  return siguiente.status === 'failed' ? 'failed' : 'pending'
}

export type ResultadoReintento = { enviados: number; pendientes: number; fallidos: number }

async function procesarLote(sb: SupabaseClient, filas: FilaOutbox[], deadline?: number): Promise<ResultadoReintento> {
  const res = { enviados: 0, pendientes: 0, fallidos: 0 }
  const envs = new Map<string, GhlEnv>()
  for (const fila of filas) {
    if (deadline !== undefined && Date.now() > deadline) break
    const reclamada = await reclamarFila(sb, fila, new Date().toISOString())
    if (!reclamada) continue
    const estado = await procesarFila(sb, reclamada, envs)
    if (estado === 'sent') res.enviados += 1
    else if (estado === 'failed') res.fallidos += 1
    else res.pendientes += 1
  }
  return res
}

/**
 * Reintenta las filas vencidas de todas las subcuentas (uso del cron). Si se pasa `deadline`,
 * deja de procesar al llegar a ese instante; las filas restantes siguen pendientes para la
 * siguiente pasada.
 */
export async function reintentarOutboxAccesos(
  sb: SupabaseClient,
  opts: { limite?: number; deadline?: number } = {}
): Promise<ResultadoReintento> {
  const limite = opts.limite ?? 25
  const ahoraIso = new Date().toISOString()
  const { data, error } = await sb
    .from(TABLA)
    .select(CAMPOS_OUTBOX)
    .eq('status', 'pending')
    .lte('next_retry_at', ahoraIso)
    .order('next_retry_at', { ascending: true })
    .limit(limite)
  if (error) throw new Error(`No se pudo leer el outbox de accesos: ${error.message}`)
  return procesarLote(sb, (data ?? []) as unknown as FilaOutbox[], opts.deadline)
}

/**
 * Reintento manual desde el aviso rojo: procesa ya los fallidos y los pendientes vencidos de una
 * subcuenta. Los pendientes con espera futura siguen su calendario. `deadline` deja margen a la ruta.
 */
export async function reintentarAvisosTenant(
  sb: SupabaseClient,
  tenantId: string,
  limite = 10,
  deadline = Date.now() + 15_000
): Promise<ResultadoReintento> {
  const ahoraIso = new Date().toISOString()
  const { data, error } = await sb
    .from(TABLA)
    .select(CAMPOS_OUTBOX)
    .eq('tenant_id', tenantId)
    .in('status', ['pending', 'failed'])
    .lte('next_retry_at', ahoraIso)
    .order('created_at', { ascending: true })
    .limit(limite)
  if (error) throw new Error(`No se pudo leer el outbox de accesos: ${error.message}`)
  return procesarLote(sb, (data ?? []) as unknown as FilaOutbox[], deadline)
}

/** Lectura para el aviso de responsables: solo pendientes y fallidos de la subcuenta. */
export async function listarAvisosAcceso(
  sb: SupabaseClient,
  tenantId: string
): Promise<
  | { ok: true; avisos: AvisoAcceso[]; total: number; fallidos: number; pendientes: number }
  | { ok: false; error: string }
> {
  const [listaRes, fallidosRes, pendientesRes] = await Promise.all([
    sb
      .from(TABLA)
      .select('id, event, status, attempts, last_error, next_retry_at, created_at, contact_id, contacts(full_name)')
      .eq('tenant_id', tenantId)
      .in('status', ['pending', 'failed'])
      .order('created_at', { ascending: false })
      .limit(50),
    sb.from(TABLA).select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'failed'),
    sb.from(TABLA).select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pending'),
  ])
  const error = listaRes.error ?? fallidosRes.error ?? pendientesRes.error
  if (error) return { ok: false, error: 'No se pudieron leer los avisos de accesos' }

  const filas = (listaRes.data ?? []) as unknown as {
    id: string
    event: string
    status: EstadoAccesoOutbox
    attempts: number
    last_error: string | null
    next_retry_at: string | null
    created_at: string
    contacts?: { full_name?: string | null } | { full_name?: string | null }[] | null
  }[]
  const nombreDe = (f: (typeof filas)[number]): string | null => {
    const c = Array.isArray(f.contacts) ? f.contacts[0] : f.contacts
    return c?.full_name?.trim() || null
  }
  const avisos: AvisoAcceso[] = filas.map((f) => ({
    id: f.id,
    evento: f.event,
    etiqueta: esEventoAccesoOutbox(f.event) ? etiquetaEventoAcceso(f.event) : f.event,
    cliente: nombreDe(f),
    error: f.last_error,
    intentos: f.attempts,
    estado: f.status,
    siguienteIntento: f.status === 'pending' ? f.next_retry_at : null,
    creadoEn: f.created_at,
  }))
  const fallidos = fallidosRes.count ?? 0
  const pendientes = pendientesRes.count ?? 0
  return { ok: true, avisos, total: fallidos + pendientes, fallidos, pendientes }
}
