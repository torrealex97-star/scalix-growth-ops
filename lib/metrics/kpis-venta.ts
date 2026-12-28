// KPIs DE VENTA DEL SOP Y DE LA SKILL DE SALES ENGINEERING, en un solo sitio.
//
// Cada cálculo devuelve una Medicion canónica: `null` con motivo cuando no hay dato bastante,
// nunca un 0 disfrazado. Las pantallas de venta comparten estas fórmulas.

import { cuentaComoVenta } from '@/lib/analytics'
import { isAttended } from '@/lib/appointments/status'
import { CONTACTED_LEAD_STATUSES, type LeadStatus } from '@/lib/lead-status'
import { pagosDePlan } from './tasas-ventas'
import type { Medicion } from './agregados'

export type VentaKpi = {
  id?: string
  status: string
  gross_amount: number | string | null
  sale_date?: string | null
  closer_id?: string | null
  setter_id?: string | null
  reservation_completed_at?: string | null
  payment_plan_method?: string | null
  payment_plan_payments?: number | null
  payment_plans?: unknown
}

export type CitaKpi = {
  id?: string
  status?: string | null
  offered?: boolean | null
}

export type CobroKpi = {
  status?: string | null
  is_confirmed?: boolean | null
  gross_amount: number | string | null
}

export type ContactoKpi = {
  id?: string
  created_at?: string | null
  first_seen_at?: string | null
  first_contact_at?: string | null
  lead_status?: string | null
}

export type KpisVenta = {
  /** Offers Made %: ofertas presentadas / llamadas asistidas con oferta marcada × 100. */
  offers_made_pct: Medicion
  /** PIF: ventas con plan de un solo pago / ventas con plan conocido × 100. */
  pif_rate: Medicion
  /** Cash Collected Ratio: cobrado del periodo / facturación contratada del periodo × 100. */
  cash_collection_ratio: Medicion
  /** Ticket medio: facturación contratada / ventas activas. */
  aov: Medicion
  /** Tasa de contacto: leads contactados / leads del periodo × 100. */
  contact_rate: Medicion
  /** Speed to Lead: mediana de minutos desde la llegada del lead hasta el primer contacto. */
  speed_to_lead: Medicion
  /** Tasa de agenda: agendas del periodo / leads del periodo × 100. */
  booking_rate: Medicion
}

// Objetivos declarados en la skill de sales engineering (`.agents/skills/sales-engineering/SKILL.md`).
// Solo se usan cuando la tabla `targets` no tiene un objetivo vigente para esa métrica. Las métricas
// sin objetivo declarado en la skill quedan sin objetivo salvo que se configuren en `targets`.
export const OBJETIVOS_SOP: Partial<Record<keyof KpisVenta, number>> = {
  offers_made_pct: 80,
  pif_rate: 60,
  cash_collection_ratio: 70,
  speed_to_lead: 5,
}

const num = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
const r2 = (n: number) => Math.round(n * 100) / 100

function pct(parte: number, total: number, muestra: number, motivoVacio: string, motivoExtra?: string): Medicion {
  if (!total) return { valor: null, muestra: null, motivo: motivoVacio }
  return { valor: r2((parte / total) * 100), muestra, motivo: motivoExtra }
}

function mediana(valores: number[]): number | null {
  if (valores.length === 0) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const centro = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 0 ? (ordenados[centro - 1] + ordenados[centro]) / 2 : ordenados[centro]
}

function fechaValida(v: string | null | undefined): number | null {
  if (!v) return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}

function esContactado(c: ContactoKpi): boolean {
  const estado = (c.lead_status ?? '') as LeadStatus
  if (CONTACTED_LEAD_STATUSES.includes(estado)) return true
  // Respaldo: si GHL dejó la hora de primer contacto pero el estado no se ha actualizado, la
  // persona ya fue contactada. Una fecha inválida no cuenta.
  return fechaValida(c.first_contact_at) !== null
}

export function medirKpisVenta(e: {
  ventas: readonly VentaKpi[]
  citas: readonly CitaKpi[]
  cobros: readonly CobroKpi[]
  contactos?: readonly ContactoKpi[]
}): KpisVenta {
  const ventas = e.ventas.filter((v) => cuentaComoVenta(v))
  const facturacion = ventas.reduce((a, v) => a + num(v.gross_amount), 0)
  const cobros = e.cobros.filter((c) => c.status === 'collected' && c.is_confirmed !== false)
  const cash = cobros.reduce((a, c) => a + num(c.gross_amount), 0)
  const contactos = e.contactos ?? []

  const cash_collection_ratio: Medicion = facturacion
    ? {
        valor: r2((cash / facturacion) * 100),
        muestra: cobros.length,
        motivo: 'Flujos del periodo; incluye cuotas de ventas anteriores y no mide la deuda de una cohorte.',
      }
    : {
        valor: null,
        muestra: null,
        motivo: 'No hay facturación en el periodo con la que comparar el cobro.',
      }

  const aov: Medicion = ventas.length
    ? { valor: r2(facturacion / ventas.length), muestra: ventas.length }
    : { valor: null, muestra: null, motivo: 'No hay ventas en el periodo: no hay ticket medio que calcular.' }

  const conPlan = ventas.filter((v) => pagosDePlan(v) !== null)
  const unPago = conPlan.filter((v) => pagosDePlan(v) === 1).length
  const pif_rate = conPlan.length
    ? pct(
        unPago,
        conPlan.length,
        conPlan.length,
        '',
        conPlan.length < ventas.length
          ? `Se mide sobre ${conPlan.length} de ${ventas.length} ventas con plan de pago conocido.`
          : undefined
      )
    : {
        valor: null,
        muestra: null,
        motivo: ventas.length
          ? 'Las ventas del periodo no traen el número de pagos del plan: no se puede medir PIF.'
          : 'No hay ventas en el periodo: no hay PIF que calcular.',
      }

  const asistidas = e.citas.filter((c) => !!c.status && isAttended(c.status))
  const marcadas = asistidas.filter((c) => c.offered !== null && c.offered !== undefined)
  const ofertas = marcadas.filter((c) => c.offered === true).length
  const offers_made_pct = marcadas.length
    ? pct(
        ofertas,
        marcadas.length,
        marcadas.length,
        '',
        marcadas.length < asistidas.length
          ? `Oferta marcada en ${marcadas.length} de ${asistidas.length} llamadas asistidas.`
          : undefined
      )
    : {
        valor: null,
        muestra: null,
        motivo: asistidas.length
          ? 'Nadie ha marcado todavía si hubo oferta en las llamadas del periodo.'
          : 'No hay llamadas asistidas en el periodo: no hay ofertas que medir.',
      }

  const contactados = contactos.filter(esContactado).length
  const contact_rate = contactos.length
    ? {
        valor: r2((contactados / contactos.length) * 100),
        muestra: contactos.length,
      }
    : {
        valor: null,
        muestra: null,
        motivo: 'No hay leads (contactos) en el periodo: no hay tasa de contacto que calcular.',
      }

  const diffs: number[] = []
  for (const c of contactos) {
    const contacto = fechaValida(c.first_contact_at)
    if (contacto === null) continue
    // Misma base que el Speed to Lead del motor: la llegada real del lead es first_seen_at; si no
    // existe, created_at. Un primer contacto anterior a la llegada es dato corrupto y se descarta.
    const llegada = fechaValida(c.first_seen_at || c.created_at)
    if (llegada === null) continue
    const minutos = (contacto - llegada) / 60_000
    if (Number.isFinite(minutos) && minutos >= 0) diffs.push(minutos)
  }
  const medianaMin = mediana(diffs)
  const speed_to_lead: Medicion =
    medianaMin === null
      ? {
          valor: null,
          muestra: null,
          motivo: contactos.length
            ? `Hay ${contactos.length} leads en el periodo, pero ninguno tiene una hora de primer contacto válida.`
            : 'No hay leads en el periodo: no se puede medir el tiempo hasta el primer contacto.',
        }
      : {
          valor: r2(medianaMin),
          muestra: diffs.length,
          motivo:
            diffs.length < contactos.length
              ? `Se calcula sobre ${diffs.length} de ${contactos.length} leads con ambas horas válidas.`
              : undefined,
        }

  const agendas = new Set(e.citas.map((c, i) => c.id ?? `sin-id-${i}`)).size
  const booking_rate = contactos.length
    ? {
        valor: r2((agendas / contactos.length) * 100),
        muestra: contactos.length,
      }
    : {
        valor: null,
        muestra: null,
        motivo: 'No hay leads (contactos) en el periodo: no hay tasa de agenda que calcular.',
      }

  return {
    offers_made_pct,
    pif_rate,
    cash_collection_ratio,
    aov,
    contact_rate,
    speed_to_lead,
    booking_rate,
  }
}

export function variacionPorcentual(actual: number | null, previo: number | null): number | null {
  if (actual === null || previo === null || !Number.isFinite(actual) || !Number.isFinite(previo)) return null
  if (previo === 0) return null
  return Math.round(((actual - previo) / Math.abs(previo)) * 1000) / 10
}
