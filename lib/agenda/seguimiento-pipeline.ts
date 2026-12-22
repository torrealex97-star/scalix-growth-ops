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
}

const ESTADOS_CANCELADOS = ['cancelled', 'cancelled_admin', 'cancelled_lead', 'canceled', 'cancelada', 'no_show_cancel']

export function derivarEtapaSeguimiento(s: SenalesEtapaSeguimiento): FollowupStage | null {
  const status = (s.status ?? '').trim().toLowerCase()
  const result = (s.result ?? '').trim().toLowerCase()

  // Venta cerrada: es el final del pipeline aunque la cita se haya marcado como show.
  if (s.hasSale || result === 'venta') return 'cerrado'

  // Descartada / cancelada / lead que no interesa o no cualifica.
  if (
    ESTADOS_CANCELADOS.includes(status) ||
    result === 'no_interesado' ||
    result === 'no_cualificado' ||
    result === 'descartado'
  ) {
    return 'descualificado'
  }

  // No se presentó: hay que recontactar para agendar otra llamada.
  if (status === 'no_show' || result === 'no_show') return 'pendiente_recontacto'

  // Quedó pendiente de una nueva fecha.
  if (status === 'rescheduled') return 'reagendado_pendiente'

  // Seguimiento activo (asistió y sigue negociando o alguien lo marcó a mano).
  if (status === 'seguimiento' || result === 'seguimiento' || s.needs_followup) return 'en_seguimiento_pago'

  return null
}
