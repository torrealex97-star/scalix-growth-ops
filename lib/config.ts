import { createClient } from '@supabase/supabase-js'
import crypto from 'crypto'

// ─────────────────────────────────────────────────────────────────────────────
// SaaS Nivel 1 — configuración de integraciones por instalación.
//
// Las credenciales (Meta, Instagram, Calendly, Email, GHL, negocio) se guardan en
// la tabla `integration_settings` (cifradas si son secretas) y se leen SOLO en
// servidor con service-role. El env de Vercel queda como fallback para las claves
// que no se hayan configurado desde la app.
//
// AQUÍ NO SE VUELCA NADA A `process.env`. Existía un `ensureConfig(tenantId)` que lo hacía, para que
// el código que leía `process.env.X` siguiera funcionando sin cambios. Costó cara: `process.env` es
// global al proceso y nunca se limpia, así que en un cron que recorre todas las subcuentas dentro de
// la misma lambda, la segunda heredaba las credenciales de la primera y se llenaba con SUS datos,
// estampados con su propio tenant_id. Y un secreto borrado en el panel seguía vivo en memoria el
// resto de la vida de la lambda ("he borrado el App Secret y sigue dando el mismo error").
//
// La regla, ahora: la configuración se PASA como argumento (`getTenantConfig` /
// `getTenantConfigWithFallback` devuelven una instantánea aislada). Ver lib/meta/client.ts (MetaEnv),
// lib/instagram/client.ts (IgEnv), lib/youtube/client.ts (YoutubeEnv), lib/sequra/client.ts
// (SequraEnv), lib/email/resend.ts (MailEnv) y lib/calendly.ts (requireCalendlyToken).
// ─────────────────────────────────────────────────────────────────────────────

const ENC_PREFIX = 'enc:v1:'
const MIN_CONFIG_ENC_KEY_BYTES = 32
const FINGERPRINT_CONTEXT = 'growth-ops:config-enc-key-fingerprint:v1'

type EncryptionKeyState = { key: Buffer; fingerprint: string }
let encryptionKeyState: EncryptionKeyState | null = null

/**
 * Lee y valida la llave maestra UNA sola vez por proceso. No existe fallback: arrancar sin una
 * llave válida es más seguro que cifrar con material efímero que otra instancia jamás podrá leer.
 *
 * Se conserva la derivación histórica SHA-256(UTF-8) para no invalidar los `enc:v1` existentes.
 * El valor debe ser una cadena estable de al menos 32 bytes UTF-8 y sin espacios exteriores. Todas
 * las instancias y entornos que compartan datos deben recibir exactamente el mismo valor.
 */
function encryptionKey(): EncryptionKeyState {
  if (encryptionKeyState) return encryptionKeyState

  const raw = process.env.CONFIG_ENC_KEY
  if (!raw) {
    throw new Error('CONFIG_ENC_KEY es obligatoria: el servidor no puede iniciar el cifrado de integraciones')
  }
  if (raw !== raw.trim()) {
    throw new Error('CONFIG_ENC_KEY no puede contener espacios o saltos de línea al principio o al final')
  }
  if (Buffer.byteLength(raw, 'utf8') < MIN_CONFIG_ENC_KEY_BYTES) {
    throw new Error(`CONFIG_ENC_KEY debe tener al menos ${MIN_CONFIG_ENC_KEY_BYTES} bytes UTF-8`)
  }

  const key = crypto.createHash('sha256').update(raw, 'utf8').digest()
  const fingerprint = `hmac-sha256:v1:${crypto
    .createHmac('sha256', key)
    .update(FINGERPRINT_CONTEXT, 'utf8')
    .digest('hex')
    .slice(0, 24)}`
  encryptionKeyState = { key, fingerprint }
  return encryptionKeyState
}

/** Valida la configuración al arrancar sin exponer la llave ni su fingerprint. */
export function assertConfigEncryptionReady(): void {
  encryptionKey()
}

/** Identificador no reversible que acompaña a cada secreto cifrado. */
export function getConfigEncryptionKeyFingerprint(): string {
  return encryptionKey().fingerprint
}

export function encryptSecret(plain: string): string {
  const { key } = encryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ENC_PREFIX + Buffer.concat([iv, tag, enc]).toString('base64')
}

export function decryptSecret(stored: string): string {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return stored
  const { key } = encryptionKey()
  const raw = Buffer.from(stored.slice(ENC_PREFIX.length), 'base64')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const data = raw.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

export type SecretCryptoInspection = {
  status: 'not_encrypted' | 'ok' | 'fingerprint_mismatch' | 'decrypt_error'
  decryptable: boolean
  fingerprintMatches: boolean | null
}

/**
 * Diagnóstico sin texto claro: primero compara fingerprints y solo intenta descifrar cuando no hay
 * una incompatibilidad demostrada. `null` significa fila heredada sin fingerprint todavía.
 */
export function inspectEncryptedSecret(
  stored: string | null | undefined,
  storedFingerprint?: string | null
): SecretCryptoInspection {
  if (!stored?.startsWith(ENC_PREFIX)) {
    return { status: 'not_encrypted', decryptable: true, fingerprintMatches: null }
  }

  const currentFingerprint = getConfigEncryptionKeyFingerprint()
  if (storedFingerprint && storedFingerprint !== currentFingerprint) {
    return { status: 'fingerprint_mismatch', decryptable: false, fingerprintMatches: false }
  }

  try {
    decryptSecret(stored)
    return {
      status: 'ok',
      decryptable: true,
      fingerprintMatches: storedFingerprint ? true : null,
    }
  } catch {
    return {
      status: 'decrypt_error',
      decryptable: false,
      fingerprintMatches: storedFingerprint ? true : null,
    }
  }
}

/**
 * ¿El secreto guardado está cifrado con una CONFIG_ENC_KEY distinta a la actual (o corrupto)?
 * Ocurre al rotar la master key: el valor almacenado sigue ahí, `getTenantConfig` lo descarta en
 * silencio y TODO el código que lo consume ve "faltan credenciales" — un token vivo queda muerto
 * sin nadie sabiendo por qué. El panel de Integraciones lo usa para señalar el campo en rojo y
 * mandar la acción concreta: volver a pegar el valor (se re-cifra con la key actual).
 */
export function esIndescifrable(stored: string | null | undefined, storedFingerprint?: string | null): boolean {
  return !inspectEncryptedSecret(stored, storedFingerprint).decryptable
}

function isEncrypted(stored: string | null | undefined): boolean {
  return !!stored && stored.startsWith(ENC_PREFIX)
}

function svc() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

type Cache = { at: number; vals: Record<string, string> }
// Multi-tenant: cada subcuenta tiene sus propias credenciales en `integration_settings`
// (columna tenant_id). Antes esto era un único `Cache | null` global, compartido por TODAS
// las peticiones que atendiera la misma instancia de servidor durante 30s — con varias
// subcuentas, las credenciales de un tenant podían pisar las de otro en process.env durante
// ese margen. Ahora la caché va indexada por tenantId, y cada llamada exige un tenantId
// explícito (nada de "config por defecto").
const cacheByTenant = new Map<string, Cache>()
const TTL_MS = 30_000

// Devuelve una instantánea aislada para una petición concreta. Es la opción segura
// para código nuevo multi-tenant: no depende de mutar process.env, que es global al
// proceso y puede ser compartido por peticiones concurrentes de distintas subcuentas.
export async function getTenantConfig(tenantId: string, force = false): Promise<Record<string, string>> {
  if (!tenantId) return {}
  const cached = cacheByTenant.get(tenantId)
  if (!force && cached && Date.now() - cached.at < TTL_MS) return { ...cached.vals }
  try {
    const { data, error } = await svc()
      .from('integration_settings')
      .select('key,value,is_secret,key_fingerprint')
      .eq('tenant_id', tenantId)
    if (error) return {}
    const vals: Record<string, string> = {}
    for (const row of data ?? []) {
      const raw = (row as { value: string | null }).value
      if (!raw) continue
      let value = raw
      if ((row as { is_secret: boolean }).is_secret && isEncrypted(raw)) {
        const fingerprint = (row as { key_fingerprint?: string | null }).key_fingerprint
        const inspection = inspectEncryptedSecret(raw, fingerprint)
        if (!inspection.decryptable) {
          console.warn('[config] secreto de integración no disponible', {
            tenantId,
            key: (row as { key: string }).key,
            reason: inspection.status,
          })
          continue
        }
        value = decryptSecret(raw)
      }
      vals[(row as { key: string }).key] = value
    }
    cacheByTenant.set(tenantId, { at: Date.now(), vals })
    return { ...vals }
  } catch {
    return {}
  }
}

export async function getTenantConfigWithFallback(tenantId: string, force = false): Promise<Record<string, string>> {
  const tenant = await getTenantConfig(tenantId, force)
  const fallback: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value) fallback[key] = value
  return { ...fallback, ...tenant }
}

/**
 * Configuración explícita de cada subcuenta, leída en paralelo. Los crons reparten el turno por
 * credenciales: una subcuenta sin la clave de la integración no gasta turno. Nunca process.env
 * suelto entre vueltas del bucle: una subcuenta heredaba el token de la anterior.
 */
export async function configsDeSubcuentas<T extends { id: string }>(
  tenants: T[]
): Promise<Array<T & { cfg: Record<string, string> }>> {
  return Promise.all(tenants.map(async (tn) => ({ ...tn, cfg: await getTenantConfigWithFallback(tn.id, true) })))
}

// Invalida la caché (llamar tras guardar en el panel). Sin tenantId, invalida TODAS
// las subcuentas (usar solo en contextos sin tenant conocido).
export function invalidateConfigCache(tenantId?: string) {
  if (tenantId) cacheByTenant.delete(tenantId)
  else cacheByTenant.clear()
}
