import type { EventoInterno, Plataforma } from './catalogo'

// TIPOS COMPARTIDOS del motor de conversiones.

export type DatosContacto = {
  email?: string | null
  phone?: string | null
  firstName?: string | null
  lastName?: string | null
  /** Identificador propio estable (el id del contacto en la app). Mejora el emparejamiento. */
  externalId?: string | null
}

export type ClicsPublicidad = {
  /** `_fbc` / `_fbp` de Meta tal cual (no se hashean). */
  fbc?: string | null
  fbp?: string | null
  /** Identificador de clic de TikTok y cookie `_ttp`. */
  ttclid?: string | null
  ttp?: string | null
  /** Identificadores de clic de Google Ads. */
  gclid?: string | null
  gbraid?: string | null
  wbraid?: string | null
}

export type ValorConversion = {
  /** Importe en la moneda indicada. En la venta: lo COBRADO, bruto (MONEY.md §6 y §9). */
  importe: number
  moneda: string
}

export type Consentimiento = 'concedido' | 'denegado' | 'desconocido'

/** Lo que el motor necesita para construir un evento en cualquier plataforma. */
export type EntradaConversion = {
  evento: EventoInterno
  /** Nombre libre: se envía como evento personalizado en lugar del mapeo por defecto. */
  nombrePersonalizado?: string
  eventId: string
  ocurrioEn: Date
  url?: string | null
  contacto: DatosContacto
  clics: ClicsPublicidad
  clientIp?: string | null
  userAgent?: string | null
  valor?: ValorConversion | null
}

export type ResultadoDestino =
  | { plataforma: Plataforma; destinoId?: string; estado: 'enviado'; detalle?: string }
  | { plataforma: Plataforma; destinoId?: string; estado: 'omitido'; motivo: string }
  | { plataforma: Plataforma; destinoId?: string; estado: 'fallido'; error: string }
