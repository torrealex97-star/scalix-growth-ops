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
import { descargarPaginaConversacionesGhl, ghlHeaders, type GhConversacionesCfg } from '@/lib/ghl/conversaciones'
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

export type EstadoBarrido = { suelo: number | null; tope: number | null; cursor: number | null }
export const ESTADO_INICIAL: EstadoBarrido = { suelo: null, tope: null, cursor: null }

export type MensajeGhlCrudo = {
  id?: unknown
  body?: unknown
  direction?: unknown
  dateAdded?: unknown
  messageType?: unknown
  source?: unknown
}

export type Hilo = { mensajes: MensajeNormalizado[]; porComentario: boolean }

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

const masReciente = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b)
const masAntiguo = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b)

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
  extra: { cualificada: boolean; ahoraMs: number }
): Promise<{ nueva: boolean; mensajes: number }> {
  const [m0] = hilo.mensajes
  const r = resumenDeHilo(hilo.mensajes)
  const { data: previa, error } = await sb
    .from('conversations')
    .select('id,created_at,last_message_at,last_inbound_at,first_reply_at,labels')
    .eq('tenant_id', tenantId)
    .eq('source', 'ghl')
    .eq('external_id', m0.conversationExternalId)
    .maybeSingle()
  if (error) throw new Error(`conversación: ${error.message}`)
  let id = (previa as { id: string } | null)?.id
  const labels = (previa as { labels?: string[] } | null)?.labels ?? []
  const etiquetas =
    extra.cualificada && !labels.includes(ETIQUETA_CUALIFICADA) ? [...labels, ETIQUETA_CUALIFICADA] : labels

  if (!id) {
    let contactId: string | null = null
    if (m0.contactExternalId) {
      const c = await sb
        .from('contacts')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('ghl_contact_id', m0.contactExternalId)
        .is('merged_into', null)
        .limit(1)
        .maybeSingle()
      if (c.error) throw new Error(`contacto: ${c.error.message}`)
      contactId = (c.data as { id: string } | null)?.id ?? null
    }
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
    }
    const up = await sb
      .from('conversations')
      .update({
        created_at: masAntiguo(p.created_at, r.primero),
        last_message_at: masReciente(p.last_message_at, r.ultimo),
        last_inbound_at: masReciente(p.last_inbound_at, r.ultimoEntrante),
        first_reply_at: masAntiguo(p.first_reply_at, r.primeraRespuesta),
        labels: etiquetas,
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
  /** `true` = el barrido no ha terminado: la siguiente ejecución continúa. */
  pendiente: boolean
}

export async function sincronizarDmGhl(
  sb: SupabaseClient,
  tenantId: string,
  cfg: GhConversacionesCfg,
  opts: { deadline: number; ahoraMs?: number; fetchImpl?: typeof fetch }
): Promise<ResultadoDm> {
  const ahora = opts.ahoraMs ?? Date.now()
  const doFetch = opts.fetchImpl ?? fetch
  const estado = (await leerEstadoDm(sb, tenantId)) ?? { ...ESTADO_INICIAL }
  const res: ResultadoDm = { revisadas: 0, conDm: 0, nuevas: 0, mensajes: 0, fallidas: 0, pendiente: true }
  // El estado se guarda ya: activa la continuación diaria aunque esta primera pasada se corte.
  await guardarEstadoDm(sb, tenantId, estado)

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
    if (estado.cursor === null) estado.tope = fecha(pagina.conversaciones[0]?.updated_time) || estado.suelo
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
            const hilo = hiloDeDm(crudos, { id: c.id, contactId: c.contactId ?? null }, ahora)
            res.revisadas++
            if (hilo.mensajes.length === 0) continue
            const g = await guardarHilo(sb, tenantId, hilo, {
              cualificada: esCualificadaPorEtiquetas(etiquetas.get(c.id)),
              ahoraMs: ahora,
            })
            res.conDm++
            res.mensajes += g.mensajes
            if (g.nueva) res.nuevas++
          } catch (e) {
            res.fallidas++
            console.error('[dm-sync] conversación sin importar:', e instanceof Error ? e.message : e)
          }
        }
      })
    )
    // Página a medias o con fallos: no se avanza el cursor; la siguiente ejecución la repite (idempotente).
    if (cortada || res.fallidas > 0) break

    const fin = pagina.cursor === undefined || nuevas.length < pagina.conversaciones.length
    if (fin) {
      await guardarEstadoDm(sb, tenantId, { suelo: estado.tope ?? estado.suelo, tope: null, cursor: null })
      res.pendiente = false
      break
    }
    estado.cursor = pagina.cursor ?? null
    await guardarEstadoDm(sb, tenantId, estado)
  }
  return res
}
