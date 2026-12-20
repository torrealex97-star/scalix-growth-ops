// RESOLUCIÓN DEL CONTACTO DE GHL para conversaciones (webhook e importación).
//
// El contacto es la única fuente del nombre visible en la bandeja. Se resuelve o crea con la RPC atómica
// `contacts_get_or_create`; si GHL no trae nombre, solo se enlaza un contacto que ya exista (no se inventa un
// contacto «Sin nombre» que tape el nombre que llegue después).

import type { SupabaseClient } from '@supabase/supabase-js'
import { getOrCreateContact, mejorNombre } from '@/lib/contacts/resolve'
import { ghlHeaders, type GhConversacionesCfg } from '@/lib/ghl/conversaciones'

const GHL_BASE = 'https://services.leadconnectorhq.com'

export type ContactoGhl = {
  ghlContactId: string | null
  nombre: string | null
  email?: string | null
  phone?: string | null
}

const textoContacto = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null

/** PURO: el nombre visible de un contacto de GHL, con la misma precedencia que el listado de conversaciones. */
export function nombreDeContactoGhl(contacto: Record<string, unknown>): string | null {
  const nombre = [textoContacto(contacto.firstName), textoContacto(contacto.lastName)].filter(Boolean).join(' ')
  return (
    textoContacto(contacto.name) ||
    textoContacto(contacto.fullName) ||
    textoContacto(contacto.contactName) ||
    nombre ||
    textoContacto(contacto.email) ||
    textoContacto(contacto.phone)
  )
}

/** Lee la ficha del contacto en GHL. Un fallo o falta de permiso devuelve null: nunca bloquea el mensaje. */
export async function leerContactoGhl(
  cfg: GhConversacionesCfg,
  contactId: string,
  doFetch: typeof fetch = fetch,
  deadline: number = Date.now() + 8_000
): Promise<ContactoGhl | null> {
  if (Date.now() >= deadline - 1_000) return null
  try {
    const res = await doFetch(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}`, {
      headers: ghlHeaders(cfg.token),
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(8_000, deadline - Date.now()))),
    })
    if (!res.ok) return null
    const body = (await res.json().catch(() => ({}))) as { contact?: Record<string, unknown> }
    const contacto = body.contact
    if (!contacto) return null
    return {
      ghlContactId: contactId,
      nombre: nombreDeContactoGhl(contacto),
      email: textoContacto(contacto.email),
      phone: textoContacto(contacto.phone),
    }
  } catch {
    return null
  }
}

/** Resuelve o crea el contacto con los datos disponibles y completa un nombre hueco. */
export async function resolverContactoGhl(
  sb: SupabaseClient,
  tenantId: string,
  contacto: ContactoGhl | null | undefined,
  contactoExternoId: string | null,
  seenAt: string
): Promise<string | null> {
  const ghlContactId = contacto?.ghlContactId?.trim() || contactoExternoId?.trim() || null
  const fullName = contacto?.nombre?.trim() || null
  const email = contacto?.email?.trim() || null
  const phone = contacto?.phone?.trim() || null
  if (!ghlContactId && !email && !phone) return null
  if (!fullName) {
    if (!ghlContactId) return null
    const c = await sb
      .from('contacts')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('ghl_contact_id', ghlContactId)
      .is('merged_into', null)
      .limit(1)
      .maybeSingle()
    if (c.error) throw new Error(`contacto: ${c.error.message}`)
    return (c.data as { id: string } | null)?.id ?? null
  }
  const r = await getOrCreateContact(sb, tenantId, {
    ghlContactId,
    fullName,
    email,
    phone,
    seenAt,
  })
  if (!r.ok) throw new Error(`contacto: ${r.error}`)
  const mejor = mejorNombre(r.contact.full_name, fullName)
  const actual = r.contact.full_name?.trim() || null
  if (mejor && mejor !== actual) {
    const up = await sb.from('contacts').update({ full_name: mejor }).eq('id', r.contact.id).eq('tenant_id', tenantId)
    if (up.error) throw new Error(`contacto: ${up.error.message}`)
  }
  return r.contact.id
}
