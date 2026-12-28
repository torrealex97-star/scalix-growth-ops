import type { SupabaseClient } from '@supabase/supabase-js'
import { leerTodas } from '@/lib/supabase/paginate'

// QUIÉN HA DEJADO SUS DATOS, venga del formulario que venga: Typeform, los formularios de la app, Calendly (la reserva
// también pregunta) y cualquier otra herramienta por el webhook de formularios. Todas dejan sus respuestas en
// `contacts.qualification.respuestas`; aquí solo se lee quién, cuándo y con qué formulario.

export type OrigenLead = 'typeform' | 'formulario' | 'calendly' | 'externo'
export type Lead = {
  contactId: string
  en: Date
  origen: OrigenLead
  /** Identifica el formulario entre herramientas: `<origen>:<id>`. */
  form: string
  formNombre: string
  canonicalEventId: string | null
}

export const EVENTO_FORMULARIO_EXTERNO = 'formulario.externo.enviado'
const ORIGEN_EVENTO: Record<string, OrigenLead> = {
  'typeform.formulario.enviado': 'typeform',
  [EVENTO_FORMULARIO_EXTERNO]: 'externo',
}

/** De antiguo a reciente. Con error se devuelve lo que se haya podido leer y el motivo. */
export async function leerLeads(
  sb: SupabaseClient,
  tenantId: string,
  desde: Date
): Promise<{ leads: Lead[]; error: string | null }> {
  const iso = desde.toISOString()
  const [eventos, propios, reservas] = await Promise.all([
    leerTodas(() =>
      sb
        .from('canonical_events')
        .select('id, contact_id, occurred_at, event_name, properties')
        .eq('tenant_id', tenantId)
        .in('event_name', Object.keys(ORIGEN_EVENTO))
        .not('contact_id', 'is', null)
        .gte('occurred_at', iso)
        .order('id')
    ),
    leerTodas(() =>
      sb
        .from('form_responses')
        .select('id, contact_id, completed_at, form_id, forms!inner(name, audience)')
        .eq('tenant_id', tenantId)
        .eq('status', 'completed')
        .in('forms.audience', ['captacion', 'cualificacion'])
        .not('contact_id', 'is', null)
        .gte('completed_at', iso)
        .order('id')
    ),
    leerTodas(() =>
      sb
        .from('appointments')
        .select('id, contact_id, created_at, calendar_name')
        .eq('tenant_id', tenantId)
        .eq('source', 'calendly')
        .not('contact_id', 'is', null)
        .gte('created_at', iso)
        .order('id')
    ),
  ])
  const leads: Lead[] = []
  for (const e of eventos.data ?? []) {
    const p = (e.properties ?? {}) as Record<string, unknown>
    // Una encuesta a clientas no es un lead.
    if (p.proposito === 'feedback') continue
    const origen = ORIGEN_EVENTO[String(e.event_name)]
    const id = String(p.form_id ?? 'sin-id')
    leads.push({
      contactId: String(e.contact_id),
      en: new Date(String(e.occurred_at)),
      origen,
      form: `${origen}:${id}`,
      formNombre: String(p.form_titulo ?? '').trim() || id,
      canonicalEventId: String(e.id),
    })
  }
  for (const r of propios.data ?? []) {
    const f = r.forms as { name?: string } | { name?: string }[] | null
    leads.push({
      contactId: String(r.contact_id),
      en: new Date(String(r.completed_at)),
      origen: 'formulario',
      form: `formulario:${r.form_id}`,
      formNombre: (Array.isArray(f) ? f[0]?.name : f?.name) || 'Formulario',
      canonicalEventId: null,
    })
  }
  for (const c of reservas.data ?? []) {
    const nombre = String(c.calendar_name ?? '').trim() || 'Calendly'
    leads.push({
      contactId: String(c.contact_id),
      en: new Date(String(c.created_at)),
      origen: 'calendly',
      form: `calendly:${nombre}`,
      formNombre: nombre,
      canonicalEventId: null,
    })
  }
  leads.sort((a, b) => a.en.getTime() - b.en.getTime())
  return { leads, error: (eventos.error ?? propios.error ?? reservas.error)?.message ?? null }
}
