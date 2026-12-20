import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfig } from '@/lib/config'
import { construirEventoCapi, enviarEventosCapi } from '@/lib/meta/capi'
import { DESTINO_ENTREGA, EVENTOS_INTERNOS, PLATAFORMAS, nombreEnPlataforma, type Plataforma } from './catalogo'
import { configDestinos, emisorActivo, politicaConsentimiento } from './config'
import { normalizarTelefonoE164 } from './identidad'
import { construirConversionGoogle, enviarGoogleAds, tieneSenalGoogle } from './google-ads'
import { construirEventoTikTok, enviarTikTok, tieneSenalTikTok } from './tiktok'
import type { Consentimiento, EntradaConversion, ResultadoDestino } from './tipos'

// DESPACHADOR ÚNICO de conversiones: un evento del negocio → todas las plataformas activas.
//
// REGLAS (cada una es una decisión, no un detalle):
//  · Apagado por defecto: sin `CONVERSIONES_ACTIVAS` no sale nada (evita duplicar con otro emisor, p. ej. GHL).
//  · Consentimiento: política `exigir` (defecto) o `asumir`; un `denegado` nunca se envía.
//  · Dinero: solo la VENTA lleva valor, y es lo COBRADO bruto (MONEY.md D5/D8). Sin importe y moneda válidos no se
//    envía; una reserva abierta no es compra. Nunca se calcula ni se estima un importe aquí.
//  · Antigüedad: Meta y TikTok no admiten eventos de más de 7 días; un evento viejo se omite, no se envía mal.
//  · Prueba: con `prueba` no se envía nada real (códigos TEST de Meta/TikTok, validateOnly en Google) y no se
//    registra en delivery_attempts.
//  · Best-effort: un fallo de una plataforma no afecta a las demás ni a quien llama.

const SIETE_DIAS_MS = 7 * 86_400_000
const TIMEOUT_MS = 8_000

export type ArgsDespacho = {
  sb: SupabaseClient
  tenantId: string
  entrada: EntradaConversion
  consentimiento: Consentimiento
  /** Solo para la venta: una reserva sin completar no es compra (MONEY.md D8). */
  reservaAbierta?: boolean
  /** Evento canónico que originó el envío, para dejar rastro en delivery_attempts. */
  canonicalEventId?: string | null
  /** Limita a estas plataformas (por defecto, todas las activas). */
  destinos?: readonly Plataforma[]
  /** Modo prueba: no se envía nada real. */
  prueba?: { metaTestCode?: string; tiktokTestCode?: string }
  ahora?: Date
  /** Inyectable en tests; por defecto la configuración de la subcuenta. */
  cargarConfig?: (tenantId: string) => Promise<Record<string, string>>
}

export type ResultadoDespacho = { resultados: ResultadoDestino[] }

const omitir = (plataforma: Plataforma, motivo: string): ResultadoDestino => ({ plataforma, estado: 'omitido', motivo })

function valorValido(a: EntradaConversion): boolean {
  const v = a.valor
  return !!v && Number.isFinite(v.importe) && v.importe > 0 && /^[A-Za-z]{3}$/.test(v.moneda)
}

export async function despacharConversion(a: ArgsDespacho): Promise<ResultadoDespacho> {
  const plataformas = (a.destinos?.length ? a.destinos : PLATAFORMAS) as readonly Plataforma[]
  const todas = (motivo: string): ResultadoDespacho => ({ resultados: plataformas.map((p) => omitir(p, motivo)) })
  const modoPrueba = !!a.prueba
  const ahora = a.ahora ?? new Date()
  const def = EVENTOS_INTERNOS[a.entrada.evento]

  if (!a.entrada.eventId?.trim()) return todas('sin_event_id')

  const cfg = await (a.cargarConfig ?? getTenantConfig)(a.tenantId)
  if (!modoPrueba && !emisorActivo(cfg)) return todas('emisor_apagado')

  if (!modoPrueba) {
    const politica = politicaConsentimiento(cfg)
    if (a.consentimiento === 'denegado') return todas('consentimiento_denegado')
    if (politica === 'exigir' && a.consentimiento !== 'concedido') return todas('sin_consentimiento')
  }

  // El valor solo viaja en los eventos que lo llevan por definición.
  let entrada = a.entrada
  if (!def.conValor && entrada.valor) entrada = { ...entrada, valor: null }
  if (def.conValor) {
    if (a.entrada.evento === 'venta' && a.reservaAbierta) return todas('reserva_abierta')
    if (!valorValido(entrada)) return todas('sin_valor_valido')
  }

  const edadMs = ahora.getTime() - entrada.ocurrioEn.getTime()
  const configs = configDestinos(cfg, { paraPrueba: modoPrueba })

  const enviarA = async (plataforma: Plataforma): Promise<ResultadoDestino> => {
    try {
      if (plataforma === 'meta') {
        if (!configs.meta) return omitir('meta', 'destino_apagado_o_sin_configurar')
        if (edadMs > SIETE_DIAS_MS) return omitir('meta', 'mas_de_7_dias')
        if (modoPrueba && !a.prueba?.metaTestCode) return omitir('meta', 'falta_codigo_de_prueba')
        // Meta pide el teléfono con prefijo de país: se normaliza a E.164 (y si es ambiguo, no se envía).
        const c = { ...entrada.contacto, phone: normalizarTelefonoE164(entrada.contacto.phone) }
        if (!c.email && !c.phone && !entrada.clics.fbc && !entrada.clics.fbp)
          return omitir('meta', 'sin_senal_de_emparejamiento')
        const nombre = nombreEnPlataforma(entrada.evento, 'meta', entrada.nombrePersonalizado).nombre
        const evento = construirEventoCapi({
          eventName: nombre,
          eventId: entrada.eventId,
          eventTime: entrada.ocurrioEn,
          url: entrada.url ?? null,
          contacto: c,
          fbc: entrada.clics.fbc ?? null,
          fbp: entrada.clics.fbp ?? null,
          clientIp: entrada.clientIp ?? null,
          userAgent: entrada.userAgent ?? null,
          value: entrada.valor?.importe ?? null,
          currency: entrada.valor?.moneda ?? null,
          customData: entrada.valor ? { valor_definicion: 'cobrado_bruto' } : null,
        })
        const t0 = Date.now()
        const r = await enviarEventosCapi(configs.meta, [evento], {
          timeoutMs: TIMEOUT_MS,
          testEventCode: a.prueba?.metaTestCode,
        })
        await registrar(a, 'meta', r.ok, r.ok ? null : r.error, Date.now() - t0, { fbtrace_id: r.fbtraceId })
        return r.ok
          ? { plataforma: 'meta', estado: 'enviado' }
          : { plataforma: 'meta', estado: 'fallido', error: r.error }
      }

      if (plataforma === 'tiktok') {
        if (!configs.tiktok) return omitir('tiktok', 'destino_apagado_o_sin_configurar')
        if (edadMs > SIETE_DIAS_MS) return omitir('tiktok', 'mas_de_7_dias')
        if (modoPrueba && !a.prueba?.tiktokTestCode) return omitir('tiktok', 'falta_codigo_de_prueba')
        if (!tieneSenalTikTok(entrada)) return omitir('tiktok', 'sin_senal_de_emparejamiento')
        const nombre = nombreEnPlataforma(entrada.evento, 'tiktok', entrada.nombrePersonalizado).nombre
        const t0 = Date.now()
        const r = await enviarTikTok(configs.tiktok, [construirEventoTikTok(entrada, nombre)], {
          timeoutMs: TIMEOUT_MS,
          testEventCode: a.prueba?.tiktokTestCode,
        })
        await registrar(a, 'tiktok', r.ok, r.ok ? null : r.error, Date.now() - t0, {})
        return r.ok
          ? { plataforma: 'tiktok', estado: 'enviado' }
          : { plataforma: 'tiktok', estado: 'fallido', error: r.error }
      }

      // Google Ads: la acción de conversión (no el nombre del evento) es lo que identifica qué se mide.
      if (!configs.google_ads) return omitir('google_ads', 'destino_apagado_o_sin_configurar')
      if (entrada.nombrePersonalizado) return omitir('google_ads', 'google_no_admite_nombre_libre')
      const accion = configs.google_ads.accionesPorEvento[entrada.evento]
      if (!accion) return omitir('google_ads', 'sin_accion_de_conversion')
      if (!tieneSenalGoogle(entrada)) return omitir('google_ads', 'sin_senal_de_emparejamiento')
      const t0 = Date.now()
      const r = await enviarGoogleAds(
        configs.google_ads,
        [construirConversionGoogle(entrada, configs.google_ads.customerId, accion)],
        { validateOnly: modoPrueba, timeoutMs: TIMEOUT_MS }
      )
      await registrar(a, 'google_ads', r.ok, r.ok ? null : r.error, Date.now() - t0, {})
      return r.ok
        ? { plataforma: 'google_ads', estado: 'enviado', detalle: r.detalle }
        : { plataforma: 'google_ads', estado: 'fallido', error: r.error }
    } catch (e) {
      return { plataforma, estado: 'fallido', error: e instanceof Error ? e.message : 'error desconocido' }
    }
  }

  return { resultados: await Promise.all(plataformas.map(enviarA)) }
}

async function registrar(
  a: ArgsDespacho,
  plataforma: Plataforma,
  ok: boolean,
  error: string | null,
  latenciaMs: number,
  resumen: Record<string, unknown>
): Promise<void> {
  // Las pruebas y los eventos sin evento canónico no dejan rastro: delivery_attempts cuelga de un evento canónico.
  if (a.prueba || !a.canonicalEventId) return
  const { error: err } = await a.sb.from('delivery_attempts').insert({
    tenant_id: a.tenantId,
    event_id: a.canonicalEventId,
    destination: DESTINO_ENTREGA[plataforma],
    status: ok ? 'accepted' : 'failed',
    http_status: null,
    latency_ms: latenciaMs,
    attempt_number: 1,
    last_error: ok ? null : (error ?? '').slice(0, 500),
    response_summary: resumen,
    sent_at: new Date().toISOString(),
  })
  if (err) console.warn(`[conversiones] no se pudo registrar delivery_attempts (${plataforma}):`, err.message)
}
