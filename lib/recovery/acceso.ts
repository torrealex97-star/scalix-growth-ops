import { getTenantConfigWithFallback } from '@/lib/config'
import { fireCourseAccessWebhook, onboardingWebhookConfigured } from '@/lib/ghl'
import { registrarFalloAcceso, resolverFalloAcceso } from '@/lib/students/accesos-outbox-servidor'
import { pausaAccesoActiva } from './casos'
import type { cliente } from './servidor'

// RECOBRO — pausa y restauración del acceso al curso (RC-5 del plan 2026-12).
//
// Usa el flujo canónico de accesos de Scalix: el webhook saliente de GHL
// (`fireCourseAccessWebhook`) y las marcas `sales.course_access_granted_at` / `course_access_revoked_at`.
// Reglas:
//   · la pausa AUTOMÁTICA (al enviar a recobro) y la restauración AUTOMÁTICA (al recuperar) solo
//     actúan con el interruptor `RECOBROS_PAUSA_ACCESO` encendido en Integraciones;
//   · los botones manuales de la ficha funcionan igualmente, siempre que el webhook esté configurado;
//   · sin webhook configurado no se marca nada como hecho: se devuelve el motivo;
//   · pausar/restaurar es idempotente (si la venta ya está revocada/concedida, no se repite el envío).

type Sb = ReturnType<typeof cliente>

export type ResultadoAcceso = {
  estado: 'pausado' | 'restaurado' | 'omitido' | 'error'
  motivo?: string
  aviso?: string | null
}

type VentaAcceso = {
  id: string
  contact_id: string | null
  course_access_granted_at: string | null
  course_access_revoked_at: string | null
  products?: { name?: string | null } | { name?: string | null }[] | null
  contacts?:
    { email?: string | null; phone?: string | null } | { email?: string | null; phone?: string | null }[] | null
}

function primero<T>(raw: unknown): T | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  return (v ?? null) as T | null
}

function nombreProducto(venta: VentaAcceso): string {
  const p = primero<{ name?: string | null }>(venta.products)
  return p?.name ?? ''
}

function contactoVenta(venta: VentaAcceso): { email: string | null; phone: string | null } {
  const c = primero<{ email?: string | null; phone?: string | null }>(venta.contacts)
  return { email: c?.email ?? null, phone: c?.phone ?? null }
}

async function leerCasoConVenta(sb: Sb, tenantId: string, caseId: string) {
  const { data, error } = await sb
    .from('recovery_cases')
    .select(
      'id, sale_id, estado, access_paused_at, access_restored_at, sales(id, contact_id, course_access_granted_at, course_access_revoked_at, products(name), contacts(email, phone))'
    )
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer el caso para el acceso: ${error.message}`)
  return data as {
    id: string
    sale_id: string
    acceso_paused_at?: unknown
    access_paused_at: string | null
    access_restored_at: string | null
    sales?: unknown
  } | null
}

async function registrarAuditoria(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  ventaId: string,
  action: 'course_access_revoke' | 'course_access_grant',
  caseId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const { error } = await sb.from('audit_logs').insert({
    tenant_id: tenantId,
    actor_user_id: userId,
    entity_type: 'sale',
    entity_id: ventaId,
    action,
    new_values: { ...patch, origen: 'recobro', case_id: caseId },
  })
  if (error) console.error('[recobro-acceso] no se pudo registrar audit_logs:', error.message)
}

async function registrarEventoRecobro(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseId: string,
  tipo: string,
  detalle: string
): Promise<string | null> {
  const { error } = await sb.from('recovery_events').insert({
    tenant_id: tenantId,
    case_id: caseId,
    tipo,
    estado: null,
    detalle: detalle.slice(0, 500),
    actor: userId,
  })
  return error ? error.message : null
}

export async function pausarAccesoCaso(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseId: string,
  opts: { manual?: boolean } = {}
): Promise<ResultadoAcceso> {
  if (!opts.manual) {
    const cfg = await getTenantConfigWithFallback(tenantId, true)
    if (!pausaAccesoActiva(cfg)) return { estado: 'omitido', motivo: 'Interruptor de pausa de acceso apagado.' }
  }
  const caso = await leerCasoConVenta(sb, tenantId, caseId)
  if (!caso) return { estado: 'error', motivo: 'Caso no encontrado.' }
  if (caso.access_paused_at) return { estado: 'omitido', motivo: 'El acceso ya estaba pausado para este caso.' }
  const venta = primero<VentaAcceso>(caso.sales)
  if (!venta) return { estado: 'error', motivo: 'La venta del caso no existe.' }

  const now = new Date().toISOString()
  let aviso: string | null = null
  const yaRevocado =
    !!venta.course_access_revoked_at &&
    (!venta.course_access_granted_at || venta.course_access_revoked_at > venta.course_access_granted_at)

  if (yaRevocado) {
    await resolverFalloAcceso(sb, { tenantId, event: 'course_access.revoke', saleId: venta.id })
  } else {
    const env = await getTenantConfigWithFallback(tenantId, true)
    if (!onboardingWebhookConfigured(env)) {
      return {
        estado: 'error',
        motivo: 'El webhook de altas/bajas de la plataforma no está configurado; no se ha pausado el acceso.',
      }
    }
    const contacto = contactoVenta(venta)
    const accessPayload = {
      saleId: venta.id,
      contactId: venta.contact_id,
      email: contacto.email,
      phone: contacto.phone,
      product: nombreProducto(venta),
    }
    const webhook = await fireCourseAccessWebhook(env, 'revoke', accessPayload)
    if (!webhook.ok) {
      await registrarFalloAcceso(sb, {
        tenantId,
        event: 'course_access.revoke',
        saleId: venta.id,
        contactId: venta.contact_id,
        payload: { ...accessPayload },
        error: webhook.error ?? `HTTP ${webhook.status ?? 'desconocido'}`,
      })
      return {
        estado: 'error',
        motivo: `No se pudo pausar el acceso en la plataforma: ${webhook.error ?? 'error desconocido'}`,
      }
    }
    await resolverFalloAcceso(sb, { tenantId, event: 'course_access.revoke', saleId: venta.id })
    const { data: upd, error: errVenta } = await sb
      .from('sales')
      .update({ course_access_revoked_at: now })
      .eq('id', venta.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (errVenta || !upd || upd.length === 0) {
      aviso = `El acceso se revocó en la plataforma pero no se pudo registrar en la venta: ${errVenta?.message ?? 'sin filas actualizadas'}`
    }
    await registrarAuditoria(sb, tenantId, userId, venta.id, 'course_access_revoke', caseId, {
      course_access_revoked_at: now,
    })
  }

  const { error: errCaso } = await sb
    .from('recovery_cases')
    .update({ access_paused_at: now })
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
  if (errCaso) {
    return {
      estado: 'error',
      motivo: `El acceso se pausó, pero no se pudo registrar en el caso: ${errCaso.message}`,
    }
  }
  const errEvento = await registrarEventoRecobro(
    sb,
    tenantId,
    userId,
    caseId,
    'acceso_pausado',
    yaRevocado
      ? 'Acceso ya revocado en la venta; se registra la pausa del caso.'
      : 'Acceso al curso pausado por impago.'
  )
  if (errEvento) aviso = aviso ?? `Acceso pausado, pero sin historial: ${errEvento}`
  return { estado: 'pausado', aviso }
}

export async function restaurarAccesoCaso(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseId: string,
  opts: { manual?: boolean } = {}
): Promise<ResultadoAcceso> {
  if (!opts.manual) {
    const cfg = await getTenantConfigWithFallback(tenantId, true)
    if (!pausaAccesoActiva(cfg)) return { estado: 'omitido', motivo: 'Interruptor de pausa de acceso apagado.' }
  }
  const caso = await leerCasoConVenta(sb, tenantId, caseId)
  if (!caso) return { estado: 'error', motivo: 'Caso no encontrado.' }
  if (!caso.access_paused_at) return { estado: 'omitido', motivo: 'El acceso no estaba pausado por recobro.' }
  if (caso.access_restored_at) return { estado: 'omitido', motivo: 'El acceso ya estaba restaurado.' }
  const venta = primero<VentaAcceso>(caso.sales)
  if (!venta) return { estado: 'error', motivo: 'La venta del caso no existe.' }

  const now = new Date().toISOString()
  let aviso: string | null = null
  const yaConcedido =
    !!venta.course_access_granted_at &&
    (!venta.course_access_revoked_at || venta.course_access_granted_at > venta.course_access_revoked_at)

  if (yaConcedido) {
    await resolverFalloAcceso(sb, { tenantId, event: 'course_access.grant', saleId: venta.id })
  } else {
    const env = await getTenantConfigWithFallback(tenantId, true)
    if (!onboardingWebhookConfigured(env)) {
      return {
        estado: 'error',
        motivo: 'El webhook de altas/bajas de la plataforma no está configurado; no se ha restaurado el acceso.',
      }
    }
    const contacto = contactoVenta(venta)
    const accessPayload = {
      saleId: venta.id,
      contactId: venta.contact_id,
      email: contacto.email,
      phone: contacto.phone,
      product: nombreProducto(venta),
    }
    const webhook = await fireCourseAccessWebhook(env, 'grant', accessPayload)
    if (!webhook.ok) {
      await registrarFalloAcceso(sb, {
        tenantId,
        event: 'course_access.grant',
        saleId: venta.id,
        contactId: venta.contact_id,
        payload: { ...accessPayload },
        error: webhook.error ?? `HTTP ${webhook.status ?? 'desconocido'}`,
      })
      return {
        estado: 'error',
        motivo: `No se pudo restaurar el acceso en la plataforma: ${webhook.error ?? 'error desconocido'}`,
      }
    }
    await resolverFalloAcceso(sb, { tenantId, event: 'course_access.grant', saleId: venta.id })
    const { data: upd, error: errVenta } = await sb
      .from('sales')
      .update({ course_access_granted_at: now, course_access_revoked_at: null })
      .eq('id', venta.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (errVenta || !upd || upd.length === 0) {
      aviso = `El acceso se restauró en la plataforma pero no se pudo registrar en la venta: ${errVenta?.message ?? 'sin filas actualizadas'}`
    }
    await registrarAuditoria(sb, tenantId, userId, venta.id, 'course_access_grant', caseId, {
      course_access_granted_at: now,
      course_access_revoked_at: null,
    })
  }

  const { error: errCaso } = await sb
    .from('recovery_cases')
    .update({ access_restored_at: now })
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
  if (errCaso) {
    return {
      estado: 'error',
      motivo: `El acceso se restauró, pero no se pudo registrar en el caso: ${errCaso.message}`,
    }
  }
  const errEvento = await registrarEventoRecobro(
    sb,
    tenantId,
    userId,
    caseId,
    'acceso_restaurado',
    yaConcedido
      ? 'Acceso ya concedido en la venta; se registra la restauración.'
      : 'Acceso al curso restaurado al recuperar.'
  )
  if (errEvento) aviso = aviso ?? `Acceso restaurado, pero sin historial: ${errEvento}`
  return { estado: 'restaurado', aviso }
}

export type ResultadoPausaMasiva = { pausados: number; omitido: boolean; avisos: string[] }

/**
 * Pausa el acceso de los casos recién enviados a una agencia (pausa automática, con presupuesto de
 * tiempo). Solo actúa con `RECOBROS_PAUSA_ACCESO` encendido; si el webhook falta o un caso falla,
 * devuelve avisos sin tumbar la exportación. Los casos restantes se pueden pausar a mano.
 */
export async function pausarAccesosDeCasos(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseIds: readonly string[],
  opts: { presupuestoMs?: number } = {}
): Promise<ResultadoPausaMasiva> {
  if (caseIds.length === 0) return { pausados: 0, omitido: false, avisos: [] }
  const cfg = await getTenantConfigWithFallback(tenantId, true)
  if (!pausaAccesoActiva(cfg)) return { pausados: 0, omitido: true, avisos: [] }

  const deadline = Date.now() + (opts.presupuestoMs ?? 8000)
  let pausados = 0
  const avisos: string[] = []
  for (let i = 0; i < caseIds.length; i++) {
    if (Date.now() >= deadline) {
      avisos.push(`Quedaron ${caseIds.length - i} caso(s) sin pausar el acceso por tiempo; púlsalos desde la ficha.`)
      break
    }
    const res = await pausarAccesoCaso(sb, tenantId, userId, caseIds[i])
    if (res.estado === 'pausado') pausados++
    else if (res.estado === 'error' && res.motivo) avisos.push(res.motivo)
  }
  return { pausados, omitido: false, avisos: [...new Set(avisos)] }
}
