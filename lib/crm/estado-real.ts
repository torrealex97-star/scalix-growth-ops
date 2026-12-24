// ESTADO REAL DE UN CONTACTO, calculado con sus citas y sus ventas.
//
// `contacts.lead_status` se escribe al crear o agendar y casi nunca se corrige después: quien asistió o
// compró seguía figurando como «Registrado». Aquí se deduce de los hechos y lo guardado solo decide cuando
// no hay ninguno. No se reescribe nada en la base de datos.
import { isAttended, isCancelled, isNoShow, isRescheduled } from '@/lib/appointments/status'
import { LEAD_STATUSES, type LeadStatus } from '@/lib/lead-status'

export type EstadoReal = LeadStatus | 'no_asistio' | 'asistio'

export type CitaMinima = { status: string | null; appointment_datetime: string | null }
export type VentaMinima = {
  status: string | null
  reservation_completed_at: string | null
  payment_plans?: { method: string | null } | { method: string | null }[] | null
}

const EXTRA: { value: EstadoReal; label: string; color: string }[] = [
  { value: 'no_asistio', label: 'No asistió', color: 'bg-red-500/20 text-red-400 border-red-500/30' },
  { value: 'asistio', label: 'Asistió · sin venta', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
]

/** En el orden del embudo: lo que se deduce de la cita va justo después de «Agendado». */
export const ESTADOS_REALES: { value: EstadoReal; label: string; color: string }[] = LEAD_STATUSES.flatMap((s) =>
  s.value === 'agendado' ? [s, ...EXTRA] : [s]
)

export const estadoRealMeta = (e: string) => ESTADOS_REALES.find((x) => x.value === e) ?? ESTADOS_REALES[0]

/** Los que una persona puede poner a mano. El resto sale de una cita o de una venta. */
const ESTADOS_A_MANO: LeadStatus[] = [
  'registrado',
  'whatsapp_enviado',
  'llamado',
  'no_contesta',
  'en_seguimiento',
  'descartado',
]

const metodo = (v: VentaMinima) =>
  (Array.isArray(v.payment_plans) ? v.payment_plans[0]?.method : v.payment_plans?.method) ?? null

/**
 * Lo que dicen los hechos, o `null` si no hay ninguno que cuente.
 * Una reserva sin completar no es una venta (docs/MONEY.md, D8); una venta devuelta entera o anulada, tampoco.
 */
export function estadoDeHechos(citas: CitaMinima[], ventas: VentaMinima[]): EstadoReal | null {
  const vivas = ventas.filter((v) => v.status === 'active' || v.status === 'partial_refund')
  const esReservaAbierta = (v: VentaMinima) => metodo(v) === 'reserva' && !v.reservation_completed_at
  if (vivas.some((v) => !esReservaAbierta(v))) return 'venta'
  if (vivas.length > 0) return 'reserva'
  // Quien ya asistió sigue siendo «asistió» aunque después se le cancele otra cita.
  if (citas.some((c) => isAttended(c.status))) return 'asistio'
  const cuentan = citas
    .filter((c) => !isCancelled(c.status) && !isRescheduled(c.status))
    .sort((a, b) => (b.appointment_datetime ?? '').localeCompare(a.appointment_datetime ?? ''))
  if (cuentan.length === 0) return null
  const ultima = cuentan[0].status
  if (isNoShow(ultima)) return 'no_asistio'
  if (ultima === 'reserva') return 'reserva'
  if (ultima === 'seguimiento') return 'en_seguimiento'
  return 'agendado'
}

/** El descarte puesto a mano manda sobre todo; después, los hechos; y si no hay, lo guardado. */
export function estadoReal(guardado: string | null | undefined, hechos: EstadoReal | null | undefined): EstadoReal {
  if (guardado === 'descartado') return 'descartado'
  if (hechos) return hechos
  return LEAD_STATUSES.some((s) => s.value === guardado) ? (guardado as LeadStatus) : 'registrado'
}

/**
 * Qué se puede elegir en el desplegable. Con una cita o una venta de por medio el estado no se discute: solo se
 * puede descartar (o quitar el descarte). Sin hechos, los estados que pone una persona.
 */
export function opcionesDeEstado(
  guardado: string | null | undefined,
  hechos: EstadoReal | null | undefined
): { value: EstadoReal; label: string }[] {
  const actual = estadoRealMeta(estadoReal(guardado, hechos))
  if (hechos) {
    return actual.value === 'descartado'
      ? [actual, { value: 'registrado', label: `Quitar descarte (${estadoRealMeta(hechos).label})` }]
      : [actual, estadoRealMeta('descartado')]
  }
  const aMano = ESTADOS_A_MANO.map((e) => estadoRealMeta(e))
  return aMano.some((e) => e.value === actual.value) ? aMano : [actual, ...aMano]
}
