import { hashEmailGoogle, hashTelefonoE164 } from './identidad'
import type { EntradaConversion } from './tipos'

// GOOGLE ADS · SUBIDA DE CONVERSIONES (clic y conversiones mejoradas para clientes potenciales). Servidor →
// Google Ads API `uploadClickConversions`. Autenticación OAuth2 con refresh token + cabecera developer-token.
//
// - Cada conversión lleva `orderId` = el event_id: Google deduplica por él.
// - Hace falta un gclid/gbraid/wbraid O un identificador de usuario hasheado (correo/teléfono).
// - Para usuarios del EEE Google exige declarar el consentimiento (adUserData y adPersonalization): se envía
//   GRANTED y el motor NO llama aquí si el consentimiento no está concedido.
// - Modo prueba: `validateOnly: true` valida la petición sin crear ninguna conversión.

export type ConfigGoogleAds = {
  customerId: string
  developerToken: string
  clientId: string
  clientSecret: string
  refreshToken: string
  loginCustomerId: string | null
  apiVersion: string
  /** ID numérico de la acción de conversión por evento interno (se crea en Google Ads › Objetivos › Conversiones). */
  accionesPorEvento: Partial<Record<string, string>>
}

export const VERSION_GOOGLE_ADS_POR_DEFECTO = 'v21'

const sinNulos = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''))

const dos = (n: number) => String(n).padStart(2, '0')

/** «yyyy-mm-dd hh:mm:ss+00:00» en UTC, el formato que exige la API. */
export function fechaGoogle(d: Date): string {
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}+00:00`
}

export function tieneSenalGoogle(e: EntradaConversion): boolean {
  return !!(
    e.clics.gclid?.trim() ||
    e.clics.gbraid?.trim() ||
    e.clics.wbraid?.trim() ||
    hashEmailGoogle(e.contacto.email) ||
    hashTelefonoE164(e.contacto.phone)
  )
}

export function construirConversionGoogle(
  e: EntradaConversion,
  customerId: string,
  accionId: string
): Record<string, unknown> {
  const userIdentifiers: Record<string, string>[] = []
  const em = hashEmailGoogle(e.contacto.email)
  const ph = hashTelefonoE164(e.contacto.phone)
  if (em) userIdentifiers.push({ hashedEmail: em })
  if (ph) userIdentifiers.push({ hashedPhoneNumber: ph })
  const conversion: Record<string, unknown> = sinNulos({
    conversionAction: `customers/${customerId}/conversionActions/${accionId}`,
    conversionDateTime: fechaGoogle(e.ocurrioEn),
    orderId: e.eventId.slice(0, 128),
    gclid: e.clics.gclid?.trim() || null,
    gbraid: e.clics.gbraid?.trim() || null,
    wbraid: e.clics.wbraid?.trim() || null,
    consent: { adUserData: 'GRANTED', adPersonalization: 'GRANTED' },
  })
  if (userIdentifiers.length) conversion.userIdentifiers = userIdentifiers
  if (e.valor) {
    conversion.conversionValue = e.valor.importe
    conversion.currencyCode = e.valor.moneda.toUpperCase()
  }
  return conversion
}

export type ResultadoEnvioGoogle = { ok: true; detalle?: string } | { ok: false; error: string }

// El token de acceso dura ~1 h: se reutiliza dentro de la misma instancia en vez de pedir uno por conversión.
const cacheToken = new Map<string, { token: string; caducaMs: number }>()

/** Solo para tests. */
export function vaciarCacheTokenGoogle(): void {
  cacheToken.clear()
}

export async function accessToken(
  cfg: ConfigGoogleAds,
  timeoutMs: number
): Promise<{ token: string } | { error: string }> {
  const clave = `${cfg.clientId}|${cfg.refreshToken}`
  const hit = cacheToken.get(clave)
  if (hit && hit.caducaMs > Date.now() + 60_000) return { token: hit.token }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
      grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }
  if (!res.ok || !json.access_token) {
    return { error: `Google no concedió el token (${json.error_description ?? json.error ?? res.status})` }
  }
  cacheToken.set(clave, { token: json.access_token, caducaMs: Date.now() + (json.expires_in ?? 3000) * 1000 })
  return { token: json.access_token }
}

export async function enviarGoogleAds(
  cfg: ConfigGoogleAds,
  conversiones: Record<string, unknown>[],
  opciones: { validateOnly?: boolean; timeoutMs?: number } = {}
): Promise<ResultadoEnvioGoogle> {
  const timeoutMs = opciones.timeoutMs ?? 15_000
  try {
    const t = await accessToken(cfg, timeoutMs)
    if ('error' in t) return { ok: false, error: t.error }
    const res = await fetch(
      `https://googleads.googleapis.com/${cfg.apiVersion}/customers/${cfg.customerId}:uploadClickConversions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${t.token}`,
          'developer-token': cfg.developerToken,
          ...(cfg.loginCustomerId ? { 'login-customer-id': cfg.loginCustomerId } : {}),
        },
        body: JSON.stringify({
          conversions: conversiones,
          partialFailure: true,
          validateOnly: !!opciones.validateOnly,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      }
    )
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string }
      partialFailureError?: { message?: string }
    }
    if (!res.ok) return { ok: false, error: json.error?.message ?? `Google Ads respondió ${res.status}` }
    // Con partialFailure, un error por conversión llega en un 200: no es un éxito.
    if (json.partialFailureError)
      return { ok: false, error: json.partialFailureError.message ?? 'Fallo parcial en Google Ads' }
    return { ok: true, detalle: opciones.validateOnly ? 'Validada (no se creó ninguna conversión)' : undefined }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo contactar con Google Ads' }
  }
}
