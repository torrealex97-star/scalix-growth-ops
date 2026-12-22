// ETAPA AUTOMÁTICA DEL PIPELINE DE SEGUIMIENTO.
//
// `followup_stage` es la columna del kanban de Seguimiento. Antes solo se rellenaba cuando
// alguien arrastraba la tarjeta, así que una agenda marcada en seguimiento (o ya vendida,
// descartada o no-show) caía siempre en «Sin clasificar». Esta función traduce las señales que
// ya existen en la agenda a la columna que le corresponde, para usarla tanto al escribir
// (rutas de estado / marcado / seguimiento) como al pintar las filas antiguas sin etapa.

export type FollowupStage =
  'pendiente_recontacto' | 'en_seguimiento_pago' | 'reagendado_pendiente' | 'cerrado' | 'descualificado'

export type SenalesEtapaSeguimiento = {
  status?: string | null
  result?: string | null
  needs_followup?: boolean | null
  /** Hay una venta activa enlazada a la agenda o a su contacto. */
  hasSale?: boolean
  /** contacts.lead_status del contacto de la agenda. */
  contactLeadStatus?: string | null
  /**
   * La agenda tiene grabación de Fathom: prueba que la llamada ocurrió. Si la asistencia
   * seguía sin marcar, se infiere «asistió» sin pisar una decisión humana ya tomada.
   */
  hasFathomEvidence?: boolean | null
}

const ESTADOS_CANCELADOS = ['cancelled', 'cancelled_admin', 'cancelled_lead', 'canceled', 'cancelada', 'no_show_cancel']
const ESTADOS_ATENDIDOS = ['show', 'completed']
const ESTADOS_SIN_RESOLVER = ['scheduled', 'confirmed', '']
const LEAD_STATUS_VENTA = ['venta', 'cliente']
const RESULTADOS_DESCARTADOS = ['no_interesado', 'no_cualificado', 'descartado']

export function derivarEtapaSeguimiento(s: SenalesEtapaSeguimiento): FollowupStage | null {
  const status = (s.status ?? '').trim().toLowerCase()
  const result = (s.result ?? '').trim().toLowerCase()
  const leadStatus = (s.contactLeadStatus ?? '').trim().toLowerCase()

  // Venta cerrada: es el final del pipeline aunque la cita se haya marcado como show o no-show.
  if (s.hasSale || LEAD_STATUS_VENTA.includes(leadStatus) || result === 'venta') return 'cerrado'

  // Descartada / cancelada / lead que no interesa o no cualifica.
  if (
    ESTADOS_CANCELADOS.includes(status) ||
    leadStatus === 'descartado' ||
    result === 'no_interesado' ||
    result === 'no_cualificado' ||
    result === 'descartado'
  ) {
    return 'descualificado'
  }

  // No se presentó: hay que recontactar para agendar otra llamada. Si el status ya dice que
  // asistió (show/completed, p. ej. por la grabación de Fathom), ese hecho manda sobre un
  // resultado antiguo de no-show.
  if (status === 'no_show' || (result === 'no_show' && !ESTADOS_ATENDIDOS.includes(status))) {
    return 'pendiente_recontacto'
  }

  // Quedó pendiente de una nueva fecha.
  if (status === 'rescheduled') return 'reagendado_pendiente'

  // Asistió (marcado a mano o inferido por la grabación de Fathom) sin venta ni descarte:
  // sigue en seguimiento de pago aunque no se haya marcado resultado o «seguimiento».
  const asistioInferido = ESTADOS_SIN_RESOLVER.includes(status) && s.hasFathomEvidence === true
  if (
    ESTADOS_ATENDIDOS.includes(status) ||
    asistioInferido ||
    status === 'seguimiento' ||
    result === 'seguimiento' ||
    s.needs_followup
  ) {
    return 'en_seguimiento_pago'
  }

  return null
}
