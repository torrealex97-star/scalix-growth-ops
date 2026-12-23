import type { SupabaseClient } from '@supabase/supabase-js'
import { businessStartOfDay } from '@/lib/dates/business'
import { leerPaginado } from '@/lib/launch/filas'
import { leerAjustes } from './config'
import { leerVentasColdCalling, type VentaDeCaller } from './comisiones'
import { ESTADOS_LLAMADA } from './estados'

// INFORME POR CALLER DEL PERIODO FACTURADO (CC-5).
//
// Se guarda como snapshot en `commission_invoices.caller_report` cuando la cold caller envía su
// factura, para que dirección vea lo mismo que ella vio al enviarla. Los números salen de datos
// reales del módulo de cold calling: eventos del mes y ventas que cuentan (mismo criterio que la
// comisión). Nunca se rellena con ceros si una lectura falla: se lanza el error.
//
//   · llamadas: eventos `estado` con un estado que prueba llamada (ESTADOS_LLAMADA), hechos por
//     la propia caller sobre sus leads. WhatsApp no cuenta como llamada.
//   · seguimientos: notas, recordatorios y estados `whatsapp` hechos por la propia caller.
//   · ventas: ventas del mes cuyo caller es ella (las mismas que generan comisión).

export type InformeCaller = {
  periodo: string
  llamadas: number
  seguimientos: number
  ventas: number
  importeVentas: number
}

export type EventoInformeCaller = {
  tipo: string
  status: string | null
  actor_id: string | null
  caller_id: string
  created_at: string
}

type VentaInforme = Pick<VentaDeCaller, 'callerId' | 'fecha' | 'importe'>

const YM = /^(\d{4})-(0[1-9]|1[0-2])$/
const LLAMADAS = new Set<string>(ESTADOS_LLAMADA)

/** Mes YYYY-MM real, o null. */
export function mesFacturacionValido(value: unknown): value is string {
  return typeof value === 'string' && YM.test(value)
}

/** Límites [desde, hasta) del mes en la zona del negocio, en ISO UTC; null si el mes no es válido. */
export function rangoMesNegocio(ym: string): { desde: string; hasta: string } | null {
  if (!mesFacturacionValido(ym)) return null
  const [year, month] = ym.split('-').map(Number)
  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1
  const start = businessStartOfDay(`${ym}-01`)
  const end = businessStartOfDay(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01`)
  if (!start || !end) return null
  return { desde: start.toISOString(), hasta: end.toISOString() }
}

/** Cuenta llamadas y seguimientos de la caller dentro del rango (si se pasa). */
export function contarActividadCaller(
  eventos: EventoInformeCaller[],
  callerId: string,
  rango?: { desde: string; hasta: string }
): { llamadas: number; seguimientos: number } {
  let llamadas = 0
  let seguimientos = 0
  for (const ev of eventos) {
    if (ev.caller_id !== callerId || ev.actor_id !== callerId) continue
    if (rango && (ev.created_at < rango.desde || ev.created_at >= rango.hasta)) continue
    if (ev.tipo === 'estado' && ev.status && LLAMADAS.has(ev.status)) llamadas += 1
    if (ev.tipo === 'nota' || ev.tipo === 'recordatorio' || (ev.tipo === 'estado' && ev.status === 'whatsapp')) {
      seguimientos += 1
    }
  }
  return { llamadas, seguimientos }
}

/** Ventas de la caller en el mes (por el mes natural de su instante normalizado) y suma de comisión. */
export function contarVentasCaller(
  ventas: VentaInforme[],
  callerId: string,
  ym: string
): { ventas: number; importeVentas: number } {
  const propias = ventas.filter((v) => v.callerId === callerId && v.fecha.slice(0, 7) === ym)
  const total = propias.reduce((sum, v) => sum + Number(v.importe ?? 0), 0)
  return { ventas: propias.length, importeVentas: Math.round(total * 100) / 100 }
}

/** Lee de la base el informe real de una caller para un mes. Lanza si faltan datos. */
export async function leerInformeCaller(
  sb: SupabaseClient,
  tenantId: string,
  callerId: string,
  ym: string
): Promise<InformeCaller> {
  const rango = rangoMesNegocio(ym)
  if (!rango) throw new Error('Mes no válido para el informe de facturación')

  let eventos: EventoInformeCaller[]
  try {
    const leido = await leerPaginado<EventoInformeCaller>(
      (desde, hasta) =>
        sb
          .from('cold_calling_events')
          .select('tipo, status, actor_id, caller_id, created_at')
          .eq('tenant_id', tenantId)
          .eq('caller_id', callerId)
          .gte('created_at', rango.desde)
          .lt('created_at', rango.hasta)
          .order('id', { ascending: true })
          .range(desde, hasta) as unknown as PromiseLike<{
          data: EventoInformeCaller[] | null
          error: { message: string } | null
        }>,
      { max: 20000 }
    )
    if (leido.truncado) {
      throw new Error('Hay demasiados eventos en el mes para calcular el informe completo')
    }
    eventos = leido.filas
  } catch (e) {
    throw new Error(
      `No se pudo leer la actividad de cold calling del periodo: ${e instanceof Error ? e.message : String(e)}`
    )
  }

  let ventas: VentaDeCaller[]
  try {
    const ajustes = await leerAjustes(sb, tenantId)
    ventas = await leerVentasColdCalling(sb, tenantId, ajustes.tramos)
  } catch (e) {
    throw new Error(`No se pudieron leer las ventas del periodo: ${e instanceof Error ? e.message : String(e)}`)
  }

  const actividad = contarActividadCaller(eventos, callerId, rango)
  const ventasPeriodo = contarVentasCaller(ventas, callerId, ym)
  return { periodo: ym, ...actividad, ...ventasPeriodo }
}
