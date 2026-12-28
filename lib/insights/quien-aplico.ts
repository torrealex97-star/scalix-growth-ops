import type { SupabaseClient } from '@supabase/supabase-js'
import type { Qualification } from '@/lib/launch/calidad'
import { leerHasta, leerTodas } from '@/lib/supabase/paginate'

// QUIÉN APLICÓ EN UN PERIODO. Manda la fecha en que envió el formulario (`canonical_events`). Quien contestó al reservar
// cuenta el día en que reservó, y solo si no hay ninguna de las dos se usa el alta de la ficha. Ni el alta ni
// `qualification_updated_at` sirven por sí solas: una actualización en bloque las mueve a todas al mismo día.

const FORMULARIO_ENVIADO = 'typeform.formulario.enviado'
const TROZO = 150

type Persona = { id: string; created_at: string; qualification: Qualification | null }

const conFormulario = (q: Qualification | null) => typeof q?.typeform_form_id === 'string'

export async function quienAplico(sb: SupabaseClient, tenantId: string, desde: string, hasta: string, max: number) {
  const errores: string[] = []
  const RESERVADA = 'raw_payload->invitee->>created_at'
  const [envios, reservas, altas] = await Promise.all([
    leerTodas(() =>
      sb
        .from('canonical_events')
        .select('contact_id, proposito:properties->>proposito, titulo:properties->>form_titulo')
        .eq('tenant_id', tenantId)
        .eq('event_name', FORMULARIO_ENVIADO)
        .gte('occurred_at', desde)
        .lte('occurred_at', hasta)
        .order('id')
    ),
    leerTodas(() =>
      sb
        .from('appointments')
        .select('contact_id')
        .eq('tenant_id', tenantId)
        .gte(RESERVADA, desde)
        .lte(RESERVADA, hasta)
        .order('id')
    ),
    leerHasta(
      () =>
        sb
          .from('contacts')
          .select('id, created_at, qualification')
          .eq('tenant_id', tenantId)
          .not('qualification', 'is', null)
          .gte('created_at', desde)
          .lte('created_at', hasta)
          .order('created_at', { ascending: false })
          .order('id'),
      max
    ),
  ])
  if (envios.error) errores.push('envíos del formulario')
  if (reservas.error) errores.push('reservas')
  if (altas.error) errores.push('formularios')
  if (altas.truncado) errores.push(`solo las ${max} fichas más recientes`)

  const formularios = new Set<string>()
  const enviaron = new Set<string>()
  for (const e of (envios.data ?? []) as unknown as {
    contact_id: string | null
    proposito: string | null
    titulo: string | null
  }[]) {
    if (!e.contact_id || e.proposito === 'feedback') continue
    enviaron.add(e.contact_id)
    if (e.titulo) formularios.add(e.titulo)
  }
  const reservaron = new Set(
    ((reservas.data ?? []) as { contact_id: string | null }[]).flatMap((r) => r.contact_id ?? [])
  )

  const fichas = new Map(((altas.data ?? []) as unknown as Persona[]).map((c) => [c.id, c]))
  const faltan = [...new Set([...enviaron, ...reservaron])].filter((id) => !fichas.has(id))
  // Alta dentro del periodo, sin envío ni reserva en él: solo entra si no consta que reservara en otra fecha.
  const dudosas = [...fichas.values()].filter(
    (c) => !enviaron.has(c.id) && !reservaron.has(c.id) && !conFormulario(c.qualification)
  )
  const reservaronFuera = new Set<string>()
  for (let i = 0; i < faltan.length; i += TROZO) {
    const { data, error } = await sb
      .from('contacts')
      .select('id, created_at, qualification')
      .eq('tenant_id', tenantId)
      .not('qualification', 'is', null)
      .in('id', faltan.slice(i, i + TROZO))
    if (error) errores.push('formularios')
    for (const c of (data ?? []) as unknown as Persona[]) fichas.set(c.id, c)
  }
  for (let i = 0; i < dudosas.length; i += TROZO) {
    const ids = dudosas.slice(i, i + TROZO).map((c) => c.id)
    const { data, error } = await sb
      .from('appointments')
      .select(`contact_id, reservada:${RESERVADA}`)
      .eq('tenant_id', tenantId)
      .in('contact_id', ids)
      .not(RESERVADA, 'is', null)
    if (error) errores.push('reservas')
    for (const r of (data ?? []) as unknown as { contact_id: string; reservada: string | null }[])
      if (r.reservada) reservaronFuera.add(r.contact_id)
  }

  const personas = [...fichas.values()].filter((c) => {
    if (enviaron.has(c.id)) return true
    // Envió el formulario en otra fecha: aplicó entonces, aunque reservara ahora.
    if (conFormulario(c.qualification)) return false
    return reservaron.has(c.id) || !reservaronFuera.has(c.id)
  })
  const porFormulario = personas.filter((c) => enviaron.has(c.id)).length
  return { personas, porFormulario, formularios: [...formularios], errores: [...new Set(errores)] }
}
