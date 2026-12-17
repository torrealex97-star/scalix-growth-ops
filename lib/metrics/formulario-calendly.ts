// ¿ALGÚN CALENDARIO DE CALENDLY PIDE MENOS PREGUNTAS QUE EL FORMULARIO HABITUAL?
//
// POR QUÉ EXISTE. Un tipo de evento duplicado con el formulario corto (solo el teléfono) recibió 169
// reservas sin dejar una sola respuesta puntuable. La sincronización trajo esas citas sin ningún error:
// el fallo no era de la integración, era del formulario, y por eso nadie lo veía hasta que faltaban
// datos en las agendas. Esta comprobación compara las respuestas de cada calendario con las del
// formulario más habitual de la subcuenta y avisa del que se queda corto.
//
// ES PURA: recibe las citas ya leídas y devuelve los calendarios cortos. Sin red y sin base, para
// poder probarla con datos inventados.
//
// QUÉ ES «LO ESPERADO». La cifra de respuestas más repetida entre las reservas de Calendly del tramo
// leído (la moda; en empate, la más alta). No se usa el máximo porque una cita antigua con dos
// preguntas de más convertía en «corto» al formulario normal; la moda es lo que pregunta el formulario
// que usa casi todo el mundo. Si solo hay un calendario y todas sus reservas traen lo mismo, la moda
// es esa misma cifra y no hay aviso: sin otra referencia no se puede afirmar que falte algo.

import { isCancelled, isRescheduled } from '@/lib/appointments/status'
import { extraerRespuestas } from '@/lib/metrics/respuestas-formulario'

type CitaFormulario = {
  external_source?: string | null
  status?: string | null
  raw_payload?: unknown
}

export type CalendarioCorto = {
  /** URI del tipo de evento de Calendly, o el nombre si el payload no trae URI. */
  eventType: string
  nombre: string
  /** Reservas vivas del calendario en el tramo leído (sin canceladas ni reagendadas). */
  reservas: number
  /** De esas, cuántas traen menos respuestas que el formulario habitual. */
  conMenosRespuestas: number
  /** La reserva que más respuestas trae en ese calendario: si no llega a las esperadas, el formulario es corto. */
  maxRespuestas: number
  respuestasEsperadas: number
}

export type RevisionFormularios = {
  /** Respuestas del formulario habitual. `null` si no hay reservas de Calendly legibles. */
  respuestasEsperadas: number | null
  formulariosCortos: CalendarioCorto[]
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** Calendario y respuestas de una cita, solo si es de Calendly y trae payload legible. */
function datosDeCita(cita: CitaFormulario): { eventType: string; nombre: string; respuestas: number } | null {
  if (cita.external_source !== 'calendly') return null
  const payload = cita.raw_payload
  if (!esObjeto(payload)) return null
  const event = esObjeto(payload.event) ? payload.event : {}
  const nombre = texto(event.name) || 'Calendly'
  const eventType = texto(event.event_type) || nombre
  return { eventType, nombre, respuestas: extraerRespuestas(payload, 'calendly').length }
}

/** La cifra de respuestas más repetida. En empate, la más alta. `null` sin observaciones. */
export function respuestasHabituales(cuentas: number[]): number | null {
  if (cuentas.length === 0) return null
  const frecuencia = new Map<number, number>()
  for (const n of cuentas) frecuencia.set(n, (frecuencia.get(n) ?? 0) + 1)
  let mejor = -1
  let veces = 0
  for (const [n, f] of frecuencia) {
    if (f > veces || (f === veces && n > mejor)) {
      mejor = n
      veces = f
    }
  }
  return mejor
}

/**
 * Revisa las citas leídas y devuelve los calendarios cuyo formulario no llega a las respuestas del
 * formulario habitual. Las canceladas y reagendadas no cuentan: no son reservas vigentes.
 */
export function revisarFormulariosCalendly(citas: CitaFormulario[]): RevisionFormularios {
  const porCalendario = new Map<
    string,
    { nombre: string; reservas: number; conMenosRespuestas: number; maxRespuestas: number; cuentas: number[] }
  >()

  for (const cita of citas) {
    if (isCancelled(cita.status) || isRescheduled(cita.status)) continue
    const datos = datosDeCita(cita)
    if (!datos) continue
    const grupo = porCalendario.get(datos.eventType) ?? {
      nombre: datos.nombre,
      reservas: 0,
      conMenosRespuestas: 0,
      maxRespuestas: 0,
      cuentas: [],
    }
    grupo.reservas += 1
    grupo.maxRespuestas = Math.max(grupo.maxRespuestas, datos.respuestas)
    grupo.cuentas.push(datos.respuestas)
    porCalendario.set(datos.eventType, grupo)
  }

  const todasLasCuentas = [...porCalendario.values()].flatMap((g) => g.cuentas)
  const respuestasEsperadas = respuestasHabituales(todasLasCuentas)

  if (respuestasEsperadas === null || respuestasEsperadas <= 0) {
    return { respuestasEsperadas, formulariosCortos: [] }
  }

  const formulariosCortos: CalendarioCorto[] = []
  for (const [eventType, grupo] of porCalendario) {
    // Se avisa del calendario cuyo formulario ENTERO se queda corto: si una cita antigua del tramo
    // trae las respuestas completas, el formulario pide las preguntas y no hay nada que arreglar.
    if (grupo.maxRespuestas >= respuestasEsperadas) continue
    formulariosCortos.push({
      eventType,
      nombre: grupo.nombre,
      reservas: grupo.reservas,
      conMenosRespuestas: grupo.cuentas.filter((n) => n < respuestasEsperadas).length,
      maxRespuestas: grupo.maxRespuestas,
      respuestasEsperadas,
    })
  }

  formulariosCortos.sort((a, b) => b.reservas - a.reservas || a.nombre.localeCompare(b.nombre))
  return { respuestasEsperadas, formulariosCortos }
}
