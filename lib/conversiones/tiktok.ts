import { hashEmailEstandar, hashIdentificadorExterno, hashTelefonoE164 } from './identidad'
import type { EntradaConversion } from './tipos'

// TIKTOK EVENTS API (servidor → TikTok). Endpoint v1.3 «event/track», autenticado con la cabecera Access-Token.
// Los datos personales van en SHA-256 y las claves de clic (ttclid, ttp) tal cual. El evento de prueba exige un
// test_event_code: con él TikTok lo muestra solo en «Test Events» y no lo cuenta en producción.

export type ConfigTikTok = { pixelCode: string; accessToken: string }

const URL_TIKTOK = 'https://business-api.tiktok.com/open_api/v1.3/event/track/'

const sinNulos = <T extends Record<string, unknown>>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''))

export function construirEventoTikTok(e: EntradaConversion, nombre: string): Record<string, unknown> {
  const c = e.contacto
  const user = sinNulos({
    email: hashEmailEstandar(c.email),
    phone: hashTelefonoE164(c.phone),
    external_id: hashIdentificadorExterno(c.externalId),
    ttclid: e.clics.ttclid?.trim() || null,
    ttp: e.clics.ttp?.trim() || null,
    ip: e.clientIp ?? null,
    user_agent: e.userAgent ?? null,
  })
  const evento: Record<string, unknown> = {
    event: nombre,
    event_time: Math.floor(e.ocurrioEn.getTime() / 1000),
    event_id: e.eventId,
    user,
  }
  if (e.url) evento.page = { url: e.url }
  if (e.valor) evento.properties = { value: e.valor.importe, currency: e.valor.moneda.toUpperCase() }
  return evento
}

/** TikTok necesita al menos una señal para emparejar; sin ninguna el evento no sirve y solo ensucia. */
export function tieneSenalTikTok(e: EntradaConversion): boolean {
  return !!(
    hashEmailEstandar(e.contacto.email) ||
    hashTelefonoE164(e.contacto.phone) ||
    e.clics.ttclid?.trim() ||
    e.clics.ttp?.trim()
  )
}

export type ResultadoEnvio = { ok: true; detalle?: string } | { ok: false; error: string }

export async function enviarTikTok(
  cfg: ConfigTikTok,
  eventos: Record<string, unknown>[],
  opciones: { testEventCode?: string; timeoutMs?: number } = {}
): Promise<ResultadoEnvio> {
  try {
    const res = await fetch(URL_TIKTOK, {
      method: 'POST',
      // El token va en cabecera, no en la URL, para que no acabe en logs de acceso.
      headers: { 'Content-Type': 'application/json', 'Access-Token': cfg.accessToken },
      body: JSON.stringify({
        event_source: 'web',
        event_source_id: cfg.pixelCode,
        ...(opciones.testEventCode ? { test_event_code: opciones.testEventCode } : {}),
        data: eventos,
      }),
      signal: AbortSignal.timeout(opciones.timeoutMs ?? 15_000),
    })
    const json = (await res.json().catch(() => ({}))) as { code?: number; message?: string }
    // TikTok responde 200 con `code` distinto de 0 cuando algo va mal.
    if (!res.ok || (typeof json.code === 'number' && json.code !== 0)) {
      return { ok: false, error: json.message ?? `TikTok respondió ${res.status}` }
    }
    return { ok: true, detalle: json.message }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo contactar con TikTok' }
  }
}
