import { businessToday } from '@/lib/dates/business'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

/**
 * Qué ventas cuentan como «la de esta llamada» (ficha C-18), en el formato `.or()` de PostgREST: la vinculada a la
 * cita, o una de la misma persona sin cita vinculada y hecha desde el día de la llamada. La segunda no se puede dar por
 * suya con certeza, pero ante la duda no se invita a registrar otra: duplicar una venta duplica cobro y comisión.
 */
export function filtroVentaDeCita(cita: { id: string; contact_id: string | null; appointment_datetime: string }) {
  const vinculada = `appointment_id.eq.${cita.id}`
  if (!cita.contact_id) return vinculada
  const dia = businessToday(new Date(cita.appointment_datetime))
  return `${vinculada},and(appointment_id.is.null,contact_id.eq.${cita.contact_id},sale_date.gte.${dia})`
}

/** Alta de venta con la persona y la llamada ya puestas. */
export const rutaAltaDesdeCita = (tenant: string, contactId: string, citaId: string) =>
  `/${tenant}/ventas/registro/nueva?${new URLSearchParams({ contact: contactId, appointment: citaId })}`
