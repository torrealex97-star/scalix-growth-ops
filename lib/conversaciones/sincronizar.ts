// IMPORTACIÓN DE DM DESDE GHL (histórico + lo nuevo) para el embudo de setting y la bandeja.
//
// El webhook solo ve lo que pasa desde que se configura; aquí se lee la API de GHL y se rellena lo anterior (y lo que
// el webhook pudo perder). Solo entran mensajes de redes (Instagram y TikTok): correo, SMS y llamadas no son el
// embudo de DM. Idempotente: el mismo `messageId` por webhook o por aquí es UNA fila.
//
// Un BARRIDO recorre las conversaciones de la más reciente a la más antigua hasta llegar a lo ya importado, y se
// reparte en tantas ejecuciones como haga falta: el estado guarda por dónde va (`cursor`), hasta dónde tiene que
// bajar (`suelo`) y desde dónde empezó (`tope`, que será el suelo del siguiente).

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  descargarPaginaConversacionesGhl,
  descargarUsuariosGhl,
  ghlHeaders,
  type GhConversacionesCfg,
  type UsuarioGhl,
} from '@/lib/ghl/conversaciones'
import { getOrCreateContact, mejorNombre } from '@/lib/contacts/resolve'
import { normalizarMensajeGhl, type MensajeNormalizado } from './ingesta'

const GHL_BASE = 'https://services.leadconnectorhq.com'
export const CLAVE_ESTADO_DM = 'ghl_dm_sync'
export const CANALES_DM: ReadonlySet<string> = new Set(['instagram', 'tiktok'])
export const ETIQUETA_CUALIFICADA = 'cualificada'
/** Lo más reciente se deja al webhook: si la importación se adelantara, el agente no vería el mensaje como nuevo. */
export const GRACIA_MS = 10 * 60_000
/** Una conversación importada cuya última actividad es anterior nace resuelta: el histórico no inunda la bandeja. */
const DIAS_ABIERTA = 7
const PAGINA = 20
const CONCURRENCIA = 4
const PAGINAS_MENSAJES = 5
const REPARAR_LOTE = 40
const REPARAR_TIEMPO_MS = 12_000
/** Intentos tras los que una conversación que falla siempre deja de frenar el barrido (se declara como omitida). */
const INTENTOS_MAX = 3

export type EstadoBarrido = {
  suelo: number | null
  tope: number | null
  cursor: number | null
  /** Con qué lista de cuentas se hizo el barrido: si cambia, se vuelve a empezar. */
  cuentas?: string
  /** Intentos fallidos por conversación. */
  fallos?: Record<string, number>
}
export const ESTADO_INICIAL: EstadoBarrido = { suelo: null, tope: null, cursor: null }

export type MensajeGhlCrudo = {
  id?: unknown
  body?: unknown
  direction?: unknown
  dateAdded?: unknown
  messageType?: unknown
  source?: unknown
  from?: unknown
  to?: unknown
  meta?: unknown
}

/** PURO: la lista «cuenta1, @cuenta2» de Integraciones, lista para comparar. */
export function cuentasPermitidas(valor: string | null | undefined): Set<string> {
  return new Set(
    (valor ?? '')
      .split(/[,;\n]/)
      .map(clave)
      .filter(Boolean)
  )
}

const clave = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^@/, '').toLowerCase() : '')

/** PURO: con qué identificadores declara GHL la cuenta propia de un mensaje, y cómo enseñarla. */
export function cuentaDeMensaje(c: MensajeGhlCrudo): { claves: string[]; nombre: string | null } {
  const meta = (c.meta ?? {}) as Record<string, { pageId?: unknown; pageName?: unknown } | undefined>
  const pagina = meta.ig ?? meta.fb
  const propio = c.direction === 'inbound' ? c.to : c.from
  const claves = [pagina?.pageName, pagina?.pageId, propio].map(clave).filter(Boolean)
  const visible = [pagina?.pageName, pagina?.pageId, propio].find((v) => clave(v))
  return { claves, nombre: typeof visible === 'string' ? visible.trim() : null }
}

/**
 * PURO: los mensajes del hilo que son de las cuentas de esta subcuenta. La subcuenta de GHL puede compartirse entre
 * marcas: sin una cuenta reconocida no entra nada. Un mensaje sin identificador solo se acepta si el resto del hilo
 * es, todo él, de las cuentas permitidas.
 */
export function soloDeCuentas(crudos: readonly MensajeGhlCrudo[], permitidas: ReadonlySet<string>): MensajeGhlCrudo[] {
  const marcados = crudos.map((c) => {
    const { claves } = cuentaDeMensaje(c)
    return { c, propia: claves.some((k) => permitidas.has(k)), ajena: claves.length > 0 }
  })
  if (!marcados.some((m) => m.propia)) return []
  const mezclado = marcados.some((m) => !m.propia && m.ajena)
  return marcados.filter((m) => m.propia || (!m.ajena && !mezclado)).map((m) => m.c)
}

export type Hilo = { mensajes: MensajeNormalizado[]; porComentario: boolean }

type ContactoImportado = {
  ghlContactId: string | null
  nombre: string | null
  email?: string | null
  phone?: string | null
}

/** PURO: los DM de redes de un hilo. Un comentario público no es un DM, pero dice de dónde vino la persona. */
export function hiloDeDm(
  crudos: readonly MensajeGhlCrudo[],
  conversacion: { id: string; contactId: string | null },
  ahoraMs: number
): Hilo {
  const mensajes: MensajeNormalizado[] = []
  let primerComentario: number | null = null
  for (const c of crudos) {
    const tipo = typeof c.messageType === 'string' ? c.messageType : ''
    const cuando = typeof c.dateAdded === 'string' ? Date.parse(c.dateAdded) : NaN
    if (/COMMENT/i.test(tipo)) {
      if (Number.isFinite(cuando) && (primerComentario === null || cuando < primerComentario)) primerComentario = cuando
      continue
    }
    const m = normalizarMensajeGhl({ ...c, conversationId: conversacion.id, contactId: conversacion.contactId })
    if (!m || !CANALES_DM.has(m.canal) || Date.parse(m.enviadoEn) > ahoraMs - GRACIA_MS) continue
    // Los envíos automáticos de GHL no son una respuesta del equipo.
    const automatico = m.direccion === 'saliente' && /workflow|campaign|bulk/i.test(String(c.source ?? ''))
    mensajes.push(automatico ? { ...m, autor: 'sistema' } : m)
  }
  mensajes.sort((a, b) => a.enviadoEn.localeCompare(b.enviadoEn))
  const porComentario =
    primerComentario !== null && mensajes.length > 0 && primerComentario <= Date.parse(mensajes[0].enviadoEn)
  return { mensajes, porComentario }
}

/** PURO: las marcas de tiempo que un hilo importado deja en la conversación. */
export function resumenDeHilo(mensajes: readonly MensajeNormalizado[]) {
  const primerEntrante = mensajes.find((m) => m.direccion === 'entrante')
  const respuesta = primerEntrante
    ? mensajes.find(
        (m) => m.direccion === 'saliente' && m.autor !== 'sistema' && m.enviadoEn >= primerEntrante.enviadoEn
      )
    : undefined
  return {
    primero: mensajes[0].enviadoEn,
    ultimo: mensajes[mensajes.length - 1].enviadoEn,
    ultimoEntrante: [...mensajes].reverse().find((m) => m.direccion === 'entrante')?.enviadoEn ?? null,
    primeraRespuesta: respuesta?.enviadoEn ?? null,
  }
}

/** PURO: la etiqueta de GHL que marca a un lead cualificado («cualificada», «lead cualificado»…; «no …» no). */
export function esCualificadaPorEtiquetas(etiquetas: unknown): boolean {
  return (
    Array.isArray(etiquetas) &&
    etiquetas.some(
      (e) => typeof e === 'string' && /cualificad[oa]/i.test(e) && !/\bno[\s_-]|descualificad|sin[\s_-]/i.test(e)
    )
  )
}

/**
 * PURO: nombre que debe quedar para un setter al actualizar la conversación. Si GHL no resuelve el nombre ahora, se
 * conserva el anterior SOLO si es el mismo setter; al cambiar de persona nunca se arrastra el nombre del anterior.
 */
export function nombreDeAsignado(
  previo: { assignee_external_id?: string | null; assignee_name?: string | null },
  nuevo: { externalId: string | null; nombre: string | null }
): string | null {
  const id = nuevo.externalId?.trim() || null
  if (!id) return null
  if (nuevo.nombre?.trim()) return nuevo.nombre.trim()
  return previo.assignee_external_id === id ? (previo.assignee_name ?? null) : null
}

const masReciente = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b)
const masAntiguo = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b)

const textoContacto = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null

/** PURO: el nombre visible de un contacto de GHL, con la misma precedencia que el listado de conversaciones. */
function nombreDeContactoGhl(contacto: Record<string, unknown>): string | null {
  const nombre = [textoContacto(contacto.firstName), textoContacto(contacto.lastName)].filter(Boolean).join(' ')
  return (
    textoContacto(contacto.name) ||
    textoContacto(contacto.fullName) ||
    textoContacto(contacto.contactName) ||
    nombre ||
    null ||
    textoContacto(contacto.email) ||
    textoContacto(contacto.phone)
  )
}

async function leerContactoGhl(
  cfg: GhConversacionesCfg,
  contactId: string,
  doFetch: typeof fetch,
  deadline: number
): Promise<ContactoImportado | null> {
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

async function resolverContactoImportado(
  sb: SupabaseClient,
  tenantId: string,
  contacto: ContactoImportado | undefined,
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

async function repararContactosSinVincular(
  sb: SupabaseClient,
  tenantId: string,
  cfg: GhConversacionesCfg,
  doFetch: typeof fetch,
  deadline: number
): Promise<void> {
  if (Date.now() >= deadline) return
  const { data, error } = await sb
    .from('conversations')
    .select('id,contact_external_id,created_at')
    .eq('tenant_id', tenantId)
    .eq('source', 'ghl')
    .is('contact_id', null)
    .order('created_at', { ascending: false })
    .limit(REPARAR_LOTE)
  if (error || !Array.isArray(data)) return
  const pendientes = (data as { id: string; contact_external_id?: string | null; created_at?: string | null }[]).filter(
    (c) => c.contact_external_id?.trim()
  )
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCIA, pendientes.length) }, async () => {
      while (i < pendientes.length) {
        if (Date.now() >= deadline) return
        const c = pendientes[i++]
        const ghlId = c.contact_external_id?.trim()
        if (!ghlId) continue
        const detalle = await leerContactoGhl(cfg, ghlId, doFetch, deadline)
        if (!detalle) continue
        try {
          const contactId = await resolverContactoImportado(
            sb,
            tenantId,
            detalle,
            ghlId,
            c.created_at || new Date().toISOString()
          )
          if (!contactId) continue
          const up = await sb
            .from('conversations')
            .update({ contact_id: contactId })
            .eq('id', c.id)
            .eq('tenant_id', tenantId)
            .is('contact_id', null)
          if (up.error) console.warn('[dm-sync] no se pudo vincular el contacto de una conversación:', up.error.message)
        } catch (e) {
          console.warn(
            '[dm-sync] no se pudo reparar el contacto de una conversación:',
            e instanceof Error ? e.message : String(e)
          )
        }
      }
    })
  )
}

async function leerMensajes(
  cfg: GhConversacionesCfg,
  id: string,
  doFetch: typeof fetch,
  deadline: number
): Promise<MensajeGhlCrudo[]> {
  const todos: MensajeGhlCrudo[] = []
  let desde: string | null = null
  for (let p = 0; p < PAGINAS_MENSAJES; p++) {
    const url = new URL(`${GHL_BASE}/conversations/${encodeURIComponent(id)}/messages`)
    url.searchParams.set('limit', '100')
    if (desde) url.searchParams.set('lastMessageId', desde)
    const pedir = () =>
      doFetch(url, {
        headers: ghlHeaders(cfg.token),
        signal: AbortSignal.timeout(Math.max(1_000, Math.min(15_000, deadline - Date.now()))),
      })
    let res = await pedir()
    if (res.status === 429 && Date.now() + 3_000 < deadline) {
      await new Promise((r) => setTimeout(r, 2_000))
      res = await pedir()
    }
    // Una conversación borrada o ilegible no puede bloquear el barrido para siempre: se salta.
    if (res.status === 400 || res.status === 404 || res.status === 422) break
    if (!res.ok) throw new Error(`GHL mensajes respondió ${res.status}`)
    const j = (await res.json()) as {
      messages?: { messages?: MensajeGhlCrudo[]; nextPage?: boolean; lastMessageId?: string }
    }
    todos.push(...(j.messages?.messages ?? []))
    if (!j.messages?.nextPage || !j.messages.lastMessageId) break
    desde = j.messages.lastMessageId
  }
  return todos
}

/** Guarda un hilo: conversación (crear o completar marcas) y mensajes. No toca estado ni IA de una ya existente. */
export async function guardarHilo(
  sb: SupabaseClient,
  tenantId: string,
  hilo: Hilo,
  extra: {
    cualificada: boolean
    ahoraMs: number
    /** Setter humano asignado en GHL; `undefined` = no se pudo resolver (no se borra lo que hubiera). */
    asignado?: { externalId: string | null; nombre: string | null }
    /** Contacto que trae el listado de GHL: se resuelve/crea para no dejar la conversación sin nombre. */
    contacto?: ContactoImportado
  }
): Promise<{ nueva: boolean; mensajes: number }> {
  const [m0] = hilo.mensajes
  const r = resumenDeHilo(hilo.mensajes)
  const { data: previa, error } = await sb
    .from('conversations')
    .select(
      'id,created_at,last_message_at,last_inbound_at,first_reply_at,labels,contact_id,assignee_external_id,assignee_name'
    )
    .eq('tenant_id', tenantId)
    .eq('source', 'ghl')
    .eq('external_id', m0.conversationExternalId)
    .maybeSingle()
  if (error) throw new Error(`conversación: ${error.message}`)
  let id = (previa as { id: string } | null)?.id
  const labels = (previa as { labels?: string[] } | null)?.labels ?? []
  const etiquetas =
    extra.cualificada && !labels.includes(ETIQUETA_CUALIFICADA) ? [...labels, ETIQUETA_CUALIFICADA] : labels
  const contactoPrevio = (previa as { contact_id?: string | null } | null)?.contact_id ?? null
  const contactId =
    contactoPrevio || (await resolverContactoImportado(sb, tenantId, extra.contacto, m0.contactExternalId, r.primero))

  if (!id) {
    const reciente = Date.parse(r.ultimo) >= extra.ahoraMs - DIAS_ABIERTA * 86_400_000
    const creada = await sb
      .from('conversations')
      .upsert(
        {
          tenant_id: tenantId,
          source: 'ghl',
          external_id: m0.conversationExternalId,
          channel: hilo.mensajes[hilo.mensajes.length - 1].canal,
          contact_id: contactId,
          contact_external_id: m0.contactExternalId,
          status: reciente ? 'abierta' : 'resuelta',
          ai_mode: 'off',
          labels: etiquetas,
          assignee_external_id: extra.asignado?.externalId ?? null,
          assignee_name: extra.asignado?.externalId ? (extra.asignado?.nombre ?? null) : null,
          // La fecha de nacimiento es la del primer mensaje, no la de la importación: de ella depende la cohorte.
          created_at: r.primero,
          last_message_at: r.ultimo,
          last_inbound_at: r.ultimoEntrante,
          first_reply_at: r.primeraRespuesta,
        },
        { onConflict: 'tenant_id,source,external_id' }
      )
      .select('id')
      .single()
    if (creada.error || !creada.data) throw new Error(`crear conversación: ${creada.error?.message ?? 'sin fila'}`)
    id = (creada.data as { id: string }).id
    if (hilo.porComentario) {
      const ev = await sb.from('conversation_events').insert({
        tenant_id: tenantId,
        conversation_id: id,
        kind: 'origen',
        data: { tipo: 'comentario', fuente: 'importacion' },
      })
      if (ev.error) console.error('[dm-sync] no se pudo registrar el origen:', ev.error.message)
    }
  }

  const insert = await sb.from('conversation_messages').upsert(
    hilo.mensajes.map((m) => ({
      tenant_id: tenantId,
      conversation_id: id,
      external_id: m.externalId,
      direction: m.direccion,
      author: m.autor,
      sent_by_external_id: m.enviadoPorExterno ?? null,
      body: m.texto.slice(0, 5000),
      sent_at: m.enviadoEn,
    })),
    { onConflict: 'tenant_id,external_id', ignoreDuplicates: true }
  )
  if (insert.error) throw new Error(`mensajes: ${insert.error.message}`)

  if (previa) {
    const p = previa as {
      created_at: string
      last_message_at: string | null
      last_inbound_at: string | null
      first_reply_at: string | null
      contact_id?: string | null
      assignee_external_id?: string | null
      assignee_name?: string | null
    }
    const cambioAsignado = extra.asignado !== undefined
    const up = await sb
      .from('conversations')
      .update({
        created_at: masAntiguo(p.created_at, r.primero),
        last_message_at: masReciente(p.last_message_at, r.ultimo),
        last_inbound_at: masReciente(p.last_inbound_at, r.ultimoEntrante),
        first_reply_at: masAntiguo(p.first_reply_at, r.primeraRespuesta),
        labels: etiquetas,
        ...(contactId && !p.contact_id ? { contact_id: contactId } : {}),
        ...(cambioAsignado
          ? {
              assignee_external_id: extra.asignado?.externalId ?? null,
              assignee_name: nombreDeAsignado(p, {
                externalId: extra.asignado?.externalId ?? null,
                nombre: extra.asignado?.nombre ?? null,
              }),
            }
          : {}),
      })
      .eq('id', id)
      .eq('tenant_id', tenantId)
    if (up.error) throw new Error(`actualizar conversación: ${up.error.message}`)
  }
  return { nueva: !previa, mensajes: hilo.mensajes.length }
}

export async function leerEstadoDm(sb: SupabaseClient, tenantId: string): Promise<EstadoBarrido | null> {
  const { data, error } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_ESTADO_DM)
    .maybeSingle()
  if (error) throw new Error(`estado de la importación: ${error.message}`)
  const v = (data as { value?: string } | null)?.value
  return v ? { ...ESTADO_INICIAL, ...(JSON.parse(v) as Partial<EstadoBarrido>) } : null
}

async function guardarEstadoDm(sb: SupabaseClient, tenantId: string, estado: EstadoBarrido): Promise<void> {
  const { error } = await sb.from('integration_settings').upsert(
    {
      tenant_id: tenantId,
      key: CLAVE_ESTADO_DM,
      value: JSON.stringify(estado),
      is_secret: false,
      label: 'Importación de DM de GHL: hasta dónde ha llegado',
    },
    { onConflict: 'tenant_id,key' }
  )
  if (error) throw new Error(`guardar estado de la importación: ${error.message}`)
}

export type ResultadoDm = {
  revisadas: number
  conDm: number
  nuevas: number
  mensajes: number
  fallidas: number
  /** Conversaciones que se dejan atrás tras `INTENTOS_MAX` fallos. */
  omitidas: number
  /** Cuentas vistas en GHL que NO están en la lista de la subcuenta. */
  cuentasAjenas: string[]
  /** `true` = falta decir qué cuentas son de esta subcuenta: no se ha importado nada. */
  sinCuentas: boolean
  /** `true` = el barrido no ha terminado: la siguiente ejecución continúa. */
  pendiente: boolean
}

export async function sincronizarDmGhl(
  sb: SupabaseClient,
  tenantId: string,
  cfg: GhConversacionesCfg,
  opts: { cuentas: ReadonlySet<string>; deadline: number; ahoraMs?: number; fetchImpl?: typeof fetch }
): Promise<ResultadoDm> {
  const ahora = opts.ahoraMs ?? Date.now()
  const doFetch = opts.fetchImpl ?? fetch
  const firma = [...opts.cuentas].sort().join(',')
  const guardado = await leerEstadoDm(sb, tenantId)
  const estado: EstadoBarrido =
    guardado && guardado.cuentas === firma ? guardado : { ...ESTADO_INICIAL, cuentas: firma }
  const sinCuentas = opts.cuentas.size === 0
  const ajenas = new Set<string>()
  const res: ResultadoDm = {
    revisadas: 0,
    conDm: 0,
    nuevas: 0,
    mensajes: 0,
    fallidas: 0,
    omitidas: 0,
    cuentasAjenas: [],
    sinCuentas,
    pendiente: true,
  }
  // El estado se guarda ya: activa la continuación diaria aunque esta primera pasada se corte.
  if (!sinCuentas) await guardarEstadoDm(sb, tenantId, estado)
  const guardar = async (e: EstadoBarrido) => {
    if (!sinCuentas) await guardarEstadoDm(sb, tenantId, e)
  }
  // Usuarios de GHL una sola vez por barrido, para poner nombre al setter humano asignado. Si falla, se sigue: el
  // nombre queda sin resolver (nunca se inventa) y la importación no se bloquea.
  let usuarios = new Map<string, UsuarioGhl>()
  try {
    usuarios = await descargarUsuariosGhl(cfg, {
      fetchImpl: doFetch,
      deadlineMs: Math.min(opts.deadline, Date.now() + 10_000),
    })
  } catch {
    usuarios = new Map<string, UsuarioGhl>()
  }
  let paginas = 0
  if (!sinCuentas) {
    await repararContactosSinVincular(
      sb,
      tenantId,
      cfg,
      doFetch,
      Math.min(opts.deadline, Date.now() + REPARAR_TIEMPO_MS)
    )
  }

  while (Date.now() < opts.deadline) {
    const etiquetas = new Map<string, unknown>()
    // Las etiquetas del contacto vienen en el listado; se recogen al vuelo para no pedirlas aparte.
    const conEtiquetas: typeof fetch = async (url, init) => {
      const r = await doFetch(url, init)
      const copia = (await r
        .clone()
        .json()
        .catch(() => ({}))) as { conversations?: { id?: string; tags?: unknown }[] }
      for (const c of copia.conversations ?? []) if (c.id) etiquetas.set(c.id, c.tags)
      return r
    }
    const pagina = await descargarPaginaConversacionesGhl(cfg, {
      pagina: PAGINA,
      objetivo: PAGINA,
      cursor: estado.cursor ?? undefined,
      deadlineMs: opts.deadline,
      transcripciones: false,
      fetchImpl: conEtiquetas,
    })
    const fecha = (iso?: string) => (iso ? Date.parse(iso) : NaN)
    // El suelo del siguiente barrido nunca pasa del margen de gracia: lo más reciente, que hoy se deja al webhook,
    // se vuelve a mirar la próxima vez.
    if (estado.cursor === null) {
      const masNueva = fecha(pagina.conversaciones[0]?.updated_time)
      estado.tope = Number.isFinite(masNueva) ? Math.min(masNueva, ahora - GRACIA_MS) : estado.suelo
    }
    const suelo = estado.suelo
    const nuevas = pagina.conversaciones.filter((c) => suelo === null || !(fecha(c.updated_time) <= suelo))

    let i = 0
    let cortada = false
    await Promise.all(
      Array.from({ length: CONCURRENCIA }, async () => {
        while (i < nuevas.length) {
          if (Date.now() >= opts.deadline) {
            cortada = true
            return
          }
          const c = nuevas[i++]
          try {
            const crudos = await leerMensajes(cfg, c.id, doFetch, opts.deadline)
            const conversacion = { id: c.id, contactId: c.contactId ?? null }
            const propios = soloDeCuentas(crudos, opts.cuentas)
            if (propios.length < crudos.length) {
              for (const m of crudos) {
                if (!/INSTAGRAM|TIKTOK|FACEBOOK|\bIG\b/i.test(String(m.messageType ?? ''))) continue
                const cuenta = cuentaDeMensaje(m)
                if (cuenta.nombre && !cuenta.claves.some((k) => opts.cuentas.has(k))) ajenas.add(cuenta.nombre)
              }
            }
            const hilo = hiloDeDm(propios, conversacion, ahora)
            res.revisadas++
            if (hilo.mensajes.length === 0) {
              delete estado.fallos?.[c.id]
              continue
            }
            const setterId = c.assignee_external_id ?? null
            const g = await guardarHilo(sb, tenantId, hilo, {
              cualificada: esCualificadaPorEtiquetas(etiquetas.get(c.id)),
              ahoraMs: ahora,
              asignado: {
                externalId: setterId,
                nombre: setterId ? (usuarios.get(setterId)?.name ?? null) : null,
              },
              contacto: {
                ghlContactId: c.contactId ?? null,
                nombre: c.participant ?? null,
                email: c.contact_email ?? null,
                phone: c.contact_phone ?? null,
              },
            })
            delete estado.fallos?.[c.id]
            res.conDm++
            res.mensajes += g.mensajes
            if (g.nueva) res.nuevas++
          } catch (e) {
            const motivo = e instanceof Error ? e.message : String(e)
            console.error('[dm-sync] conversación sin importar:', motivo)
            // Sin permiso, sin cupo o sin tiempo no es culpa de la conversación: no cuenta como intento.
            const ajeno =
              /respondió (401|403|429)/.test(motivo) ||
              (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
            const intentos = (estado.fallos?.[c.id] ?? 0) + (ajeno ? 0 : 1)
            if (!ajeno) estado.fallos = { ...estado.fallos, [c.id]: intentos }
            if (!ajeno && intentos >= INTENTOS_MAX) res.omitidas++
            else res.fallidas++
          }
        }
      })
    )
    // Página a medias o con fallos: no se avanza el cursor; la siguiente ejecución la repite (idempotente).
    // Sin cuentas declaradas solo se mira qué cuentas hay, en unas pocas páginas.
    paginas++
    if (sinCuentas && (paginas >= 3 || pagina.cursor === undefined)) break
    if (cortada || res.fallidas > 0) {
      await guardar(estado)
      break
    }

    const fin = pagina.cursor === undefined || nuevas.length < pagina.conversaciones.length
    if (fin) {
      await guardar({
        cuentas: firma,
        suelo: estado.tope ?? estado.suelo,
        tope: null,
        cursor: null,
        fallos: estado.fallos,
      })
      res.pendiente = false
      break
    }
    estado.cursor = pagina.cursor ?? null
    await guardar(estado)
  }
  res.cuentasAjenas = [...ajenas].slice(0, 20)
  return res
}
