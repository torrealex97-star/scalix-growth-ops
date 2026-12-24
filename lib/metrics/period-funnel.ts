import { cuentaComoVenta, leadDate } from '@/lib/analytics'
import { isAttended } from '@/lib/appointments/status'
import { canonicalizeLeads } from '@/lib/canonical/dedup'
import { inPeriod, type PeriodRange } from '@/lib/filters/period'
import { agendasUnicas, medirResultado } from '@/lib/metrics/resultado-agendas'
import { medirAsistencia, medirCierre } from '@/lib/metrics/tasas-ventas'
import { resolverOferta } from '@/lib/metrics/oferta'
import type { ContactRow, SaleRow } from '@/lib/unit-economics'

type Appointment = {
  id: string
  contact_id: string | null
  status: string
  appointment_datetime: string | null
  offered?: boolean | null
  result?: string | null
}

// Deduplicar antes de filtrar evita contar como nuevo un duplicado importado este mes.
// Son hechos del periodo, NO una cohorte enlazada: no permiten inferir conversiones.
export function buildPeriodFunnel(
  contacts: ContactRow[],
  appointments: Appointment[],
  sales: SaleRow[],
  hasPeriod: boolean,
  range: PeriodRange,
  now = new Date()
) {
  const visible = (date: string | null | undefined) => !hasPeriod || inPeriod(date, range)
  const { leads } = canonicalizeLeads(
    contacts.map((c) => ({
      ...c,
      email: c.email ?? null,
      phone: c.phone ?? null,
      created_at: leadDate(c) || null,
    }))
  )
  const booked = agendasUnicas(appointments).filter((a) => visible(a.appointment_datetime))
  const attended = booked.filter(
    (a) => isAttended(a.status) && (!a.appointment_datetime || Date.parse(a.appointment_datetime) <= now.getTime())
  )
  const resultado = medirResultado(booked, now)
  const offers = attended.map((a) => resolverOferta(a))
  const active = sales.filter((s) => cuentaComoVenta(s) && visible(s.sale_date))
  const attributed = new Set(contacts.filter((c) => c.campaign_id).map((c) => c.id))
  const attributedSales = active.filter((s) => s.contact_id && attributed.has(s.contact_id))
  return {
    leads: leads.filter((l) => visible(l.createdAt)).length,
    agendas: resultado.agendas,
    estados: booked.reduce<Record<string, number>>((acc, a) => {
      acc[a.status] = (acc[a.status] ?? 0) + 1
      return acc
    }, {}),
    asistencias: attended.length,
    /** Tasas de la regla única: ninguna pantalla las recalcula con los conteos de arriba. */
    asistencia: medirAsistencia(booked, now),
    resultado,
    cierre: medirCierre(booked, active, now),
    cierres: active.length,
    facturacion: active.reduce((sum, s) => sum + Number(s.gross_amount ?? 0), 0),
    offers: offers.filter((o) => o.valor === true).length,
    offersDeclaradas: offers.filter((o) => o.valor === true && o.origen === 'declarado').length,
    atribuidos: {
      agendas: booked.filter((a) => a.contact_id && attributed.has(a.contact_id)).length,
      cierres: attributedSales.length,
      facturacion: attributedSales.reduce((sum, s) => sum + Number(s.gross_amount ?? 0), 0),
    },
  }
}
