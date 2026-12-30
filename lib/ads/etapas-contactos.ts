// QUIÉNES COMPONEN CADA ETAPA DEL EMBUDO DE ADS. Puro: no hace I/O.
//
// Usa el MISMO cruce que la sincronización de Meta (lib/meta/sync.ts) para que al abrir una
// etapa se vean exactamente las personas que suman la tarjeta: contactos del CRM atribuidos a
// la campaña por UTM (o por el id de Meta en utm_source), y de esos, sus citas y ventas.
import { isActiveSale } from '@/lib/analytics'
import { formatCurrency } from '@/lib/utils'
import { SHOW_STATUSES } from '@/lib/meta/sync'
import { atribucionCoincideCampana, type AtribucionMeta, type CampanaMeta } from './leads-crm'

export type EtapaContactos = 'agendas' | 'asistencias' | 'cierres'

export type FilaEtapaContacto = {
  contact_id: string
  /** Fecha de la cita o de la venta (ISO tal cual viene de la base). */
  fecha: string | null
  /** Qué es y en qué estado está («Agenda · show», «Venta · 1.200 €»). */
  detalle: string
}

export type CitaEtapa = {
  contact_id: string | null
  status: string | null
  appointment_datetime: string | null
}
export type VentaEtapa = {
  contact_id: string | null
  status: string
  sale_date: string | null
  gross_amount: number | null
}

const eur = (n: number | null) => (n == null ? '—' : formatCurrency(n))

export function contactosDeEtapa(e: {
  campanas: CampanaMeta[]
  attributions: AtribucionMeta[]
  citas: CitaEtapa[]
  ventas: VentaEtapa[]
  etapa: EtapaContactos
}): FilaEtapaContacto[] {
  const atribuidos = new Set<string>()
  for (const a of e.attributions) {
    const id = String(a.contact_id ?? '')
    if (!id) continue
    if (e.campanas.some((c) => atribucionCoincideCampana(a, c))) atribuidos.add(id)
  }
  if (atribuidos.size === 0) return []

  const filas: FilaEtapaContacto[] = []
  if (e.etapa === 'agendas' || e.etapa === 'asistencias') {
    for (const c of e.citas) {
      const id = c.contact_id ? String(c.contact_id) : ''
      if (!id || !atribuidos.has(id)) continue
      const estado = String(c.status ?? '')
      if (e.etapa === 'asistencias' && !SHOW_STATUSES.has(estado)) continue
      filas.push({ contact_id: id, fecha: c.appointment_datetime, detalle: `Agenda · ${estado || 'sin estado'}` })
    }
  } else {
    for (const v of e.ventas) {
      const id = v.contact_id ? String(v.contact_id) : ''
      if (!id || !atribuidos.has(id)) continue
      if (!isActiveSale(v)) continue
      filas.push({ contact_id: id, fecha: v.sale_date, detalle: `Venta · ${eur(v.gross_amount)}` })
    }
  }
  return filas.sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')))
}
