// QUÉ CALENDARIOS DE GOHIGHLEVEL SON DE ESTA SUBCUENTA.
//
// Una misma cuenta de GHL puede tener calendarios de varios negocios. Importarlos todos metió citas y
// contactos de otro negocio en una subcuenta. Misma regla que las cuentas de Meta (docs/MONEY.md, D10):
// «sin selección» nunca es «todos». La sincronización, el histórico y el webhook pasan por aquí.

type Json = Record<string, unknown>

/** Lista separada por comas: ID o nombre exacto de cada calendario. */
export const CLAVE_CALENDARIOS = 'GHL_CALENDARIOS'

export const AVISO_SIN_CALENDARIOS =
  'No hay calendarios de GoHighLevel elegidos para esta subcuenta, así que no se importa ninguna cita. ' +
  'Escríbelos en Integraciones › GoHighLevel › Calendarios; «Probar conexión» te dice los que hay.'

export type CalendarioGhl = { id: string | null; nombre: string | null }

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// El ID de GHL distingue mayúsculas, pero dos que solo difieran en eso no son un caso real; el nombre sí
// se escribe a mano. Se comparan los dos sin mayúsculas ni espacios repetidos.
const clave = (v: string) => v.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()

export function calendariosPermitidos(valor: string | null | undefined): Set<string> {
  return new Set(
    (valor ?? '')
      .split(/[,;\n]/)
      .map(clave)
      .filter(Boolean)
  )
}

/**
 * Coincidencia exacta por ID o por nombre, nunca parcial: «Llamada» no puede abrir «Llamada estratégica».
 * Un nombre que contenga comas no se puede escribir en la lista: para ese calendario se usa su ID.
 */
export function esCalendarioPermitido(calendario: CalendarioGhl, permitidos: Set<string>): boolean {
  return [calendario.id, calendario.nombre].some((v) => Boolean(v) && permitidos.has(clave(v as string)))
}

/** El calendario que declara un aviso de GHL: objeto `calendar` (lo habitual) o campos planos. */
export function calendarioDeAviso(payload: Json): CalendarioGhl {
  const c = (payload.calendar && typeof payload.calendar === 'object' ? payload.calendar : {}) as Json
  return {
    id: texto(c.id) ?? texto(payload.calendarId) ?? texto(payload.calendar_id),
    nombre: texto(c.calendarName) ?? texto(c.name) ?? texto(payload.calendarName) ?? texto(payload.calendar_name),
  }
}

export type DecisionAviso = 'procesar' | 'sin_seleccion' | 'calendario_ajeno' | 'calendario_desconocido'

/**
 * PURO. Un aviso que no es de cita (alta de lead, progreso de vídeo) no lleva calendario y pasa. Uno de
 * cita solo pasa si su calendario está elegido; si no dice cuál es, no se puede saber de quién es.
 */
export function decidirAviso(payload: Json, esCita: boolean, permitidos: Set<string>): DecisionAviso {
  const calendario = calendarioDeAviso(payload)
  const declarado = Boolean(calendario.id || calendario.nombre)
  if (!esCita && !declarado) return 'procesar'
  if (permitidos.size === 0) return 'sin_seleccion'
  if (!declarado) return 'calendario_desconocido'
  return esCalendarioPermitido(calendario, permitidos) ? 'procesar' : 'calendario_ajeno'
}

/**
 * Los calendarios de la API que toca importar. Falla, en vez de devolver una lista vacía, si no hay
 * selección o si algún elegido no existe: un nombre mal escrito dejaría de traer citas sin que se viera.
 */
export function filtrarCalendarios(calendarios: Json[], permitidos: Set<string>): Json[] {
  if (permitidos.size === 0) throw new Error(AVISO_SIN_CALENDARIOS)
  const elegidos = calendarios.filter((c) =>
    esCalendarioPermitido({ id: texto(c.id), nombre: texto(c.name) }, permitidos)
  )
  const encontrados = new Set(
    elegidos.flatMap((c) => [texto(c.id), texto(c.name)].filter((v): v is string => Boolean(v)).map(clave))
  )
  const faltan = [...permitidos].filter((p) => !encontrados.has(p))
  if (faltan.length) {
    throw new Error(
      `No existe en GoHighLevel: ${faltan.join(', ')}. Corrige la lista en Integraciones › GoHighLevel › Calendarios.`
    )
  }
  return elegidos
}

/** Frase para «Probar conexión»: qué calendarios hay y cuáles se importan. */
export function resumenCalendarios(calendarios: Json[], permitidos: Set<string>): string {
  const lista = calendarios
    .map((c) => ({ id: texto(c.id), nombre: texto(c.name) }))
    .filter((c) => c.id || c.nombre)
    .map((c) => `${c.nombre ?? c.id}${esCalendarioPermitido(c, permitidos) ? ' (se importa)' : ''}`)
  if (!lista.length) return 'No se ve ningún calendario en esta cuenta.'
  const aviso = permitidos.size === 0 ? ' No hay ninguno elegido: no se importa ninguna cita.' : ''
  return `Calendarios: ${lista.join(' · ')}.${aviso}`
}
