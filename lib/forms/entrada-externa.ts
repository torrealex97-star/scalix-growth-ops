import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfigWithFallback } from '@/lib/config'
import { guardarCualificacion, registrarOrigen } from '@/lib/contacts/origen-y-cualificacion'
import { getOrCreateContact } from '@/lib/contacts/resolve'
import { EVENTO_FORMULARIO_EXTERNO } from '@/lib/conversiones/leads'
import { hechoDesdeSobre } from '@/lib/eventos/canonico'
import { mapKey, slugify } from '@/lib/qualification'
import { enlazarFormularioWeb } from '@/lib/tracking/formulario-web'
import { clienteServicio } from '@/lib/supabase/servicio'
import { isValidWebhookSecret } from '@/lib/webhooks/verifySecret'

// FORMULARIOS DE CUALQUIER HERRAMIENTA (GoHighLevel, una web, n8n, Make…): la misma vida que una respuesta de Typeform.
// Sobre en raw_events antes de procesar, contacto, origen, respuestas y hecho canónico. Idempotente por el id del
// envío o, si no lo trae, por los bytes del cuerpo.

const CLAVE_SECRETO = 'FORMULARIOS_WEBHOOK_SECRET'
const SOURCE = 'formulario-externo'
const MAX_BYTES = 200_000

type Json = Record<string, unknown>
const esObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
function texto(v: unknown): string {
  if (Array.isArray(v)) return v.map(texto).filter(Boolean).join(', ')
  if (typeof v === 'boolean') return v ? 'Sí' : 'No'
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
}

export type EnvioExterno = {
  id: string | null
  formulario: string
  email: string | null
  telefono: string | null
  nombre: string | null
  respuestas: { q: string; a: string }[]
  /** utm_*, clics, `gop_id` y código de colaboradora. */
  ocultos: Record<string, string>
}

const OCULTO =
  /^(utm_[a-z_]+|gop_[a-z]+|fbclid|gclid|gbraid|wbraid|ttclid|msclkid|campaign_id|adset_id|ad_id|ref|referral|colaborador)$/
const IDENTIDAD = {
  email: ['email', 'correo', 'correo_electronico', 'mail'],
  telefono: ['phone', 'telefono', 'phone_number', 'movil', 'whatsapp'],
  nombre: ['full_name', 'nombre_completo', 'contact_name', 'name', 'nombre'],
  id: ['submission_id', 'id_envio', 'response_id'],
  formulario: ['formulario', 'form_name', 'form'],
}
const RESERVADAS = new Set([...Object.values(IDENTIDAD).flat(), 'first_name', 'last_name', 'apellidos'])

/** GoHighLevel guarda aparte de qué anuncio vino: `utmSource`, `fbclid` y la dirección de entrada con los demás. */
function origenDeGhl(p: Json): Json {
  const c = esObjeto(p.contact) ? p.contact : {}
  const o = [c.lastAttributionSource, p.lastAttributionSource, c.attributionSource, p.attributionSource].find(esObjeto)
  if (!o) return {}
  const salida: Json = {}
  for (const [k, v] of Object.entries(o)) salida[k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)] = v
  try {
    const url = new URL(texto(o.url))
    for (const [k, v] of url.searchParams) salida[k] ??= v
  } catch {
    // Sin dirección de entrada: quedan los campos sueltos.
  }
  return salida
}

/** Entiende el cuerpo sin exigir una forma: raíz, `contact`, `customData` y una lista o un objeto de respuestas. */
export function normalizarEnvio(p: Json, formularioUrl?: string | null): EnvioExterno {
  const extra = [p.customData, p.custom_data].find(esObjeto) ?? {}
  const plano = new Map<string, string>()
  for (const fuente of [p, extra, esObjeto(p.contact) ? p.contact : {}, origenDeGhl(p)])
    for (const [k, v] of Object.entries(fuente)) {
      const t = texto(v)
      if (t && !plano.has(slugify(k))) plano.set(slugify(k), t)
    }
  const dato = (claves: string[]) => claves.map((k) => plano.get(k)).find(Boolean) ?? null

  const respuestas = new Map<string, string>()
  const anotar = (q: string, v: unknown) => {
    const a = texto(v)
    if (q.trim() && a && !respuestas.has(q.trim())) respuestas.set(q.trim(), a.slice(0, 1000))
  }
  for (const lista of [p.respuestas, p.answers, p.customData, p.custom_data]) {
    if (Array.isArray(lista))
      for (const r of lista.filter(esObjeto))
        anotar(texto(r.q ?? r.question ?? r.pregunta ?? r.label), r.a ?? r.answer ?? r.respuesta ?? r.value)
  }
  for (const [k, v] of [p.respuestas, p.answers, extra].filter(esObjeto).flatMap((o) => Object.entries(o)))
    if (!OCULTO.test(slugify(k)) && !RESERVADAS.has(slugify(k))) anotar(k, v)
  // GoHighLevel manda los campos personalizados en la raíz, con la pregunta como nombre.
  for (const [k, v] of Object.entries(p)) if (/[¿?]/.test(k)) anotar(k, v)

  const partes = [plano.get('first_name'), plano.get('last_name') ?? plano.get('apellidos')].filter(Boolean).join(' ')
  return {
    id: dato(IDENTIDAD.id),
    formulario: (formularioUrl?.trim() || dato(IDENTIDAD.formulario) || 'Formulario').slice(0, 120),
    email: dato(IDENTIDAD.email)?.toLowerCase() ?? null,
    telefono: dato(IDENTIDAD.telefono)?.replace(/[^\d+]/g, '') || null,
    nombre: partes || dato(IDENTIDAD.nombre),
    respuestas: [...respuestas].slice(0, 60).map(([q, a]) => ({ q, a })),
    ocultos: Object.fromEntries([...plano].filter(([k]) => OCULTO.test(k)).map(([k, v]) => [k, v.slice(0, 500)])),
  }
}

export async function procesarFormularioExterno(o: {
  req: Request
  params: Promise<{ tenant: string }>
  /** Solo para pruebas: cliente y configuración inyectados en vez de los reales. */
  pruebas?: { cliente: SupabaseClient; config: Record<string, string> }
}): Promise<Response> {
  const crudo = await o.req.text()
  const { tenant } = await o.params
  const sb = o.pruebas?.cliente ?? clienteServicio()
  const { data: fila, error: errorTenant } = await sb
    .from('tenants')
    .select('id')
    .eq('slug', tenant)
    .eq('status', 'active')
    .maybeSingle()
  // Un fallo de lectura no es «no existe»: con 500 el remitente reintenta y la respuesta no se pierde.
  if (errorTenant) return Response.json({ error: 'No se pudo comprobar la subcuenta' }, { status: 500 })
  // Subcuenta inexistente y secreto incorrecto responden igual: no se puede averiguar qué subcuentas hay.
  if (!fila) return Response.json({ error: 'Secreto incorrecto' }, { status: 401 })
  const tenantId = String(fila.id)
  const cfg = o.pruebas?.config ?? (await getTenantConfigWithFallback(tenantId, true))
  const sobreBase = { tenant_id: tenantId, source: SOURCE, payload_bytes: crudo.length }
  if (!isValidWebhookSecret(o.req.headers.get('x-form-secret'), cfg[CLAVE_SECRETO])) {
    const { error } = await sb.from('raw_events').insert({
      ...sobreBase,
      payload: { _firma_rechazada: true },
      processing_status: 'rejected',
      rejection_reason: 'Secreto de webhook rechazado',
    })
    if (error) console.warn('[formularios] no se pudo registrar el rechazo:', error.message)
    return Response.json({ error: 'Secreto incorrecto' }, { status: 401 })
  }
  if (crudo.length > MAX_BYTES) return Response.json({ error: 'El envío es demasiado grande' }, { status: 413 })

  let cuerpo: unknown
  try {
    cuerpo = /urlencoded/i.test(o.req.headers.get('content-type') ?? '')
      ? Object.fromEntries(new URLSearchParams(crudo))
      : JSON.parse(crudo)
  } catch {
    cuerpo = null
  }
  if (!esObjeto(cuerpo)) return Response.json({ error: 'El cuerpo debe ser un JSON con los datos' }, { status: 400 })

  const envio = normalizarEnvio(cuerpo, new URL(o.req.url).searchParams.get('formulario'))
  const token = envio.id ?? createHash('sha256').update(crudo).digest('hex')
  const ahora = new Date().toISOString()
  const { data: sobre, error: errorSobre } = await sb
    .from('raw_events')
    .upsert(
      { ...sobreBase, source_event_id: token, payload: cuerpo, processing_status: 'received' },
      { onConflict: 'tenant_id,source,source_event_id' }
    )
    .select('id')
    .single()
  if (errorSobre || !sobre) {
    console.error('[formularios] no se pudo guardar el sobre:', errorSobre?.message)
    return Response.json({ error: 'No se pudo registrar el envío' }, { status: 500 })
  }
  const responder = async (json: Json, status = 200) => {
    const { error } = await sb
      .from('raw_events')
      .update({
        processing_status: status >= 400 ? 'rejected' : 'normalized',
        processed_at: new Date().toISOString(),
        rejection_reason: status >= 400 ? String(json.error) : null,
      })
      .eq('id', sobre.id)
    if (error) console.warn('[formularios] no se pudo cerrar el sobre:', error.message)
    return Response.json(json, { status })
  }

  if (!envio.email && !envio.telefono)
    return responder({ recibido: true, contacto: false, motivo: 'Sin correo ni teléfono no se sabe de quién es' })
  try {
    const r = await getOrCreateContact(sb, tenantId, {
      email: envio.email,
      phone: envio.telefono,
      fullName: envio.nombre,
      leadChannel: `formulario - ${envio.formulario}`.slice(0, 120),
      seenAt: ahora,
    })
    if (!r.ok) return responder({ error: 'Error resolviendo el contacto' }, 500)
    const contactId = r.contact.id
    await registrarOrigen(sb, tenantId, contactId, envio.ocultos, { source: SOURCE, enEl: ahora })
    if (envio.respuestas.length) {
      const claves = Object.fromEntries(envio.respuestas.map((x) => [mapKey(x.q) || slugify(x.q), x.a]))
      const cualificacion = { ...claves, respuestas: envio.respuestas, origen: SOURCE }
      await guardarCualificacion(sb, tenantId, contactId, cualificacion, ahora)
    }
    await enlazarFormularioWeb(
      sb,
      tenantId,
      envio.ocultos,
      { token, email: envio.email, telefono: envio.telefono, contactId, ocurridoEn: ahora },
      SOURCE
    )
    const { error } = await sb.from('canonical_events').upsert(
      hechoDesdeSobre({
        tenantId,
        source: SOURCE,
        sourceEventId: token,
        rawEventId: String(sobre.id),
        tipo: EVENTO_FORMULARIO_EXTERNO,
        payload: {},
        recibidoEn: ahora,
        // Sin datos personales: qué formulario y cuántas respuestas.
        propiedades: {
          form_id: slugify(envio.formulario),
          form_titulo: envio.formulario,
          respuestas: envio.respuestas.length,
        },
        ocurridoEn: ahora,
        contactId,
      }),
      { onConflict: 'tenant_id,source,source_event_id', ignoreDuplicates: true }
    )
    if (error) return responder({ error: 'No se pudo registrar el hecho' }, 500)
    return responder({ recibido: true, contacto: true, contactId, respuestas: envio.respuestas.length })
  } catch (e) {
    console.error('[formularios] error procesando:', e instanceof Error ? e.message : e)
    return responder({ error: 'Error procesando el envío' }, 500)
  }
}
