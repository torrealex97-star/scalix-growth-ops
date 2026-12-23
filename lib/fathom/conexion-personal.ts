// CONEXIÓN PERSONAL DE FATHOM: cada closer conecta SU cuenta y la app trae SUS reuniones.
//
// La ingesta es la canónica (`procesarMeetingFathom`): empareja por contacto y hora, y lo dudoso va a la
// cola de revisión; aquí solo cambia DE DÓNDE salen las reuniones (la clave de cada closer en vez de la
// única de la subcuenta). Idempotente: una reunión que ya entró por otra vía (webhook, histórico o la
// clave de otro closer) se detecta como `ya_importadas`/`ya_en_revision` y no se duplica.

import type { SupabaseClient } from '@supabase/supabase-js'
import { ROLE_LABELS, type AppRole } from '@/lib/auth/permissions'
import { decryptSecret, encryptSecret, getConfigEncryptionKeyFingerprint } from '@/lib/config'
import { sincronizarFathomSubcuenta, type ResumenSyncFathomSubcuenta } from '@/lib/fathom/sync-subcuenta'
import { validarClaveFathom } from '@/lib/fathom/meetings'
import { tenantUsersQuery } from '@/lib/users'

export type ConexionFathom = {
  id: string
  tenant_id: string
  user_id: string
  api_key: string
  status: 'conectada' | 'error'
  last_sync_at: string | null
  last_error: string | null
  meetings_seen: number
}

export type EstadoConexionFathom = {
  conectada: boolean
  status: 'conectada' | 'error' | null
  ultimaSync: string | null
  ultimoError: string | null
  reunionesVistas: number
}

export const SIN_CONEXION: EstadoConexionFathom = {
  conectada: false,
  status: null,
  ultimaSync: null,
  ultimoError: null,
  reunionesVistas: 0,
}

const COLUMNAS = 'id,tenant_id,user_id,api_key,status,last_sync_at,last_error,meetings_seen'

/** La tabla aún no existe (migración sin aplicar): se trata como «sin conexiones», no como una avería. */
export function esTablaInexistente(mensaje: string | null | undefined): boolean {
  return /user_fathom_connections/.test(mensaje || '') && /(does not exist|schema cache|not find)/i.test(mensaje || '')
}

export function estadoPublico(c: ConexionFathom | null): EstadoConexionFathom {
  if (!c) return SIN_CONEXION
  return {
    conectada: c.status === 'conectada',
    status: c.status,
    ultimaSync: c.last_sync_at,
    ultimoError: c.last_error,
    reunionesVistas: c.meetings_seen,
  }
}

export async function leerConexionPersonal(
  sb: SupabaseClient,
  tenantId: string,
  userId: string
): Promise<ConexionFathom | null> {
  const { data, error } = await sb
    .from('user_fathom_connections')
    .select(COLUMNAS)
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as ConexionFathom | null) ?? null
}

export async function guardarConexionPersonal(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  apiKey: string
): Promise<{ ok: true } | { ok: false; error: string; codigo: 'clave_invalida' | 'error' | 'red' | 'vacia' }> {
  const clave = apiKey.trim()
  if (!clave) return { ok: false, error: 'Pega tu clave de API de Fathom', codigo: 'vacia' }
  const valida = await validarClaveFathom(clave)
  if (!valida.ok) {
    const error =
      valida.motivo === 'clave_invalida'
        ? 'Fathom no reconoce esa clave. Cópiala de Fathom › Settings › API Access.'
        : valida.motivo === 'red'
          ? 'No se pudo contactar con Fathom. Inténtalo de nuevo en un minuto.'
          : valida.detalle || 'Fathom devolvió un error'
    return { ok: false, error, codigo: valida.motivo }
  }
  const { error } = await sb.from('user_fathom_connections').upsert(
    {
      tenant_id: tenantId,
      user_id: userId,
      api_key: encryptSecret(clave),
      key_fingerprint: getConfigEncryptionKeyFingerprint(),
      status: 'conectada',
      last_error: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'tenant_id,user_id' }
  )
  if (error) return { ok: false, error: error.message, codigo: 'error' }
  return { ok: true }
}

export async function borrarConexionPersonal(sb: SupabaseClient, tenantId: string, userId: string): Promise<void> {
  const { error } = await sb.from('user_fathom_connections').delete().eq('tenant_id', tenantId).eq('user_id', userId)
  if (error) throw new Error(error.message)
}

export type ResumenSyncFathom = {
  vistas: number
  nuevas: number
  enRevision: number
  omitidas: number
  fallidas: number
  cortado: boolean
}

/**
 * Trae las reuniones MÁS RECIENTES de una conexión y las pasa por la ingesta canónica. Pocas páginas y
 * pequeñas a propósito: cada pasada del cron solo necesita lo nuevo, y el histórico completo sigue en
 * el botón de Integraciones. Un fallo de la clave deja la conexión en `error` con su motivo (nunca
 * silencioso) y NO borra nada.
 */
export async function sincronizarConexionPersonal(
  sb: SupabaseClient,
  conexion: ConexionFathom,
  opts: { paginas?: number; porPagina?: number; deadlineMs?: number } = {}
): Promise<ResumenSyncFathom> {
  let clave: string
  try {
    clave = decryptSecret(conexion.api_key)
  } catch {
    await marcar(sb, conexion, 'error', 'La clave guardada no se puede descifrar: vuelve a pegarla.')
    return { vistas: 0, nuevas: 0, enRevision: 0, omitidas: 0, fallidas: 0, cortado: false }
  }
  let r: ResumenSyncFathomSubcuenta
  try {
    // Mismo recorrido e ingesta que el botón y el cron de la subcuenta. La opción que cambia es
    // `omitirSinCandidatos`: la clave PERSONAL trae reuniones ajenas al negocio y esas NO se encolan.
    r = await sincronizarFathomSubcuenta(sb, conexion.tenant_id, clave, {
      paginas: Math.max(1, opts.paginas ?? 1),
      porPagina: opts.porPagina ?? 25,
      deadlineMs: opts.deadlineMs,
      omitirSinCandidatos: true,
      // La conexión es PERSONAL: sus reuniones solo pueden ir a citas de su dueño.
      closerId: conexion.user_id,
    })
  } catch (e) {
    await marcar(sb, conexion, 'error', e instanceof Error ? e.message.slice(0, 300) : 'Error al leer Fathom')
    return { vistas: 0, nuevas: 0, enRevision: 0, omitidas: 0, fallidas: 0, cortado: false }
  }
  if (r.error) {
    await marcar(sb, conexion, 'error', r.error.message.slice(0, 300))
    return {
      vistas: r.vistas,
      nuevas: r.emparejadas,
      enRevision: r.a_revision_ambiguas + r.a_revision_sin_candidatos,
      omitidas: r.omitidas + r.ya_importadas + r.ya_en_revision + r.sin_identificador,
      fallidas: r.fallidas,
      cortado: true,
    }
  }
  const resumen: ResumenSyncFathom = {
    vistas: r.vistas,
    nuevas: r.emparejadas,
    // Solo lo que de verdad va a la cola de revisión; las omitidas (sin cita candidata) NO entran.
    enRevision: r.a_revision_ambiguas + r.a_revision_sin_candidatos,
    omitidas: r.omitidas + r.ya_importadas + r.ya_en_revision + r.sin_identificador,
    fallidas: r.fallidas,
    cortado: r.cortado,
  }
  const { error: finErr } = await sb
    .from('user_fathom_connections')
    .update({
      status: 'conectada',
      last_error: null,
      last_sync_at: new Date().toISOString(),
      // Solo lo que ENTRÓ (emparejado o a revisión): las mismas 25 reuniones recientes se vuelven a ver en
      // cada pasada y sumarlas inflaría el contador sin que haya nada nuevo.
      meetings_seen: conexion.meetings_seen + resumen.nuevas + resumen.enRevision,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conexion.id)
  // El resumen ya está calculado; un fallo del sello de la conexión se ve a log.
  if (finErr) console.warn('[fathom-personal] no se pudo guardar el estado de la conexión:', finErr.message)
  return resumen
}

async function marcar(sb: SupabaseClient, c: ConexionFathom, status: 'conectada' | 'error', error: string) {
  const { error: markErr } = await sb
    .from('user_fathom_connections')
    .update({ status, last_error: error, last_sync_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', c.id)
  // Es el único rastro de por qué la conexión quedó en error: si no se escribe, se dice en log.
  if (markErr) console.warn('[fathom-personal] no se pudo marcar la conexión:', markErr.message)
}

// ── LISTADO PARA INTEGRACIONES ─────────────────────────────────────────────────────────────────────
// Roles que atienden llamadas y por tanto pueden necesitar su Fathom personal. Incluye admin porque
// en este negocio también cierra (ver isCloserRoleKey) y csm porque el equipo de éxito también graba.
const ROLES_EQUIPO_FATHOM = new Set(['closer', 'admin', 'csm', 'setter', 'director', 'manager', 'cold_caller'])

export type FilaConexionPersonal = {
  userId: string
  nombre: string
  rol: string | null
  rolLabel: string
  conectada: boolean
  status: 'conectada' | 'error' | null
  ultimaSync: string | null
  ultimoError: string | null
  reunionesVistas: number
}

type UsuarioConRol = {
  id: string
  full_name: string | null
  is_active: boolean | null
  roles?: { key?: string | null } | Array<{ key?: string | null }> | null
}

function rolDe(u: UsuarioConRol): string | null {
  const r = Array.isArray(u.roles) ? u.roles[0] : u.roles
  return typeof r?.key === 'string' && r.key ? r.key : null
}

function rolLabel(rol: string | null): string {
  if (!rol) return 'Sin rol'
  return ROLE_LABELS[rol as AppRole] ?? rol
}

/**
 * Todas las conexiones personales de la subcuenta + los usuarios del equipo de llamadas que aún no
 * tienen conexión. La clave NUNCA sale de aquí: solo estado, última sync y contador.
 *
 * Se listan los miembros de la subcuenta con rol de llamadas y, además, cualquier usuario que ya
 * tenga conexión personal en esta subcuenta (aunque su rol no sea de llamadas).
 */
export async function listarConexionesPersonales(
  sb: SupabaseClient,
  tenantId: string
): Promise<FilaConexionPersonal[]> {
  const [connRes, usersRes] = await Promise.all([
    sb
      .from('user_fathom_connections')
      .select('user_id,status,last_sync_at,last_error,meetings_seen')
      .eq('tenant_id', tenantId),
    tenantUsersQuery(sb, tenantId, 'id, full_name, is_active, roles(key)').eq('is_active', true),
  ])
  if (connRes.error && !esTablaInexistente(connRes.error.message)) {
    throw new Error(`No se pudieron leer las conexiones de Fathom: ${connRes.error.message}`)
  }
  if (usersRes.error) throw new Error(`No se pudieron leer los usuarios de la subcuenta: ${usersRes.error.message}`)

  const conexiones = new Map<
    string,
    { status: 'conectada' | 'error'; last_sync_at: string | null; last_error: string | null; meetings_seen: number }
  >()
  for (const c of (connRes.data ?? []) as Array<{
    user_id: string
    status: 'conectada' | 'error'
    last_sync_at: string | null
    last_error: string | null
    meetings_seen: number
  }>) {
    conexiones.set(c.user_id, c)
  }

  const usuarios = new Map<string, UsuarioConRol>()
  for (const u of (usersRes.data ?? []) as unknown as UsuarioConRol[]) usuarios.set(u.id, u)

  // Conexiones de usuarios que no sean miembros (p. ej. un closer invitado solo a conectar su cuenta):
  // la conexión ya está acotada a esta subcuenta, así que se muestra su nombre para poder gestionarla.
  const faltan = [...conexiones.keys()].filter((id) => !usuarios.has(id))
  if (faltan.length > 0) {
    const { data: extra, error: extraErr } = await sb
      .from('users')
      .select('id, full_name, is_active, roles(key)')
      .in('id', faltan)
    if (extraErr) throw new Error(`No se pudieron leer los usuarios conectados: ${extraErr.message}`)
    for (const u of (extra ?? []) as unknown as UsuarioConRol[]) usuarios.set(u.id, u)
  }

  const filas: FilaConexionPersonal[] = []
  for (const [id, u] of usuarios) {
    const rol = rolDe(u)
    const c = conexiones.get(id)
    const activo = u.is_active !== false
    if (!c && (!activo || !rol || !ROLES_EQUIPO_FATHOM.has(rol))) continue
    filas.push({
      userId: id,
      nombre: (u.full_name ?? '').trim() || 'Sin nombre',
      rol,
      rolLabel: rolLabel(rol),
      conectada: c?.status === 'conectada',
      status: c?.status ?? null,
      ultimaSync: c?.last_sync_at ?? null,
      ultimoError: c?.last_error ?? null,
      reunionesVistas: c?.meetings_seen ?? 0,
    })
  }
  // Primero lo que falta por conectar o está en error; las conectadas al final.
  const prioridad = (f: FilaConexionPersonal) => (f.status === null ? 0 : f.status === 'error' ? 1 : 2)
  return filas.sort((a, b) => prioridad(a) - prioridad(b) || a.nombre.localeCompare(b.nombre))
}
