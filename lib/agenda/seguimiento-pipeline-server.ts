import type { SupabaseClient } from '@supabase/supabase-js'
import { ACTIVE_SALE_STATUSES } from '@/lib/analytics'
import { derivarEtapaSeguimiento, type FollowupStage } from '@/lib/agenda/seguimiento-pipeline'

export type CitaParaEtapa = {
  id: string
  contact_id?: string | null
  status?: string | null
  result?: string | null
  needs_followup?: boolean | null
  fathom_meeting_id?: string | null
  recording_url?: string | null
  contacts?: { lead_status?: string | null } | Array<{ lead_status?: string | null }> | null
}

/** Lee las señales completas (contacto + venta activa + Fathom) y deriva la etapa del pipeline. */
export async function derivarEtapaDeCita(
  sb: SupabaseClient,
  tenantId: string,
  cita: CitaParaEtapa
): Promise<FollowupStage | null> {
  const contacto = Array.isArray(cita.contacts) ? cita.contacts[0] : cita.contacts

  const filtros: string[] = []
  if (cita.id) filtros.push(`appointment_id.eq.${cita.id}`)
  if (cita.contact_id) filtros.push(`contact_id.eq.${cita.contact_id}`)

  let hasSale = false
  if (filtros.length > 0) {
    const { data, error } = await sb
      .from('sales')
      .select('id')
      .eq('tenant_id', tenantId)
      .in('status', ACTIVE_SALE_STATUSES)
      .or(filtros.join(','))
      .limit(1)
    if (error) throw new Error(`No se pudo comprobar si hay una venta activa: ${error.message}`)
    hasSale = (data ?? []).length > 0
  }

  return derivarEtapaSeguimiento({
    status: cita.status,
    result: cita.result,
    needs_followup: cita.needs_followup,
    hasSale,
    contactLeadStatus: contacto?.lead_status ?? null,
    hasFathomEvidence: Boolean(cita.fathom_meeting_id || cita.recording_url),
  })
}
