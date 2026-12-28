import { capiConfig, type ConfigCapi } from '@/lib/meta/capi'
import { EVENTOS_INTERNOS_LISTA, esEventoInterno, type EventoInterno, type Plataforma } from './catalogo'
import { VERSION_GOOGLE_ADS_POR_DEFECTO, type ConfigGoogleAds } from './google-ads'
import type { ConfigTikTok } from './tiktok'

// CONFIGURACIÓN DE LOS DESTINOS (puro): todo APAGADO por defecto y dicho en voz alta.
//
//   CONVERSIONES_ACTIVAS         interruptor general de la app como emisor. Mientras esté apagado el motor no
//                                envía nada, aunque cada destino tenga sus claves y su propio interruptor.
//                                Se enciende SOLO después de desactivar el envío de eventos de otros emisores
//                                (p. ej. GHL): dos emisores a la vez duplican conversiones.
//   CONVERSIONES_CONSENTIMIENTO  `exigir` (por defecto: solo se envía con el consentimiento concedido) o `asumir`
//                                (solo se bloquea si fue denegado). Es una decisión legal de la empresa.
//   CONVERSIONES_PERFIL          `cualificados` (por defecto) o `todos`: de quién se avisa (lib/conversiones/perfil.ts).
//   CONVERSIONES_PASOS_APAGADOS  pasos que no se avisan, separados por comas (p. ej. `asistencia`).
//   CONVERSIONES_REGLAS          qué respuestas encajan, en JSON (lib/conversiones/reglas.ts).
//   <DESTINO>_..._ENABLED        interruptor de cada plataforma.

type Cfg = Record<string, string | undefined>

const verdadero = (v: string | undefined) => /^(1|true)$/i.test((v ?? '').trim())
const texto = (v: string | undefined) => (v ?? '').trim()

export type PoliticaConsentimiento = 'exigir' | 'asumir'

export function politicaConsentimiento(cfg: Cfg): PoliticaConsentimiento {
  return texto(cfg.CONVERSIONES_CONSENTIMIENTO).toLowerCase() === 'asumir' ? 'asumir' : 'exigir'
}

/** Solo «todos», escrito así, abre el envío a quien no encaja: cualquier otro valor es «solo cualificados». */
export function soloCualificados(cfg: Cfg): boolean {
  return texto(cfg.CONVERSIONES_PERFIL).toLowerCase() !== 'todos'
}

export function pasosApagados(cfg: Cfg): EventoInterno[] {
  return texto(cfg.CONVERSIONES_PASOS_APAGADOS)
    .split(',')
    .map((x) => x.trim())
    .filter(esEventoInterno)
}

export function emisorActivo(cfg: Cfg): boolean {
  return verdadero(cfg.CONVERSIONES_ACTIVAS)
}

export function configTikTok(cfg: Cfg, opciones: { paraPrueba?: boolean } = {}): ConfigTikTok | null {
  const pixelCode = texto(cfg.TIKTOK_PIXEL_CODE)
  const accessToken = texto(cfg.TIKTOK_EVENTS_TOKEN)
  if (!opciones.paraPrueba && !verdadero(cfg.TIKTOK_EVENTS_ENABLED)) return null
  if (!/^[A-Za-z0-9]{8,40}$/.test(pixelCode) || !accessToken) return null
  return { pixelCode, accessToken }
}

export function nombreClaveAccionGoogle(evento: EventoInterno): string {
  return `GOOGLE_ADS_CA_${evento.toUpperCase()}`
}

export function configGoogleAds(cfg: Cfg, opciones: { paraPrueba?: boolean } = {}): ConfigGoogleAds | null {
  if (!opciones.paraPrueba && !verdadero(cfg.GOOGLE_ADS_CONVERSIONS_ENABLED)) return null
  const customerId = texto(cfg.GOOGLE_ADS_CUSTOMER_ID).replace(/-/g, '')
  const developerToken = texto(cfg.GOOGLE_ADS_DEVELOPER_TOKEN)
  const clientId = texto(cfg.GOOGLE_ADS_CLIENT_ID)
  const clientSecret = texto(cfg.GOOGLE_ADS_CLIENT_SECRET)
  const refreshToken = texto(cfg.GOOGLE_ADS_REFRESH_TOKEN)
  if (!/^\d{10}$/.test(customerId) || !developerToken || !clientId || !clientSecret || !refreshToken) return null
  const login = texto(cfg.GOOGLE_ADS_LOGIN_CUSTOMER_ID).replace(/-/g, '')
  const accionesPorEvento: Partial<Record<string, string>> = {}
  for (const ev of EVENTOS_INTERNOS_LISTA) {
    const id = texto(cfg[nombreClaveAccionGoogle(ev)])
    if (/^\d{5,20}$/.test(id)) accionesPorEvento[ev] = id
  }
  return {
    customerId,
    developerToken,
    clientId,
    clientSecret,
    refreshToken,
    loginCustomerId: /^\d{10}$/.test(login) ? login : null,
    apiVersion: /^v\d{2}$/.test(texto(cfg.GOOGLE_ADS_API_VERSION))
      ? texto(cfg.GOOGLE_ADS_API_VERSION)
      : VERSION_GOOGLE_ADS_POR_DEFECTO,
    accionesPorEvento,
  }
}

export type ConfigDestinos = {
  meta: ConfigCapi | null
  tiktok: ConfigTikTok | null
  google_ads: ConfigGoogleAds | null
}

/** Meta usa su configuración de siempre (`capiConfig`); en modo prueba se ignoran los interruptores de destino. */
export function configDestinos(cfg: Cfg, opciones: { paraPrueba?: boolean } = {}): ConfigDestinos {
  const meta = opciones.paraPrueba ? capiConfig({ ...cfg, META_CAPI_ENABLED: '1' }) : capiConfig(cfg)
  return { meta, tiktok: configTikTok(cfg, opciones), google_ads: configGoogleAds(cfg, opciones) }
}

export type EstadoDestino = {
  plataforma: Plataforma
  /** Tiene todas las claves necesarias. */
  configurado: boolean
  /** Su interruptor propio está encendido. */
  habilitado: boolean
  /** Claves que faltan (nombres, nunca valores). */
  faltan: string[]
}

export type EstadoConversiones = {
  emisorActivo: boolean
  consentimiento: PoliticaConsentimiento
  soloCualificados: boolean
  pasosApagados: EventoInterno[]
  destinos: EstadoDestino[]
  /** Eventos internos sin acción de conversión en Google Ads (esos eventos no se envían allí). */
  googleSinAccion: EventoInterno[]
}

function faltantes(cfg: Cfg, claves: string[]): string[] {
  return claves.filter((k) => !texto(cfg[k]))
}

/** Estado legible de la configuración, sin exponer ningún valor secreto. */
export function estadoConversiones(cfg: Cfg): EstadoConversiones {
  const faltanMeta = faltantes(cfg, ['META_PIXEL_ID', 'META_ACCESS_TOKEN'])
  const faltanTikTok = faltantes(cfg, ['TIKTOK_PIXEL_CODE', 'TIKTOK_EVENTS_TOKEN'])
  const faltanGoogle = faltantes(cfg, [
    'GOOGLE_ADS_CUSTOMER_ID',
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_REFRESH_TOKEN',
  ])
  const google = configGoogleAds(cfg, { paraPrueba: true })
  return {
    emisorActivo: emisorActivo(cfg),
    consentimiento: politicaConsentimiento(cfg),
    soloCualificados: soloCualificados(cfg),
    pasosApagados: pasosApagados(cfg),
    destinos: [
      {
        plataforma: 'meta',
        configurado: faltanMeta.length === 0,
        habilitado: verdadero(cfg.META_CAPI_ENABLED),
        faltan: faltanMeta,
      },
      {
        plataforma: 'tiktok',
        configurado: faltanTikTok.length === 0,
        habilitado: verdadero(cfg.TIKTOK_EVENTS_ENABLED),
        faltan: faltanTikTok,
      },
      {
        plataforma: 'google_ads',
        configurado: faltanGoogle.length === 0,
        habilitado: verdadero(cfg.GOOGLE_ADS_CONVERSIONS_ENABLED),
        faltan: faltanGoogle,
      },
    ],
    googleSinAccion: google
      ? EVENTOS_INTERNOS_LISTA.filter((ev) => !google.accionesPorEvento[ev])
      : [...EVENTOS_INTERNOS_LISTA],
  }
}

// ───────────────────────── varios píxeles / cuentas por plataforma ─────────────────────────

export type DestinosExtra = { meta: ConfigCapi[]; tiktok: ConfigTikTok[]; google_ads: ConfigGoogleAds[] }

const MAX_DESTINOS_EXTRA = 10

/**
 * Destinos ADICIONALES además del principal, en `CONVERSIONES_DESTINOS_EXTRA` (JSON, secreto porque lleva tokens):
 *   [{"plataforma":"meta","pixelId":"123…","token":"…"},
 *    {"plataforma":"tiktok","pixelCode":"C1…","token":"…"},
 *    {"plataforma":"google_ads","customerId":"1234567890","loginCustomerId":"…","acciones":{"venta":"7000000999"}}]
 * Google Ads reutiliza las credenciales OAuth y el developer token del destino principal (la misma persona
 * gestiona varias cuentas); cambian el cliente y las acciones de conversión. Una entrada mala se descarta y se
 * cuenta en `errores`: nunca tumba al resto ni se adivina.
 */
export function destinosExtra(cfg: Cfg): { destinos: DestinosExtra; errores: string[] } {
  const destinos: DestinosExtra = { meta: [], tiktok: [], google_ads: [] }
  const errores: string[] = []
  const bruto = texto(cfg.CONVERSIONES_DESTINOS_EXTRA)
  if (!bruto) return { destinos, errores }
  let lista: unknown
  try {
    lista = JSON.parse(bruto)
  } catch {
    return { destinos, errores: ['CONVERSIONES_DESTINOS_EXTRA no es un JSON válido: se ignora entero.'] }
  }
  if (!Array.isArray(lista)) return { destinos, errores: ['CONVERSIONES_DESTINOS_EXTRA debe ser una lista.'] }
  const principalGoogle = configGoogleAds(cfg, { paraPrueba: true })
  lista.slice(0, MAX_DESTINOS_EXTRA).forEach((raw, i) => {
    const e = (raw ?? {}) as Record<string, unknown>
    const s = (k: string) => (typeof e[k] === 'string' ? (e[k] as string).trim() : '')
    if (e.plataforma === 'meta') {
      const c = capiConfig({
        META_PIXEL_ID: s('pixelId'),
        META_ACCESS_TOKEN: s('token'),
        META_CAPI_ENABLED: '1',
        META_API_VERSION: cfg.META_API_VERSION,
      })
      if (c) destinos.meta.push(c)
      else errores.push(`Destino extra ${i + 1} (Meta): pixelId o token no válidos.`)
    } else if (e.plataforma === 'tiktok') {
      const c = configTikTok(
        { TIKTOK_PIXEL_CODE: s('pixelCode'), TIKTOK_EVENTS_TOKEN: s('token') },
        { paraPrueba: true }
      )
      if (c) destinos.tiktok.push(c)
      else errores.push(`Destino extra ${i + 1} (TikTok): pixelCode o token no válidos.`)
    } else if (e.plataforma === 'google_ads') {
      const customerId = s('customerId').replace(/-/g, '')
      if (!principalGoogle)
        errores.push(`Destino extra ${i + 1} (Google Ads): falta la configuración principal de Google Ads.`)
      else if (!/^\d{10}$/.test(customerId)) errores.push(`Destino extra ${i + 1} (Google Ads): customerId no válido.`)
      else {
        const acciones: Partial<Record<string, string>> = {}
        const bruta = (e.acciones ?? {}) as Record<string, unknown>
        for (const ev of EVENTOS_INTERNOS_LISTA) {
          const id = typeof bruta[ev] === 'string' ? (bruta[ev] as string).trim() : ''
          if (/^\d{5,20}$/.test(id)) acciones[ev] = id
        }
        const login = s('loginCustomerId').replace(/-/g, '')
        destinos.google_ads.push({
          ...principalGoogle,
          customerId,
          loginCustomerId: /^\d{10}$/.test(login) ? login : principalGoogle.loginCustomerId,
          accionesPorEvento: acciones,
        })
      }
    } else {
      errores.push(`Destino extra ${i + 1}: plataforma desconocida.`)
    }
  })
  return { destinos, errores }
}
