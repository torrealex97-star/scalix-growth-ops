import type { SupabaseClient } from '@supabase/supabase-js'
import { fbcDesdeFbclid } from '@/lib/meta/capi'
import { sanitizarFbp } from '@/lib/tracking/meta-click'
import type { ClicsPublicidad, DatosContacto } from './tipos'

// IDENTIDAD DE UN CONTACTO PARA LAS CONVERSIONES (servidor): sus datos de contacto y los identificadores de clic de
// su visita más reciente. Los eventos de servidor (Typeform, Calendly, cobros) llegan con el CONTACTO pero sin
// sesión; para poder emparejar con el anuncio hay que encontrar el clic por la visita (visitor_id) de ese contacto.
//
// Los datos de contacto son obligatorios (si no se leen, no se envía); los clics son un extra: si fallan, se envía
// sin ellos y se avisa (menos emparejamiento, nunca un dato inventado).

const MAX_VISITANTES = 5
const MAX_SESIONES = 20

export type IdentidadContacto =
  { ok: true; contacto: DatosContacto; clics: ClicsPublicidad; avisos: string[] } | { ok: false; error: string }

const dato = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

export async function resolverIdentidadContacto(
  sb: SupabaseClient,
  tenantId: string,
  contactId: string
): Promise<IdentidadContacto> {
  const { data: c, error } = await sb
    .from('contacts')
    .select('id, email, phone, first_name, last_name')
    .eq('tenant_id', tenantId)
    .eq('id', contactId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer el contacto: ${error.message}` }
  if (!c) return { ok: false, error: 'Contacto no encontrado' }

  const contacto: DatosContacto = {
    email: dato(c.email),
    phone: dato(c.phone),
    firstName: dato(c.first_name),
    lastName: dato(c.last_name),
    externalId: String(c.id),
  }
  const clics: ClicsPublicidad = {}
  const avisos: string[] = []

  const { data: eventos, error: errEv } = await sb
    .from('canonical_events')
    .select('visitor_id')
    .eq('tenant_id', tenantId)
    .eq('contact_id', contactId)
    .not('visitor_id', 'is', null)
    .order('occurred_at', { ascending: false })
    .limit(MAX_VISITANTES)
  if (errEv) {
    avisos.push(`Sin identificadores de clic (no se pudo leer la visita): ${errEv.message}`)
    return { ok: true, contacto, clics, avisos }
  }
  const visitantes = [...new Set((eventos ?? []).map((e) => e.visitor_id as string))]
  if (!visitantes.length) {
    avisos.push('El contacto no tiene visita enlazada: se envía sin identificadores de clic.')
    return { ok: true, contacto, clics, avisos }
  }

  const { data: sesiones, error: errSes } = await sb
    .from('analytics_sessions')
    .select('started_at, fbclid, ttclid, gclid, raw_parameters')
    .eq('tenant_id', tenantId)
    .in('visitor_id', visitantes)
    .order('started_at', { ascending: false })
    .limit(MAX_SESIONES)
  if (errSes) {
    avisos.push(`Sin identificadores de clic (no se pudieron leer las sesiones): ${errSes.message}`)
    return { ok: true, contacto, clics, avisos }
  }

  // La sesión más reciente que traiga cada identificador; el último clic es el que Meta, TikTok y Google esperan.
  for (const s of sesiones ?? []) {
    const raw = (s.raw_parameters ?? {}) as Record<string, unknown>
    const inicio = Date.parse(String(s.started_at))
    if (!clics.fbc && dato(s.fbclid) && Number.isFinite(inicio)) clics.fbc = fbcDesdeFbclid(dato(s.fbclid), inicio)
    if (!clics.fbp) clics.fbp = sanitizarFbp(raw.fbp)
    if (!clics.ttclid) clics.ttclid = dato(s.ttclid)
    if (!clics.ttp) clics.ttp = dato(raw.ttp)
    if (!clics.gclid) clics.gclid = dato(s.gclid)
    if (!clics.gbraid) clics.gbraid = dato(raw.gbraid)
    if (!clics.wbraid) clics.wbraid = dato(raw.wbraid)
  }
  return { ok: true, contacto, clics, avisos }
}
