// Cuentas de Apify por subcuenta para la búsqueda de colaboraciones.
//
// Cada fila de `colab_apify_accounts` guarda un token cifrado con CONFIG_ENC_KEY. El token en claro
// solo vive en memoria durante la petición; nunca vuelve al navegador. Si la subcuenta no tiene
// filas aquí, se usa como fallback el APIFY_API_TOKEN de Integraciones/env (cuenta heredada).

import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  assertConfigEncryptionReady,
  decryptSecret,
  encryptSecret,
  getConfigEncryptionKeyFingerprint,
  inspectEncryptedSecret,
} from '@/lib/config'
import { ApifyService } from '@/lib/social/apify'

export type CuentaApifyEjecutable = {
  id: string | null
  etiqueta: string
  token: string
  legacy: boolean
  ultimoUsoAt: string | null
  tieneError: boolean
}

export type CuentaApifyPublica = {
  id: string | null
  etiqueta: string
  titular: string | null
  username: string | null
  estado: 'activa' | 'pausada'
  legacy: boolean
  ultimoUsoAt: string | null
  ultimoError: string | null
  ultimoErrorAt: string | null
  createdAt: string | null
  indescifrable: boolean
}

type FilaCuenta = {
  id: string
  etiqueta: string
  titular: string | null
  token_encrypted: string
  token_fingerprint: string | null
  apify_username: string | null
  estado: 'activa' | 'pausada'
  ultimo_error: string | null
  ultimo_error_at: string | null
  ultimo_uso_at: string | null
  created_at: string
}

const COLUMNAS_CUENTA =
  'id, etiqueta, titular, token_encrypted, token_fingerprint, apify_username, estado, ultimo_error, ultimo_error_at, ultimo_uso_at, created_at'

const MAX_CUENTAS = 20

export function hashTokenApify(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex')
}

/** Valida la forma del token sin llamar a Apify. Devuelve el token limpio o null. */
export function normalizarTokenApify(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const token = raw.trim()
  if (token.length < 10 || token.length > 300) return null
  if (!/^\S+$/.test(token)) return null
  return token
}

function etiquetaLimpia(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const t = raw.trim().replace(/\s+/g, ' ').slice(0, 80)
  return t || null
}

function titularLimpio(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const t = raw.trim().replace(/\s+/g, ' ').slice(0, 120)
  return t || null
}

function esDescifrable(fila: Pick<FilaCuenta, 'token_encrypted' | 'token_fingerprint'>): boolean {
  try {
    return inspectEncryptedSecret(fila.token_encrypted, fila.token_fingerprint).decryptable
  } catch {
    // Sin CONFIG_ENC_KEY válida no se puede leer ningún token: se informa, no se finge vacío.
    return false
  }
}

function aPublica(fila: FilaCuenta): CuentaApifyPublica {
  return {
    id: fila.id,
    etiqueta: fila.etiqueta,
    titular: fila.titular,
    username: fila.apify_username,
    estado: fila.estado,
    legacy: false,
    ultimoUsoAt: fila.ultimo_uso_at,
    ultimoError: fila.ultimo_error,
    ultimoErrorAt: fila.ultimo_error_at,
    createdAt: fila.created_at,
    indescifrable: !esDescifrable(fila),
  }
}

function cuentaLegacyPublica(env: Record<string, string | undefined>): CuentaApifyPublica | null {
  if (!env.APIFY_API_TOKEN?.trim()) return null
  return {
    id: null,
    etiqueta: 'Token de Integraciones',
    titular: null,
    username: null,
    estado: 'activa',
    legacy: true,
    ultimoUsoAt: null,
    ultimoError: null,
    ultimoErrorAt: null,
    createdAt: null,
    indescifrable: false,
  }
}

export async function listarCuentasApifyPublicas(
  sb: SupabaseClient,
  tenantId: string,
  env: Record<string, string | undefined>
): Promise<{ ok: true; cuentas: CuentaApifyPublica[] } | { ok: false; error: string }> {
  const { data, error } = await sb
    .from('colab_apify_accounts')
    .select(COLUMNAS_CUENTA)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: true })
  if (error) return { ok: false, error: 'No se pudieron leer las cuentas de Apify' }
  const filas = (data ?? []) as FilaCuenta[]
  if (filas.length === 0) {
    const legacy = cuentaLegacyPublica(env)
    return { ok: true, cuentas: legacy ? [legacy] : [] }
  }
  return { ok: true, cuentas: filas.map(aPublica) }
}

/** Cuentas usables para lanzar una búsqueda, en orden de preferencia. */
export async function listarCuentasApifyEjecutables(
  sb: SupabaseClient,
  tenantId: string,
  env: Record<string, string | undefined>
): Promise<{ ok: true; cuentas: CuentaApifyEjecutable[] } | { ok: false; error: string }> {
  const { data, error } = await sb
    .from('colab_apify_accounts')
    .select(COLUMNAS_CUENTA)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: true })
  if (error) return { ok: false, error: 'No se pudieron leer las cuentas de Apify' }
  const filas = (data ?? []) as FilaCuenta[]
  if (filas.length === 0) {
    const token = env.APIFY_API_TOKEN?.trim()
    if (!token) return { ok: true, cuentas: [] }
    return {
      ok: true,
      cuentas: [
        {
          id: null,
          etiqueta: 'Token de Integraciones',
          token,
          legacy: true,
          ultimoUsoAt: null,
          tieneError: false,
        },
      ],
    }
  }

  const cuentas: CuentaApifyEjecutable[] = []
  for (const fila of filas) {
    if (fila.estado !== 'activa' || !esDescifrable(fila)) continue
    try {
      const token = decryptSecret(fila.token_encrypted)
      if (normalizarTokenApify(token)) {
        cuentas.push({
          id: fila.id,
          etiqueta: fila.etiqueta,
          token,
          legacy: false,
          ultimoUsoAt: fila.ultimo_uso_at,
          tieneError: !!fila.ultimo_error_at,
        })
      }
    } catch {
      // Fila indescifrable: se omite y se muestra el aviso en la lista pública.
    }
  }
  // Primero las que no tienen error reciente; luego la menos usada. Si una cuenta gratis agotó
  // créditos, la siguiente búsqueda prueba antes las demás y la agotada queda al final.
  cuentas.sort((a, b) => {
    const err = Number(a.tieneError) - Number(b.tieneError)
    if (err !== 0) return err
    const ta = a.ultimoUsoAt ? Date.parse(a.ultimoUsoAt) : 0
    const tb = b.ultimoUsoAt ? Date.parse(b.ultimoUsoAt) : 0
    return ta - tb
  })
  return { ok: true, cuentas }
}

/** Token para procesar un run ya lanzado (webhook/reconciliación), según la cuenta que lo lanzó. */
export async function tokenDeJobApify(
  sb: SupabaseClient,
  tenantId: string,
  accountId: string | null,
  env: Record<string, string | undefined>
): Promise<string | null> {
  if (!accountId) return env.APIFY_API_TOKEN?.trim() || null
  const { data, error } = await sb
    .from('colab_apify_accounts')
    .select('token_encrypted, token_fingerprint')
    .eq('tenant_id', tenantId)
    .eq('id', accountId)
    .maybeSingle()
  if (error) return null
  if (!data) return null
  try {
    const fila = data as { token_encrypted: string; token_fingerprint: string | null }
    const inspection = inspectEncryptedSecret(fila.token_encrypted, fila.token_fingerprint)
    if (!inspection.decryptable) return null
    return decryptSecret(fila.token_encrypted)
  } catch {
    return null
  }
}

export type ResultadoCuentaApify =
  { ok: true; cuenta?: CuentaApifyPublica; message?: string } | { ok: false; status: number; error: string }

export async function crearCuentaApify(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  input: { etiqueta?: unknown; titular?: unknown; token?: unknown }
): Promise<ResultadoCuentaApify> {
  const etiqueta = etiquetaLimpia(input.etiqueta)
  if (!etiqueta) return { ok: false, status: 400, error: 'Pon una etiqueta a la cuenta (máximo 80 caracteres)' }
  const token = normalizarTokenApify(input.token)
  if (!token) return { ok: false, status: 400, error: 'El token de Apify no tiene un formato válido' }
  try {
    assertConfigEncryptionReady()
  } catch (e) {
    return {
      ok: false,
      status: 503,
      error: e instanceof Error ? e.message : 'CONFIG_ENC_KEY no es válida',
    }
  }

  const { count, error: countError } = await sb
    .from('colab_apify_accounts')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
  if (countError) return { ok: false, status: 500, error: 'No se pudieron comprobar las cuentas de Apify' }
  if ((count ?? 0) >= MAX_CUENTAS) {
    return { ok: false, status: 409, error: `Máximo ${MAX_CUENTAS} cuentas de Apify por subcuenta` }
  }

  const tokenHash = hashTokenApify(token)
  const { data: repetida, error: dupError } = await sb
    .from('colab_apify_accounts')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (dupError) return { ok: false, status: 500, error: 'No se pudo comprobar si el token ya existe' }
  if (repetida) return { ok: false, status: 409, error: 'Ese token ya está conectado en esta subcuenta' }

  const prueba = await ApifyService.validateConnection(token)
  if (!prueba.ok) {
    return {
      ok: false,
      status: 400,
      error: `Apify rechazó el token: ${prueba.error || 'conexión no válida'}`,
    }
  }

  const ahora = new Date().toISOString()
  const { data, error } = await sb
    .from('colab_apify_accounts')
    .insert({
      tenant_id: tenantId,
      etiqueta,
      titular: titularLimpio(input.titular),
      token_encrypted: encryptSecret(token),
      token_fingerprint: getConfigEncryptionKeyFingerprint(),
      token_hash: tokenHash,
      apify_username: prueba.username || null,
      estado: 'activa',
      created_by: userId,
      created_at: ahora,
      updated_at: ahora,
    })
    .select(COLUMNAS_CUENTA)
    .single()
  if (error?.code === '23505') {
    return { ok: false, status: 409, error: 'Ese token ya está conectado en esta subcuenta' }
  }
  if (error || !data) {
    return { ok: false, status: 500, error: error?.message || 'No se pudo guardar la cuenta de Apify' }
  }
  const fila = data as FilaCuenta
  const { error: auditError } = await sb.from('audit_logs').insert({
    tenant_id: tenantId,
    actor_user_id: userId,
    entity_type: 'colab_apify_account',
    entity_id: fila.id,
    action: 'create',
    new_values: { etiqueta, titular: fila.titular, username: fila.apify_username },
  })
  if (auditError) console.error('[colaboraciones] cuenta Apify sin auditoría:', auditError.message)
  return { ok: true, cuenta: aPublica(fila) }
}

export async function actualizarCuentaApify(
  sb: SupabaseClient,
  tenantId: string,
  id: string,
  accion: 'probar' | 'pausar' | 'activar'
): Promise<ResultadoCuentaApify & { probeOk?: boolean }> {
  const { data: previa, error: readError } = await sb
    .from('colab_apify_accounts')
    .select(COLUMNAS_CUENTA)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (readError) return { ok: false, status: 500, error: 'No se pudo leer la cuenta de Apify' }
  if (!previa) return { ok: false, status: 404, error: 'Cuenta de Apify no encontrada' }
  const fila = previa as FilaCuenta
  const ahora = new Date().toISOString()

  if (accion === 'pausar' || accion === 'activar') {
    const update: Record<string, unknown> = {
      estado: accion === 'pausar' ? 'pausada' : 'activa',
      updated_at: ahora,
    }
    if (accion === 'activar') {
      update.ultimo_error = null
      update.ultimo_error_at = null
    }
    const { data, error } = await sb
      .from('colab_apify_accounts')
      .update(update)
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .select(COLUMNAS_CUENTA)
      .maybeSingle()
    if (error || !data) return { ok: false, status: 500, error: 'No se pudo actualizar la cuenta de Apify' }
    return {
      ok: true,
      cuenta: aPublica(data as FilaCuenta),
      message: accion === 'pausar' ? 'Cuenta pausada' : 'Cuenta activada',
    }
  }

  if (!esDescifrable(fila)) {
    return {
      ok: false,
      status: 400,
      error: 'No se puede descifrar el token guardado con la clave actual: quita la cuenta y vuelve a conectarla',
    }
  }
  let token: string
  try {
    token = decryptSecret(fila.token_encrypted)
  } catch {
    return { ok: false, status: 400, error: 'No se pudo descifrar el token guardado' }
  }
  const prueba = await ApifyService.validateConnection(token)
  const update = prueba.ok
    ? {
        apify_username: prueba.username || fila.apify_username,
        ultimo_error: null,
        ultimo_error_at: null,
        updated_at: ahora,
      }
    : {
        ultimo_error: (prueba.error || 'Token inválido').slice(0, 500),
        ultimo_error_at: ahora,
        updated_at: ahora,
      }
  const { data, error } = await sb
    .from('colab_apify_accounts')
    .update(update)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select(COLUMNAS_CUENTA)
    .maybeSingle()
  if (error || !data) return { ok: false, status: 500, error: 'No se pudo guardar la comprobación de la cuenta' }
  return {
    ok: true,
    cuenta: aPublica(data as FilaCuenta),
    probeOk: prueba.ok,
    message: prueba.ok
      ? `Token válido${prueba.username ? `: @${prueba.username}` : ''}`
      : `Apify rechazó el token: ${prueba.error || 'error desconocido'}`,
  }
}

export async function eliminarCuentaApify(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  id: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { count, error: countError } = await sb
    .from('colab_search_jobs')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('apify_account_id', id)
    .in('estado', ['pendiente', 'procesando'])
  if (countError) return { ok: false, status: 500, error: 'No se pudieron comprobar las búsquedas en curso' }
  if ((count ?? 0) > 0) {
    return {
      ok: false,
      status: 409,
      error: 'Hay búsquedas en curso con esta cuenta: espera a que terminen antes de quitarla',
    }
  }
  const { data: previa, error: readError } = await sb
    .from('colab_apify_accounts')
    .select('etiqueta, apify_username')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (readError) return { ok: false, status: 500, error: 'No se pudo leer la cuenta de Apify' }
  if (!previa) return { ok: false, status: 404, error: 'Cuenta de Apify no encontrada' }
  const { data: borrada, error } = await sb
    .from('colab_apify_accounts')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, status: 500, error: 'No se pudo quitar la cuenta de Apify' }
  if (!borrada) return { ok: false, status: 404, error: 'Cuenta de Apify no encontrada' }
  const { error: auditError } = await sb.from('audit_logs').insert({
    tenant_id: tenantId,
    actor_user_id: userId,
    entity_type: 'colab_apify_account',
    entity_id: id,
    action: 'delete',
    old_values: previa,
  })
  if (auditError) console.error('[colaboraciones] baja de cuenta Apify sin auditoría:', auditError.message)
  return { ok: true }
}
