// QUÉ PASÓ CON LAS AGENDAS: asistieron, no-show, canceladas, sin marcar y por celebrar (ficha M-07).
//
// Las cinco suman siempre el total. Asistencia y no-show van sobre las citas con resultado; cancelación, sobre
// todas las agendas. La reprogramada no cuenta aquí: cuenta en su nueva fecha.

import { isAttended, isRescheduled, summarizeAttendance } from '@/lib/appointments/status'
import { esOrigenAnuncio } from '@/lib/appointments/lead-origin'
import { canonicalizeAppointments } from '@/lib/canonical/dedup'
import { esOrigenDeRegistro, etiquetaDeCanal } from '@/lib/contacts/canal-alias'
import { originLabel } from '@/lib/ads/funnel'
import { medirAsistencia, type CitaTasa } from './tasas-ventas'

export type ResultadoAgendas = {
  agendas: number
  asistidas: number
  noPresentadas: number
  resueltas: number
  canceladas: number
  /** Ya pasaron y nadie ha dicho qué ocurrió. */
  sinMarcar: number
  porCelebrar: number
  pctAsistencia: number | null
  pctNoShow: number | null
  pctCancelacion: number | null
}

const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null)

export function medirResultado(citas: readonly CitaTasa[], ahora: Date = new Date()): ResultadoAgendas {
  const vigentes = citas.filter((c) => !isRescheduled(c.status))
  const r = summarizeAttendance(vigentes)
  const { sinMarcar } = medirAsistencia(vigentes, ahora)
  return {
    agendas: vigentes.length,
    asistidas: r.attended,
    noPresentadas: r.noShows,
    resueltas: r.resolved,
    canceladas: r.cancelled,
    sinMarcar,
    porCelebrar: r.unresolved - sinMarcar,
    pctAsistencia: r.showRate,
    pctNoShow: pct(r.noShows, r.resolved),
    pctCancelacion: pct(r.cancelled, vigentes.length),
  }
}

/** La misma llamada llega a veces dos veces (Calendly y GHL): cuenta una, y manda la que tiene resultado. */
export function agendasUnicas<
  T extends { id: string; contact_id: string | null; status: string; appointment_datetime: string | null },
>(citas: readonly T[]): T[] {
  const porId = new Map(citas.map((c) => [c.id, c]))
  return canonicalizeAppointments(
    citas.map((c) => ({
      id: c.id,
      contact_id: c.contact_id,
      status: c.status,
      calendly_event_id: null,
      calendar_event_id: null,
      scheduled_at: c.appointment_datetime,
    }))
  ).appointments.map((a) => porId.get(a.appointmentId)!)
}

/**
 * Las citas asistidas que acabaron en compra. Cada venta cuenta una vez: en su cita o, si no está enlazada, en la última
 * a la que asistió esa persona. Pasa solo ventas de verdad (`cuentaComoVenta`, docs/MONEY.md D8).
 */
export function citasConCompra(
  citas: readonly {
    id: string
    contact_id: string | null
    status: string | null
    appointment_datetime: string | null
  }[],
  ventas: readonly { contact_id: string | null; appointment_id?: string | null }[]
): Set<string> {
  const asistidas = new Set<string>()
  const ultima = new Map<string, { id: string; cuando: string }>()
  for (const c of citas) {
    if (!isAttended(c.status)) continue
    asistidas.add(c.id)
    const cuando = c.appointment_datetime ?? ''
    if (c.contact_id && cuando >= (ultima.get(c.contact_id)?.cuando ?? ''))
      ultima.set(c.contact_id, { id: c.id, cuando })
  }
  const out = new Set<string>()
  for (const v of ventas) {
    const cita =
      v.appointment_id && asistidas.has(v.appointment_id)
        ? v.appointment_id
        : v.contact_id && ultima.get(v.contact_id)?.id
    if (cita) out.add(cita)
  }
  return out
}

export type FilaResultado = ResultadoAgendas & { clave: string; compras: number; pctCompra: number | null }

export function medirConCompra(citas: readonly (CitaTasa & { compro?: boolean })[], ahora: Date = new Date()) {
  const r = medirResultado(citas, ahora)
  const compras = citas.filter((c) => c.compro).length
  return { ...r, compras, pctCompra: pct(compras, r.asistidas) }
}

/** Una fila por valor, de más a menos agendas. La suma de las filas es el total. */
export function desglosarResultado<T extends CitaTasa & { compro?: boolean }>(
  citas: readonly T[],
  clave: (cita: T) => string,
  ahora: Date = new Date()
): FilaResultado[] {
  const grupos = new Map<string, T[]>()
  for (const cita of citas) {
    const k = clave(cita)
    const grupo = grupos.get(k)
    if (grupo) grupo.push(cita)
    else grupos.set(k, [cita])
  }
  return [...grupos]
    .map(([k, suyas]) => ({ clave: k, ...medirConCompra(suyas, ahora) }))
    .filter((f) => f.agendas > 0)
    .sort((a, b) => b.agendas - a.agendas || a.clave.localeCompare(b.clave, 'es'))
}

export const SIN_FUENTE = 'Sin fuente'
const REDES: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
}

/** Por dónde llegó la persona. Sin señal no se supone nada: «Sin fuente». */
export function fuenteDeAgenda(senal: {
  utmSource?: string | null
  utmMedium?: string | null
  utmTerm?: string | null
  /** La cita se enlazó con un anuncio o campaña de Meta. */
  evidenciaAnuncio?: boolean
}): string {
  const fuente = (senal.utmSource ?? '').trim()
  const conocida = originLabel(fuente, senal.utmTerm)
  if (conocida.startsWith('IA Setting')) return conocida
  const canal = etiquetaDeCanal(fuente)
  const red = REDES[canal.toLowerCase()]
  if (esOrigenAnuncio(senal)) {
    const deMeta =
      senal.evidenciaAnuncio || !fuente || canal === 'Meta Ads' || red === 'Instagram' || red === 'Facebook'
    return deMeta || conocida === 'Meta Ads (pago)' ? 'Meta Ads (pago)' : `${red ?? canal} (pago)`
  }
  if (!fuente || esOrigenDeRegistro(fuente)) return SIN_FUENTE
  return red ? `${red} orgánico` : canal
}
