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
// diario reintenta con espera creciente; si se agotan los intentos queda en `failed` y el aviso
// rojo de responsables lo muestra hasta que alguien lo resuelve con «Reintentar ahora».
// Supabase-js no lanza: todas las lecturas y escrituras comprueban `{ error }`.

const TABLA = 'student_access_outbox'
const MAX_ERROR = 500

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
    const errorTexto = recortar(datos.error)
    const ahora = new Date()

    let consulta = sb
      .from(TABLA)
      .select('id, attempts')
      .eq('tenant_id', datos.tenantId)
      .eq('event', datos.event)
      .in('status', ['pending', 'failed'])
    if (datos.event === 'contract.signed' && datos.contractId) consulta = consulta.eq('contract_id', datos.contractId)
    else if (datos.saleId) consulta = consulta.eq('sale_id', datos.saleId)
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

async function enviarFila(env: GhlEnv, fila: FilaOutbox): Promise<{ ok: boolean; error?: string }> {
  if (!onboardingWebhookConfigured(env)) return { ok: false, error: 'Webhook de accesos sin configurar' }
  const payload = payloadDe(fila)
  if (fila.event === 'contract.signed') {
    return fireOnboardingWebhook(env, payload as unknown as OnboardingWebhookPayload)
  }
  const action = fila.event === 'course_access.grant' ? 'grant' : 'revoke'
  return fireCourseAccessWebhook(env, action, payload as unknown as Parameters<typeof fireCourseAccessWebhook>[2])
}

// Al confirmarse un envío se aplican las marcas de negocio que el intento original no pudo guardar.
async function aplicarExito(sb: SupabaseClient, fila: FilaOutbox, ahora: string): Promise<void> {
  const payload = payloadDe(fila)
  if (fila.event === 'contract.signed') {
    if (fila.contract_id) {
      const { error } = await sb
        .from('contracts')
        .update({ accesos_enviados_at: ahora, onboarding_webhook_ok: true })
        .eq('id', fila.contract_id)
        .eq('tenant_id', fila.tenant_id)
      if (error) console.error('[accesos-outbox] no se pudo marcar accesos enviados:', error.message)
    }
    const email = typeof payload.email === 'string' ? payload.email.trim() : ''
    if (email) {
      try {
        const company = await getCompanyProfile(sb, fila.tenant_id)
        const nombre = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'Cliente'
        const envio = await sendStudentOnboardingEmail({ to: email, studentName: nombre, company })
        if (!envio.ok) console.error('[accesos-outbox] accesos enviados pero falló el correo:', envio.error)
      } catch (e) {
        console.error('[accesos-outbox] accesos enviados pero falló el correo:', e instanceof Error ? e.message : e)
      }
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
      .update({ status: 'sent', sent_at: ahoraIso, attempts: fila.attempts + 1, last_error: null })
      .eq('id', fila.id)
      .eq('tenant_id', fila.tenant_id)
    if (error) console.error('[accesos-outbox] se envió pero no se marcó como enviado:', error.message)
    return 'sent'
  }
  const attempts = fila.attempts + 1
  const siguiente = trasFalloAcceso(attempts, ahora)
  const { error } = await sb
    .from(TABLA)
    .update({
      status: siguiente.status,
      attempts,
      last_error: recortar(res.error ?? 'Error desconocido'),
      next_retry_at: (siguiente.nextRetryAt ?? ahora).toISOString(),
    })
    .eq('id', fila.id)
    .eq('tenant_id', fila.tenant_id)
  if (error) console.error('[accesos-outbox] no se pudo guardar el reintento:', error.message)
  return siguiente.status === 'failed' ? 'failed' : 'pending'
}

export type ResultadoReintento = { enviados: number; pendientes: number; fallidos: number }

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
    .select(
      'id, tenant_id, event, contract_id, sale_id, contact_id, payload, status, attempts, last_error, next_retry_at, sent_at, created_at'
    )
    .eq('status', 'pending')
    .lte('next_retry_at', ahoraIso)
    .order('next_retry_at', { ascending: true })
    .limit(limite)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return { enviados: 0, pendientes: 0, fallidos: 0 }
    throw new Error(`No se pudo leer el outbox de accesos: ${error.message}`)
  }
  const res = { enviados: 0, pendientes: 0, fallidos: 0 }
  const envs = new Map<string, GhlEnv>()
  for (const fila of (data ?? []) as unknown as FilaOutbox[]) {
    if (opts.deadline && Date.now() > opts.deadline) break
    const estado = await procesarFila(sb, fila, envs)
    if (estado === 'sent') res.enviados += 1
    else if (estado === 'failed') res.fallidos += 1
    else res.pendientes += 1
  }
  return res
}

/** Reintento manual desde el aviso rojo: procesa ya las filas pendientes o fallidas de una subcuenta. */
export async function reintentarAvisosTenant(
  sb: SupabaseClient,
  tenantId: string,
  limite = 25
): Promise<ResultadoReintento> {
  const { data, error } = await sb
    .from(TABLA)
    .select(
      'id, tenant_id, event, contract_id, sale_id, contact_id, payload, status, attempts, last_error, next_retry_at, sent_at, created_at'
    )
    .eq('tenant_id', tenantId)
    .in('status', ['pending', 'failed'])
    .order('created_at', { ascending: true })
    .limit(limite)
  if (error) throw new Error(`No se pudo leer el outbox de accesos: ${error.message}`)
  const res = { enviados: 0, pendientes: 0, fallidos: 0 }
  const envs = new Map<string, GhlEnv>()
  for (const fila of (data ?? []) as unknown as FilaOutbox[]) {
    const estado = await procesarFila(sb, fila, envs)
    if (estado === 'sent') res.enviados += 1
    else if (estado === 'failed') res.fallidos += 1
    else res.pendientes += 1
  }
  return res
}

/** Lectura para el aviso de responsables: solo pendientes y fallidos de la subcuenta. */
export async function listarAvisosAcceso(
  sb: SupabaseClient,
  tenantId: string
): Promise<
  | { ok: true; avisos: AvisoAcceso[]; total: number; fallidos: number; pendientes: number }
  | { ok: false; error: string }
> {
  const { data, error, count } = await sb
    .from(TABLA)
    .select('id, event, status, attempts, last_error, next_retry_at, created_at, contact_id, contacts(full_name)', {
      count: 'exact',
    })
    .eq('tenant_id', tenantId)
    .in('status', ['pending', 'failed'])
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return { ok: true, avisos: [], total: 0, fallidos: 0, pendientes: 0 }
    }
    return { ok: false, error: 'No se pudieron leer los avisos de accesos' }
  }
  const filas = (data ?? []) as unknown as {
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
  const fallidos = avisos.filter((a) => a.estado === 'failed').length
  const total = count ?? avisos.length
  return { ok: true, avisos, total, fallidos, pendientes: Math.max(0, total - fallidos) }
}
