// Acceso de servidor a los toques automáticos de clientes (P7-bis).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.
// Un fallo de lectura devuelve error o lanza: nunca se trata como «cero clientes» ni «nada enviado».

import type { SupabaseClient } from '@supabase/supabase-js'
import { businessToday, addDaysYmd } from '@/lib/dates/business'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { sendEmail } from '@/lib/email/service'
import { getCompanyProfile } from '@/lib/contracts/company'
import { hubVisible, esUuid } from './formaciones'
import { primero, type Relacion } from './formaciones-servidor'
import {
  CLAVES_TOQUE,
  TOQUES,
  calendarioToques,
  fechaInicioCliente,
  planificarToques,
  type ClaveToque,
  type ClienteToque,
} from './toques'

const CAMPOS_CLIENTE =
  'id, tenant_id, program_name, cohort, start_date, access_active, hub_token, created_at, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(id, full_name, email, tenant_id))'

type FormacionToqueFila = {
  id: string
  tenant_id: string
  program_name: string
  cohort: string | null
  start_date: string | null
  access_active: boolean
  hub_token: string
  created_at: string
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    course_access_granted_at: string | null
    course_access_revoked_at: string | null
    contacts?: Relacion<{ id: string; full_name: string | null; email: string | null; tenant_id: string }>
  }>
}

type RegistroToqueFila = {
  tenant_id: string
  formation_id: string
  touch_key: ClaveToque
  status: 'sending' | 'sent' | 'failed'
  attempts: number
  sent_at: string | null
  last_error: string | null
}

export type EnvioToquePanel = {
  clave: ClaveToque
  estado: 'pending' | 'sending' | 'sent' | 'failed'
  intentos: number
  enviado_en: string | null
  error: string | null
}

export type ClienteToquePanel = {
  formacion_id: string
  programa: string
  cohorte: string | null
  inicio: string | null
  inicio_origen: 'start_date' | 'created_at' | null
  email: string | null
  nombre: string
  hub_visible: boolean
  toques_activos: boolean
  calendario: { clave: ClaveToque; dia: number; fecha: string | null }[]
  envios: EnvioToquePanel[]
}

export type PanelToques = {
  global: boolean
  clientes: ClienteToquePanel[]
  generado_en: string
}

export type CargarPanelToques = { ok: true; panel: PanelToques } | { ok: false; error: string }

function clienteDesdeFila(fila: FormacionToqueFila, tenantId: string, autoTouchesActivo: boolean): ClienteToque | null {
  if (fila.tenant_id !== tenantId) return null
  const ventaRaw = primero(fila.sales)
  const venta = ventaRaw && ventaRaw.tenant_id === tenantId ? ventaRaw : null
  if (!venta) return null
  const contactoRaw = primero(venta.contacts)
  const contacto = contactoRaw && contactoRaw.tenant_id === tenantId ? contactoRaw : null
  return {
    formacionId: fila.id,
    programa: fila.program_name,
    cohorte: fila.cohort,
    startDate: fila.start_date,
    createdAt: fila.created_at,
    autoTouchesActivo,
    email: contacto?.email ?? null,
    nombreContacto: contacto?.full_name ?? null,
    hubVisible: hubVisible(
      { accessActive: fila.access_active },
      {
        status: venta.status,
        courseAccessGrantedAt: venta.course_access_granted_at,
        courseAccessRevokedAt: venta.course_access_revoked_at,
      }
    ),
    hubToken: fila.hub_token,
  }
}

/** Panel de la pantalla: interruptor global, clientes y estado de sus tres toques. */
export async function cargarPanelToques(sb: SupabaseClient, tenantId: string): Promise<CargarPanelToques> {
  const [ajusteRes, formacionesRes, registrosRes, optoutsRes] = await Promise.all([
    sb.from('student_auto_touch_settings').select('enabled').eq('tenant_id', tenantId).maybeSingle(),
    fetchAllRows<FormacionToqueFila>(() =>
      sb
        .from('student_formations')
        .select(CAMPOS_CLIENTE)
        .eq('tenant_id', tenantId)
        .eq('sales.tenant_id', tenantId)
        .eq('sales.contacts.tenant_id', tenantId)
        .order('start_date', { ascending: false, nullsFirst: false })
        .order('id', { ascending: true })
    ),
    fetchAllRows<RegistroToqueFila>(() =>
      sb
        .from('student_auto_touch_log')
        .select('tenant_id, formation_id, touch_key, status, attempts, sent_at, last_error')
        .eq('tenant_id', tenantId)
        .order('formation_id', { ascending: true })
        .order('touch_key', { ascending: true })
    ),
    fetchAllRows<{ tenant_id: string; formation_id: string }>(() =>
      sb
        .from('student_auto_touch_optouts')
        .select('tenant_id, formation_id')
        .eq('tenant_id', tenantId)
        .order('formation_id', { ascending: true })
    ),
  ])

  const error = ajusteRes.error?.message ?? formacionesRes.error ?? registrosRes.error ?? optoutsRes.error ?? null
  if (error) return { ok: false, error }
  if (formacionesRes.truncated || registrosRes.truncated || optoutsRes.truncated) {
    return { ok: false, error: 'Hay más clientes o envíos de los que se pueden mostrar de una vez.' }
  }
  const optouts = new Set(optoutsRes.rows.filter((o) => o.tenant_id === tenantId).map((o) => o.formation_id))

  const registros = new Map<string, RegistroToqueFila>()
  for (const r of registrosRes.rows) {
    if (r.tenant_id !== tenantId) continue
    registros.set(`${r.formation_id}:${r.touch_key}`, r)
  }

  const clientes: ClienteToquePanel[] = []
  for (const fila of formacionesRes.rows) {
    const cliente = clienteDesdeFila(fila, tenantId, !optouts.has(fila.id))
    if (!cliente) continue
    const inicio = fechaInicioCliente(cliente)
    clientes.push({
      formacion_id: cliente.formacionId,
      programa: cliente.programa,
      cohorte: cliente.cohorte,
      inicio,
      inicio_origen: !inicio ? null : fila.start_date ? 'start_date' : 'created_at',
      email: cliente.email,
      nombre: cliente.nombreContacto?.trim() || 'Cliente sin nombre',
      hub_visible: cliente.hubVisible,
      toques_activos: cliente.autoTouchesActivo,
      calendario: calendarioToques(inicio),
      envios: CLAVES_TOQUE.map((clave) => {
        const r = registros.get(`${cliente.formacionId}:${clave}`)
        return r
          ? {
              clave,
              estado: r.status,
              intentos: r.attempts,
              enviado_en: r.sent_at,
              error: r.last_error,
            }
          : { clave, estado: 'pending' as const, intentos: 0, enviado_en: null, error: null }
      }),
    })
  }

  return {
    ok: true,
    panel: {
      global: ajusteRes.data?.enabled === true,
      clientes,
      generado_en: new Date().toISOString(),
    },
  }
}

export async function guardarAjusteGlobal(
  sb: SupabaseClient,
  tenantId: string,
  enabled: boolean,
  userId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await sb
    .from('student_auto_touch_settings')
    .upsert(
      { tenant_id: tenantId, enabled, updated_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'tenant_id' }
    )
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function guardarAjusteCliente(
  sb: SupabaseClient,
  tenantId: string,
  formacionId: string,
  enabled: boolean,
  userId: string
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!esUuid(formacionId)) return { ok: false, error: 'Cliente no válido', status: 400 }
  // Se comprueba que la formación es de esta subcuenta antes de tocar la exclusión.
  const { data: formacion, error: formacionError } = await sb
    .from('student_formations')
    .select('id')
    .eq('id', formacionId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (formacionError) return { ok: false, error: formacionError.message, status: 500 }
  if (!formacion) return { ok: false, error: 'Cliente no encontrado', status: 404 }

  if (enabled) {
    const { error } = await sb
      .from('student_auto_touch_optouts')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('formation_id', formacionId)
    if (error) return { ok: false, error: error.message, status: 500 }
    return { ok: true }
  }
  const { error } = await sb
    .from('student_auto_touch_optouts')
    .upsert(
      { tenant_id: tenantId, formation_id: formacionId, created_by: userId },
      { onConflict: 'tenant_id,formation_id' }
    )
  if (error) return { ok: false, error: error.message, status: 500 }
  return { ok: true }
}

// ── Envío diario ────────────────────────────────────────────────────────────

export type ResultadoToques = {
  activo: boolean
  enviados: number
  fallidos: number
  omitidos: number
  cortado: boolean
}

type ClaimResultado = { ok: true; id: string; attempts: number } | { ok: false; duplicado: boolean; error?: string }

/** Reclama el toque en BD ANTES de enviar. El unique impide dos envíos del mismo toque. */
async function reclamarToque(
  sb: SupabaseClient,
  tenantId: string,
  formacionId: string,
  clave: ClaveToque
): Promise<ClaimResultado> {
  const ahora = new Date().toISOString()
  const { data, error } = await sb
    .from('student_auto_touch_log')
    .insert({
      tenant_id: tenantId,
      formation_id: formacionId,
      touch_key: clave,
      status: 'sending',
      attempts: 1,
      claimed_at: ahora,
    })
    .select('id, attempts')
    .single()
  if (!error && data) return { ok: true, id: data.id, attempts: data.attempts }
  if (!error && !data) return { ok: false, duplicado: false, error: 'No se pudo crear el registro del toque' }
  if (error?.code !== '23505') return { ok: false, duplicado: false, error: error?.message ?? 'Error desconocido' }

  // Ya existe: solo se reintenta si falló y quedan intentos (máximo 3).
  const { data: existente, error: errLectura } = await sb
    .from('student_auto_touch_log')
    .select('id, status, attempts')
    .eq('tenant_id', tenantId)
    .eq('formation_id', formacionId)
    .eq('touch_key', clave)
    .maybeSingle()
  if (errLectura) return { ok: false, duplicado: false, error: errLectura.message }
  if (!existente) return { ok: false, duplicado: false, error: 'Registro del toque no encontrado tras el conflicto' }
  if (existente.status === 'failed' && existente.attempts < 3) {
    const { data: reclamado, error: errReclamo } = await sb
      .from('student_auto_touch_log')
      .update({
        status: 'sending',
        attempts: existente.attempts + 1,
        last_error: null,
        claimed_at: ahora,
      })
      .eq('id', existente.id)
      .eq('tenant_id', tenantId)
      .eq('status', 'failed')
      .eq('attempts', existente.attempts)
      .select('id, attempts')
      .maybeSingle()
    if (errReclamo) return { ok: false, duplicado: false, error: errReclamo.message }
    if (reclamado) return { ok: true, id: reclamado.id, attempts: reclamado.attempts }
  }
  return { ok: false, duplicado: true }
}

async function formacionesCandidatas(
  sb: SupabaseClient,
  tenantId: string,
  hoy: string
): Promise<{ ok: true; filas: FormacionToqueFila[] } | { ok: false; error: string }> {
  // Con día 1 = inicio, día 3 = inicio + 2 y día 7 = inicio + 6, para HOY solo pueden tocar
  // formaciones cuya fecha de inicio sea HOY, HOY - 2 o HOY - 6.
  const fechasInicio = TOQUES.map((t) => addDaysYmd(hoy, -t.diasDesdeInicio))
  const min = [...fechasInicio].sort()[0]
  const max = [...fechasInicio].sort().at(-1) as string
  const maxExclusivo = addDaysYmd(max, 1)

  const conInicio = await fetchAllRows<FormacionToqueFila>(() =>
    sb
      .from('student_formations')
      .select(CAMPOS_CLIENTE)
      .eq('tenant_id', tenantId)
      .eq('access_active', true)
      .eq('sales.tenant_id', tenantId)
      .eq('sales.contacts.tenant_id', tenantId)
      .in('start_date', fechasInicio)
      .order('id', { ascending: true })
  )
  if (conInicio.error) return { ok: false, error: conInicio.error }
  if (conInicio.truncated) return { ok: false, error: 'Hay más clientes de los que se pueden procesar de una vez' }

  // Respaldo para fichas sin start_date: su día de inicio es el día UTC de created_at.
  const sinInicio = await fetchAllRows<FormacionToqueFila>(() =>
    sb
      .from('student_formations')
      .select(CAMPOS_CLIENTE)
      .eq('tenant_id', tenantId)
      .eq('access_active', true)
      .eq('sales.tenant_id', tenantId)
      .eq('sales.contacts.tenant_id', tenantId)
      .is('start_date', null)
      .gte('created_at', `${min}T00:00:00.000Z`)
      .lt('created_at', `${maxExclusivo}T00:00:00.000Z`)
      .order('id', { ascending: true })
  )
  if (sinInicio.error) return { ok: false, error: sinInicio.error }
  if (sinInicio.truncated) return { ok: false, error: 'Hay más clientes de los que se pueden procesar de una vez' }

  const porId = new Map<string, FormacionToqueFila>()
  for (const f of [...conInicio.rows, ...sinInicio.rows]) porId.set(f.id, f)
  return { ok: true, filas: [...porId.values()] }
}

/**
 * Ejecuta los toques que tocan HOY para una subcuenta. Se usa desde el cron diario existente.
 * - Global ausente o desactivado: no hace nada.
 * - Reclama cada toque en BD antes de enviar (idempotencia).
 * - Un fallo de lectura/escritura de BD se propaga para que el cron responda 500 (fail-loud).
 * - `deadline` corta el bucle de envío sin marcar como fallidos los toques restantes.
 */
export async function ejecutarToquesAutomaticos(
  sb: SupabaseClient,
  tenantId: string,
  opts: { hoy?: string; deadline?: number } = {}
): Promise<ResultadoToques> {
  const hoy = opts.hoy ?? businessToday()
  const { data: ajuste, error: ajusteError } = await sb
    .from('student_auto_touch_settings')
    .select('enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (ajusteError) throw new Error(`No se pudo leer el ajuste de toques automáticos: ${ajusteError.message}`)
  if (ajuste?.enabled !== true) return { activo: false, enviados: 0, fallidos: 0, omitidos: 0, cortado: false }

  const candidatas = await formacionesCandidatas(sb, tenantId, hoy)
  if (!candidatas.ok) throw new Error(`No se pudieron leer los clientes para los toques: ${candidatas.error}`)

  const { data: optoutRows, error: optoutError } = await sb
    .from('student_auto_touch_optouts')
    .select('formation_id')
    .eq('tenant_id', tenantId)
  if (optoutError) throw new Error(`No se pudieron leer las exclusiones de toques: ${optoutError.message}`)
  const optouts = new Set((optoutRows ?? []).map((o: { formation_id: string }) => o.formation_id))

  const clientes = candidatas.filas
    .map((f) => clienteDesdeFila(f, tenantId, !optouts.has(f.id)))
    .filter((c): c is ClienteToque => c !== null)
  const { pendientes } = planificarToques({ hoy, globalActivo: true, clientes })

  let enviados = 0
  let fallidos = 0
  let omitidos = 0
  let cortado = false
  if (!pendientes.length) return { activo: true, enviados, fallidos, omitidos, cortado }

  const company = await getCompanyProfile(sb, tenantId)
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || 'https://app.scalixsystems.com').replace(/\/$/, '')

  for (const p of pendientes) {
    if (opts.deadline !== undefined && Date.now() > opts.deadline) {
      cortado = true
      break
    }
    const claim = await reclamarToque(sb, tenantId, p.formacionId, p.clave)
    if (!claim.ok) {
      if (claim.duplicado) {
        omitidos++
        continue
      }
      throw new Error(
        `No se pudo reclamar el toque ${p.clave} de ${p.formacionId}: ${claim.error ?? 'error desconocido'}`
      )
    }

    const result = await sendEmail({
      tenantId,
      templateKey: p.plantilla,
      recipient: p.email,
      recipientName: p.nombre,
      url: `${origin}/hub/${p.hubToken}`,
      programName: p.programa,
      company,
      relatedEntity: { type: 'student_formation', id: p.formacionId },
    })

    const venceEn = result.ok ? new Date().toISOString() : null
    const errorTexto = result.ok ? null : (result.error ?? 'Error desconocido').slice(0, 500)
    const { error: updateError } = await sb
      .from('student_auto_touch_log')
      .update(
        result.ok
          ? { status: 'sent', sent_at: venceEn, last_error: null }
          : { status: 'failed', last_error: errorTexto }
      )
      .eq('id', claim.id)
      .eq('tenant_id', tenantId)
    if (updateError) {
      throw new Error(
        `No se pudo guardar el resultado del toque ${p.clave} de ${p.formacionId}: ${updateError.message}`
      )
    }
    if (result.ok) enviados++
    else fallidos++
  }

  return { activo: true, enviados, fallidos, omitidos, cortado }
}
