import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfig } from '@/lib/config'
import { construirEventoCapi, enviarEventosCapi } from '@/lib/meta/capi'
import { DESTINO_ENTREGA, EVENTOS_INTERNOS, PLATAFORMAS, nombreEnPlataforma, type Plataforma } from './catalogo'
import { configDestinos, destinosExtra, emisorActivo, politicaConsentimiento } from './config'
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
  /** `destinoId`: en prueba, el píxel/cuenta concreto a probar (por defecto, solo el principal). */
  prueba?: { metaTestCode?: string; tiktokTestCode?: string; destinoId?: string }
  ahora?: Date
  /** Destinos ya cubiertos (`<plataforma>:<destinoId>`): se saltan sin llamar (reintentos del barrido). */
  yaCubiertos?: ReadonlySet<string>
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
  // Un evento con fecha futura (reloj desajustado) lo rechazan las plataformas: mejor omitirlo que enviarlo mal.
  if (edadMs < -5 * 60_000) return todas('evento_futuro')
  const principal = configDestinos(cfg, { paraPrueba: modoPrueba })
  const extra = destinosExtra(cfg).destinos

  // Varios píxeles/cuentas por plataforma: el principal más los extra. En prueba solo uno (el principal o el
  // indicado), porque un código TEST pertenece a UN píxel concreto.
  const destinosDe = (p: Plataforma): { id: string; cfg: unknown }[] => {
    const lista: { id: string; cfg: unknown }[] = []
    if (p === 'meta') {
      if (principal.meta) lista.push({ id: principal.meta.pixelId, cfg: principal.meta })
      for (const c of extra.meta) lista.push({ id: c.pixelId, cfg: c })
    } else if (p === 'tiktok') {
      if (principal.tiktok) lista.push({ id: principal.tiktok.pixelCode, cfg: principal.tiktok })
      for (const c of extra.tiktok) lista.push({ id: c.pixelCode, cfg: c })
    } else {
      if (principal.google_ads) lista.push({ id: principal.google_ads.customerId, cfg: principal.google_ads })
      for (const c of extra.google_ads) lista.push({ id: c.customerId, cfg: c })
    }
    if (!modoPrueba) return lista.filter((d) => !a.yaCubiertos?.has(`${p}:${d.id}`))
    const elegido = a.prueba?.destinoId
    return elegido ? lista.filter((d) => d.id === elegido) : lista.slice(0, 1)
  }

  const enviarA = async (plataforma: Plataforma, destino: { id: string; cfg: unknown }): Promise<ResultadoDestino> => {
    const destinoId = destino.id
    const omitirD = (motivo: string): ResultadoDestino => ({ plataforma, destinoId, estado: 'omitido', motivo })
    try {
      if (plataforma === 'meta') {
        const conf = destino.cfg as NonNullable<typeof principal.meta>
        if (edadMs > SIETE_DIAS_MS) return omitirD('mas_de_7_dias')
        if (modoPrueba && !a.prueba?.metaTestCode) return omitirD('falta_codigo_de_prueba')
        // Meta pide el teléfono con prefijo de país: se normaliza a E.164 (y si es ambiguo, no se envía).
        const c = { ...entrada.contacto, phone: normalizarTelefonoE164(entrada.contacto.phone) }
        if (!c.email && !c.phone && !entrada.clics.fbc && !entrada.clics.fbp)
          return omitirD('sin_senal_de_emparejamiento')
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
        const r = await enviarEventosCapi(conf, [evento], {
          timeoutMs: TIMEOUT_MS,
          testEventCode: a.prueba?.metaTestCode,
        })
        await registrar(a, 'meta', r.ok, r.ok ? null : r.error, Date.now() - t0, {
          fbtrace_id: r.fbtraceId,
          destino: destinoId,
        })
        return r.ok
          ? { plataforma, destinoId, estado: 'enviado' }
          : { plataforma, destinoId, estado: 'fallido', error: r.error }
      }

      if (plataforma === 'tiktok') {
        const conf = destino.cfg as NonNullable<typeof principal.tiktok>
        if (edadMs > SIETE_DIAS_MS) return omitirD('mas_de_7_dias')
        if (modoPrueba && !a.prueba?.tiktokTestCode) return omitirD('falta_codigo_de_prueba')
        if (!tieneSenalTikTok(entrada)) return omitirD('sin_senal_de_emparejamiento')
        const nombre = nombreEnPlataforma(entrada.evento, 'tiktok', entrada.nombrePersonalizado).nombre
        const t0 = Date.now()
        const r = await enviarTikTok(conf, [construirEventoTikTok(entrada, nombre)], {
          timeoutMs: TIMEOUT_MS,
          testEventCode: a.prueba?.tiktokTestCode,
        })
        await registrar(a, 'tiktok', r.ok, r.ok ? null : r.error, Date.now() - t0, { destino: destinoId })
        return r.ok
          ? { plataforma, destinoId, estado: 'enviado' }
          : { plataforma, destinoId, estado: 'fallido', error: r.error }
      }

      // Google Ads: la acción de conversión (no el nombre del evento) es lo que identifica qué se mide.
      const conf = destino.cfg as NonNullable<typeof principal.google_ads>
      if (entrada.nombrePersonalizado) return omitirD('google_no_admite_nombre_libre')
      const accion = conf.accionesPorEvento[entrada.evento]
      if (!accion) return omitirD('sin_accion_de_conversion')
      if (!tieneSenalGoogle(entrada)) return omitirD('sin_senal_de_emparejamiento')
      const t0 = Date.now()
      const r = await enviarGoogleAds(conf, [construirConversionGoogle(entrada, conf.customerId, accion)], {
        validateOnly: modoPrueba,
        timeoutMs: TIMEOUT_MS,
      })
      await registrar(a, 'google_ads', r.ok, r.ok ? null : r.error, Date.now() - t0, { destino: destinoId })
      return r.ok
        ? { plataforma, destinoId, estado: 'enviado', detalle: r.detalle }
        : { plataforma, destinoId, estado: 'fallido', error: r.error }
    } catch (e) {
      return { plataforma, destinoId, estado: 'fallido', error: e instanceof Error ? e.message : 'error desconocido' }
    }
  }

  const tareas = plataformas.flatMap((p) => {
    const lista = destinosDe(p)
    return lista.length
      ? lista.map((d) => enviarA(p, d))
      : [Promise.resolve<ResultadoDestino>(omitir(p, 'destino_apagado_o_sin_configurar'))]
  })
  return { resultados: await Promise.all(tareas) }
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
