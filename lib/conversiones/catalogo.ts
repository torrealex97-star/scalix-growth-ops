// CATÁLOGO DE CONVERSIONES (puro): qué eventos de negocio se envían a las plataformas de anuncios y con qué
// nombre en cada una. Un evento interno es la verdad del negocio (lead, agenda, venta…); cada plataforma lo
// recibe con su nombre estándar si existe uno equivalente y, si no, como evento PERSONALIZADO.
//
// Los nombres por defecto son una propuesta razonable, no una verdad: los estándar de Meta y TikTok están
// documentados, pero los personalizados y el mapeo de agenda/asistencia/oferta en TikTok hay que comprobarlos en
// su herramienta de eventos de prueba antes de optimizar campañas con ellos (ver docs/CONVERSIONES.md).

export type Plataforma = 'meta' | 'tiktok' | 'google_ads'
export const PLATAFORMAS: readonly Plataforma[] = ['meta', 'tiktok', 'google_ads']

export type EventoInterno = 'lead' | 'lead_cualificado' | 'agenda' | 'asistencia' | 'oferta' | 'venta'
export const EVENTOS_INTERNOS_LISTA: readonly EventoInterno[] = [
  'lead',
  'lead_cualificado',
  'agenda',
  'asistencia',
  'oferta',
  'venta',
]

export type DefinicionEvento = {
  etiqueta: string
  descripcion: string
  /** El evento lleva importe y moneda (solo la venta). */
  conValor: boolean
}

export const EVENTOS_INTERNOS: Record<EventoInterno, DefinicionEvento> = {
  lead: { etiqueta: 'Lead', descripcion: 'Envía el formulario de cualificación.', conValor: false },
  lead_cualificado: {
    etiqueta: 'Lead cualificado',
    descripcion: 'El formulario la deja como cualificada (el perfil que buscas).',
    conValor: false,
  },
  agenda: { etiqueta: 'Agenda', descripcion: 'Reserva una llamada.', conValor: false },
  asistencia: {
    etiqueta: 'Llamada asistida',
    descripcion: 'Asiste a la llamada (marcada por el closer).',
    conValor: false,
  },
  oferta: { etiqueta: 'Oferta presentada', descripcion: 'Se le presenta la oferta en la llamada.', conValor: false },
  venta: {
    etiqueta: 'Venta',
    descripcion: 'Primer cobro confirmado de una venta (valor = cobrado, bruto). Una reserva abierta NO es venta.',
    conValor: true,
  },
}

export type NombreEvento = { nombre: string; estandar: boolean }

export const NOMBRES_POR_DEFECTO: Record<EventoInterno, Record<Plataforma, NombreEvento>> = {
  lead: {
    meta: { nombre: 'Lead', estandar: true },
    tiktok: { nombre: 'SubmitForm', estandar: true },
    google_ads: { nombre: 'lead', estandar: false },
  },
  lead_cualificado: {
    meta: { nombre: 'LeadCualificado', estandar: false },
    tiktok: { nombre: 'LeadCualificado', estandar: false },
    google_ads: { nombre: 'lead_cualificado', estandar: false },
  },
  agenda: {
    meta: { nombre: 'Schedule', estandar: true },
    tiktok: { nombre: 'Schedule', estandar: false },
    google_ads: { nombre: 'agenda', estandar: false },
  },
  asistencia: {
    meta: { nombre: 'LlamadaAsistida', estandar: false },
    tiktok: { nombre: 'LlamadaAsistida', estandar: false },
    google_ads: { nombre: 'asistencia', estandar: false },
  },
  oferta: {
    meta: { nombre: 'OfertaPresentada', estandar: false },
    tiktok: { nombre: 'OfertaPresentada', estandar: false },
    google_ads: { nombre: 'oferta', estandar: false },
  },
  venta: {
    meta: { nombre: 'Purchase', estandar: true },
    tiktok: { nombre: 'CompletePayment', estandar: true },
    google_ads: { nombre: 'venta', estandar: false },
  },
}

/** Valor del campo `destination` en delivery_attempts por plataforma (Meta conserva el que ya existía). */
export const DESTINO_ENTREGA: Record<Plataforma, string> = {
  meta: 'meta_capi',
  tiktok: 'tiktok_events',
  google_ads: 'google_ads',
}

const NOMBRE_PERSONALIZADO = /^[A-Za-z][A-Za-z0-9_]{1,39}$/

/** null = válido. Un nombre libre solo admite letras, números y guion bajo, empieza por letra y ≤ 40 caracteres. */
export function validarNombrePersonalizado(n: unknown): string | null {
  if (typeof n !== 'string' || !NOMBRE_PERSONALIZADO.test(n)) {
    return 'El nombre del evento personalizado solo admite letras, números y guion bajo, empieza por letra y tiene hasta 40 caracteres.'
  }
  return null
}

export function nombreEnPlataforma(
  evento: EventoInterno,
  plataforma: Plataforma,
  personalizado?: string
): NombreEvento {
  if (personalizado) return { nombre: personalizado, estandar: false }
  return NOMBRES_POR_DEFECTO[evento][plataforma]
}

export function esEventoInterno(v: unknown): v is EventoInterno {
  return typeof v === 'string' && (EVENTOS_INTERNOS_LISTA as readonly string[]).includes(v)
}

export function esPlataforma(v: unknown): v is Plataforma {
  return typeof v === 'string' && (PLATAFORMAS as readonly string[]).includes(v)
}

/** event_id determinista: el mismo hecho produce siempre el mismo id y la plataforma no lo cuenta dos veces. */
export function idEventoConversion(evento: EventoInterno | string, idInterno: string): string {
  return `${evento}_${idInterno}`
}
