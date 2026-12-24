import type { SupabaseClient } from '@supabase/supabase-js'
import { isAttended, isNoShow } from '@/lib/appointments/status'
import { esReservaAbierta, metodoDePlan } from '@/lib/metrics/agregados'
import { extraerRespuestas } from '@/lib/metrics/respuestas-formulario'
import { anonimizar } from './voz-cliente'
import {
  dichosDe,
  frasesDelLead,
  informePerfiles,
  type Dichos,
  type InformePerfiles,
  type PersonaPerfil,
} from './perfiles'

// Lectura de M-08. Se lee con la SESIÓN de quien pregunta (RLS decide qué citas ve) y además con `tenant_id`.
//
// Una transcripción pesa unos 70 KB: no se vuelve a bajar en cada visita. La primera vez se guardan las frases literales
// del lead en `appointments.ai_analysis.dichos_lead` y desde entonces se lee solo eso. Se leen por tandas.

const TROZO = 100
const LLAMADAS_POR_VISITA = 40
/** Subirla obliga a releer las llamadas: hazlo si cambian las frases buscadas. */
export const VERSION_DICHOS = 1

type Guardado = { v: number; dichos: Dichos | null }
type FilaCita = {
  id: string
  contact_id: string | null
  status: string | null
  appointment_datetime: string | null
  transcript_status: string | null
  ai_analyzed_at: string | null
  preguntas: unknown
  typeform: unknown
  guardado: Guardado | null
}

export type RespuestaPerfiles = InformePerfiles & {
  /** Llamadas transcritas que aún no se han podido tener en cuenta. */
  llamadasPendientes: { porLeer: number; sinAnalizar: number; sinHablante: number }
  citasVisibles: boolean
  errores: string[]
}

const trozos = <T>(xs: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(xs.length / TROZO) }, (_, i) => xs.slice(i * TROZO, (i + 1) * TROZO))

/** Todas las tandas a la vez; si una falla, la fuente entera se declara caída en vez de contar a medias. */
async function porTandas<T>(
  ids: readonly string[],
  leer: (tanda: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[] | null> {
  const partes = await Promise.all(trozos(ids).map(leer))
  if (partes.some((p) => p.error)) return null
  return partes.flatMap((p) => (p.data ?? []) as T[])
}

export async function leerPerfiles(
  sesion: SupabaseClient,
  servicio: SupabaseClient,
  tenantId: string,
  ids: readonly string[],
  citasVisibles: boolean
): Promise<RespuestaPerfiles> {
  const errores: string[] = []
  const citas = await porTandas<FilaCita>(ids, (tanda) =>
    sesion
      .from('appointments')
      .select(
        'id, contact_id, status, appointment_datetime, transcript_status, ai_analyzed_at, preguntas:raw_payload->invitee->questions_and_answers, typeform:raw_payload->form_response, guardado:ai_analysis->dichos_lead'
      )
      .eq('tenant_id', tenantId)
      .in('id', tanda)
  )
  if (!citas) throw new Error('No se han podido leer las agendas')
  const contactos = [...new Set(citas.flatMap((c) => c.contact_id ?? []))]

  const [ventas, conversaciones] = await Promise.all([
    porTandas<{
      contact_id: string
      sale_date: string | null
      reservation_completed_at: string | null
      payment_plans: unknown
    }>(contactos, (tanda) =>
      sesion
        .from('sales')
        .select('contact_id, sale_date, reservation_completed_at, payment_plans(method)')
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .in('contact_id', tanda)
    ),
    porTandas<{ id: string; contact_id: string }>(contactos, (tanda) =>
      sesion.from('conversations').select('id, contact_id').eq('tenant_id', tenantId).in('contact_id', tanda)
    ),
  ])
  // Sin ventas, «nadie compró» sería mentira: se para aquí.
  if (!ventas) throw new Error('No se han podido leer las ventas')
  if (!conversaciones) errores.push('chats')

  const mensajes = await porTandas<{ conversation_id: string; body: string | null; sent_at: string }>(
    (conversaciones ?? []).map((c) => c.id),
    (tanda) =>
      sesion
        .from('conversation_messages')
        .select('conversation_id, body, sent_at')
        .eq('tenant_id', tenantId)
        .eq('direction', 'entrante')
        .eq('author', 'lead')
        .in('conversation_id', tanda)
        .limit(1000)
  )
  if (!mensajes && !errores.includes('chats')) errores.push('chats')

  // ── Llamadas sin leer ──
  const transcritas = citas.filter((c) => c.contact_id && isAttended(c.status) && c.transcript_status === 'listo')
  const porLeer = transcritas.filter((c) => c.ai_analyzed_at && c.guardado?.v !== VERSION_DICHOS)
  const tanda = porLeer.slice(0, LLAMADAS_POR_VISITA)
  let leidas = 0
  if (tanda.length > 0) {
    const { data, error } = await sesion
      .from('appointments')
      .select('id, transcript, ai_analysis, contacts(full_name), closer:closer_id(full_name)')
      .eq('tenant_id', tenantId)
      .in(
        'id',
        tanda.map((c) => c.id)
      )
    if (error) errores.push('llamadas')
    const porId = new Map(citas.map((c) => [c.id, c]))
    await Promise.all(
      (
        (data ?? []) as unknown as {
          id: string
          transcript: string | null
          ai_analysis: Record<string, unknown> | null
          contacts: { full_name: string | null } | null
          closer: { full_name: string | null } | null
        }[]
      ).map(async (f) => {
        const frases = f.transcript
          ? frasesDelLead(f.transcript, f.contacts?.full_name ?? null, f.closer?.full_name ?? null)
          : null
        const guardado: Guardado = { v: VERSION_DICHOS, dichos: frases && dichosDe(frases) }
        porId.get(f.id)!.guardado = guardado
        leidas++
        const { error: alGuardar } = await servicio
          .from('appointments')
          .update({ ai_analysis: { ...(f.ai_analysis ?? {}), dichos_lead: guardado } })
          .eq('id', f.id)
          .eq('tenant_id', tenantId)
        if (alGuardar) console.warn('[perfiles] no se guardaron las frases de una llamada', alGuardar.message)
      })
    )
  }

  // ── Una ficha por persona ──
  const primeraCita = new Map<string, string>()
  const primeraAsistida = new Map<string, string>()
  for (const c of citas) {
    if (!c.contact_id || !c.appointment_datetime) continue
    const antes = (m: Map<string, string>) => !m.has(c.contact_id!) || c.appointment_datetime! < m.get(c.contact_id!)!
    if (antes(primeraCita)) primeraCita.set(c.contact_id, c.appointment_datetime)
    if (isAttended(c.status) && antes(primeraAsistida)) primeraAsistida.set(c.contact_id, c.appointment_datetime)
  }
  const compradores = new Set(
    ventas
      .filter((v) => !esReservaAbierta({ ...v, payment_plan_method: metodoDePlan(v) }))
      // Una compra anterior a la llamada no la explica esta llamada.
      .filter((v) => v.sale_date && v.sale_date.slice(0, 10) >= (primeraAsistida.get(v.contact_id) ?? '9').slice(0, 10))
      .map((v) => v.contact_id)
  )
  const contactoDeChat = new Map((conversaciones ?? []).map((c) => [c.id, c.contact_id]))
  const chats = new Map<string, string[]>()
  for (const m of mensajes ?? []) {
    const contacto = contactoDeChat.get(m.conversation_id)
    if (!contacto || !m.body) continue
    // Lo que escribe después de la cita ya sabe cómo acabó.
    const cita = primeraCita.get(contacto)
    if (!cita || Date.parse(m.sent_at) >= Date.parse(cita)) continue
    chats.set(contacto, [...(chats.get(contacto) ?? []), m.body])
  }

  const personas = new Map<string, PersonaPerfil>()
  const enOrden = [...citas].sort((a, b) => (a.appointment_datetime ?? '').localeCompare(b.appointment_datetime ?? ''))
  for (const c of enOrden) {
    if (!c.contact_id) continue
    const p: PersonaPerfil = personas.get(c.contact_id) ?? {
      id: c.contact_id,
      asistio: null,
      compro: compradores.has(c.contact_id),
      respuestas: [],
      chat: chats.has(c.contact_id) ? dichosDe(chats.get(c.contact_id)!) : null,
      llamada: null,
    }
    personas.set(c.contact_id, p)
    if (isAttended(c.status)) p.asistio = true
    else if (isNoShow(c.status) && p.asistio === null) p.asistio = false
    // Si agendó varias veces, vale lo último que contestó a cada pregunta (el informe se queda con la última).
    p.respuestas.push(
      ...extraerRespuestas({ invitee: { questions_and_answers: c.preguntas }, form_response: c.typeform })
    )
    if (c.guardado?.v === VERSION_DICHOS && c.guardado.dichos && isAttended(c.status))
      p.llamada = { ...c.guardado.dichos, ...(p.llamada ?? {}) }
  }

  const informe = informePerfiles([...personas.values()])
  for (const s of [
    ...informe.asistencia.mas,
    ...informe.asistencia.menos,
    ...informe.compra.mas,
    ...informe.compra.menos,
  ])
    s.cita = citasVisibles && s.cita ? anonimizar(s.cita) : null
  return {
    ...informe,
    llamadasPendientes: {
      porLeer: porLeer.length - leidas,
      sinAnalizar: transcritas.filter((c) => !c.ai_analyzed_at).length,
      sinHablante: transcritas.filter((c) => c.guardado?.v === VERSION_DICHOS && !c.guardado.dichos).length,
    },
    citasVisibles,
    errores,
  }
}
