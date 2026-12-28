// «Mis agendas»: lo que el setter tiene a su nombre en el periodo elegido. Lógica pura: la pantalla
// solo pinta. La asistencia sale de `medirAsistencia` (la única cuenta de la app), no de aquí.

import { isAttended, isCancelled, isNoShow, isRescheduled } from '@/lib/appointments/status'
import { medirAsistencia } from '@/lib/metrics/tasas-ventas'

export type CitaMia = {
  id: string
  appointment_datetime: string | null
  status: string | null
  contacto: string | null
  contact_id: string | null
  /** Nota que dejó el setter en la agenda. */
  nota?: string | null
  /** Marcada para seguimiento. */
  enSeguimiento?: boolean
}

export type CategoriaCita = 'asistio' | 'no_asistio' | 'por_marcar' | 'proxima' | 'cancelada' | 'reagendada'
export type FiltroMisAgendas =
  'todas' | 'asistieron' | 'no_asistieron' | 'por_marcar' | 'proximas' | 'canceladas' | 'en_seguimiento'

const yaPaso = (c: Pick<CitaMia, 'appointment_datetime'>, ahora: Date) =>
  !!c.appointment_datetime && Date.parse(c.appointment_datetime) <= ahora.getTime()

/** Una cita cae en UNA sola categoría. Las que ya pasaron sin marcar son «por marcar», no «próximas». */
export function categoriaDeCita(c: Pick<CitaMia, 'status' | 'appointment_datetime'>, ahora: Date): CategoriaCita {
  if (isCancelled(c.status)) return 'cancelada'
  if (isRescheduled(c.status)) return 'reagendada'
  if (isAttended(c.status)) return 'asistio'
  if (isNoShow(c.status)) return 'no_asistio'
  return yaPaso(c, ahora) ? 'por_marcar' : 'proxima'
}

export type ResumenMisAgendas = {
  asignadas: number
  asistieron: number
  noAsistieron: number
  porMarcar: number
  proximas: number
  canceladas: number
  /** Agendas marcadas para seguimiento. */
  enSeguimiento: number
  /** Asistidas / (asistidas + no presentadas). `null` = aún sin citas resueltas: un hueco, no un 0. */
  asistencia: number | null
  ventas: number
}

export function resumenMisAgendas(
  citas: readonly CitaMia[],
  ventas: number,
  ahora: Date = new Date()
): ResumenMisAgendas {
  const n: Record<CategoriaCita, number> = {
    asistio: 0,
    no_asistio: 0,
    por_marcar: 0,
    proxima: 0,
    cancelada: 0,
    reagendada: 0,
  }
  for (const c of citas) n[categoriaDeCita(c, ahora)] += 1
  return {
    asignadas: citas.length,
    asistieron: n.asistio,
    noAsistieron: n.no_asistio,
    porMarcar: n.por_marcar,
    proximas: n.proxima,
    canceladas: n.cancelada,
    enSeguimiento: citas.filter((c) => c.enSeguimiento).length,
    asistencia: medirAsistencia(citas, ahora).valor,
    ventas,
  }
}

const CATEGORIA_DE_FILTRO: Record<Exclude<FiltroMisAgendas, 'todas' | 'en_seguimiento'>, CategoriaCita> = {
  asistieron: 'asistio',
  no_asistieron: 'no_asistio',
  por_marcar: 'por_marcar',
  proximas: 'proxima',
  canceladas: 'cancelada',
}

export function filtrarMisAgendas(
  citas: readonly CitaMia[],
  filtro: FiltroMisAgendas,
  ahora: Date = new Date()
): CitaMia[] {
  if (filtro === 'todas') return [...citas]
  if (filtro === 'en_seguimiento') return citas.filter((c) => c.enSeguimiento)
  const categoria = CATEGORIA_DE_FILTRO[filtro]
  return citas.filter((c) => categoriaDeCita(c, ahora) === categoria)
}
