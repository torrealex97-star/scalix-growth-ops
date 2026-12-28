import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveFields, type Qualification } from '@/lib/launch/calidad'
import { analizarVoz, ideasDeContenido, type Fragmento } from './voz-cliente'
import { leerHasta, leerTodas } from '@/lib/supabase/paginate'
import { quienAplico } from './quien-aplico'

// Lectura de la voz del cliente. Todo con `tenant_id` explícito (service-role: RLS no protege) y
// proyección estricta. Fuentes:
// El periodo es el de quien APLICÓ (`quien-aplico.ts`), no el del alta de su ficha.
//   · Formulario previo a la llamada  → contacts.qualification (frenos, motivo, lo que esperan)
//   · Llamada de ventas               → appointments.ai_analysis.objections
//   · Feedback / onboarding           → form_responses, SOLO las preguntas abiertas sobre motivos, miedos o metas
// Solo cuenta lo que la persona ESCRIBIÓ. Un botón pulsado es texto nuestro, y «qué aprendiste en el módulo» habla del
// temario: contarlos como voz del cliente llenaba las tarjetas de frases que nadie había dicho.
// «Cliente» = contacto con una venta activa que no es una reserva abierta (docs/MONEY.md, D8): sus
// objeciones de la llamada de ventas son lo que temían ANTES de comprar.

const MAX_CONTACTOS = 1500
const MAX_RESPUESTAS = 1500
const TROZO = 150
const PREGUNTA_MAX = 200

const PREGUNTA_ABIERTA = /motiv|por que|razon|dolor|problema|reto|miedo|duda|frena|impide|objetivo|esperas|conseguir/

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const trozos = <T>(xs: T[], n: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

const claveRespuesta = (q: string, a: string) => `${norm(q).trim()}||${norm(a).trim()}`

/**
 * Respuestas que son un botón del formulario, no una frase de la persona. El formulario externo no dice el tipo de la
 * pregunta: se reconoce porque la misma respuesta, letra por letra, la dan 3 o más personas y al menos el 5 % de quienes
 * contestan esa pregunta.
 */
export function respuestasDeBoton(qs: readonly (Qualification | null)[]): Set<string> {
  const porRespuesta = new Map<string, number>()
  const porPregunta = new Map<string, number>()
  for (const q of qs)
    for (const r of q?.respuestas ?? []) {
      if (typeof r?.q !== 'string' || typeof r?.a !== 'string') continue
      const p = norm(r.q).trim()
      const k = claveRespuesta(r.q, r.a)
      porPregunta.set(p, (porPregunta.get(p) ?? 0) + 1)
      porRespuesta.set(k, (porRespuesta.get(k) ?? 0) + 1)
    }
  const botones = new Set<string>()
  for (const [k, n] of porRespuesta) {
    const total = porPregunta.get(k.slice(0, k.indexOf('||'))) ?? 0
    if (n >= 3 && n / total >= 0.05) botones.add(k)
  }
  return botones
}

/** Lo escrito en una qualification (frenos, lo que esperan y preguntas abiertas), con la pregunta que lo provocó. */
export function vozDeQualification(
  q: Qualification | null,
  botones: ReadonlySet<string> = new Set()
): { pregunta: string | null; texto: string }[] {
  if (!q) return []
  const f = resolveFields(q)
  const respuestas = (q.respuestas ?? []).filter((r) => typeof r?.q === 'string' && typeof r?.a === 'string')
  const porTexto = new Map<string, string | null>()
  for (const x of [f.frenos, f.que_piden])
    if (x?.trim()) porTexto.set(x, respuestas.find((r) => r.a.trim() === x.trim())?.q ?? null)
  for (const r of respuestas) {
    // Un enunciado larguísimo es un aviso con botones, no una pregunta abierta, aunque diga «objetivos».
    if (r.q.length > PREGUNTA_MAX || botones.has(claveRespuesta(r.q, r.a))) continue
    if (r.a.trim().length >= 12 && PREGUNTA_ABIERTA.test(norm(r.q))) porTexto.set(r.a, r.q)
  }
  return [...porTexto].map(([texto, pregunta]) => ({ pregunta, texto }))
}

export const textosDeQualification = (q: Qualification | null, botones?: ReadonlySet<string>): string[] =>
  vozDeQualification(q, botones).map((v) => v.texto)

type Pregunta = { id?: unknown; type?: unknown; title?: unknown }

/** Ids de las preguntas de texto libre que preguntan por motivos, miedos o metas. */
export function preguntasDeVoz(preguntas: unknown): string[] {
  if (!Array.isArray(preguntas)) return []
  return (preguntas as (Pregunta | null)[]).flatMap((p) =>
    typeof p?.id === 'string' &&
    typeof p.title === 'string' &&
    (p.type === 'longText' || p.type === 'shortText') &&
    PREGUNTA_ABIERTA.test(norm(p.title))
      ? [p.id]
      : []
  )
}

/** Lo escrito en esas preguntas (con cuerpo suficiente). El resto del formulario no es voz del cliente. */
export function textosDeRespuesta(answers: unknown, preguntas: ReadonlySet<string>): string[] {
  if (!answers || typeof answers !== 'object') return []
  return Object.entries(answers as Record<string, unknown>)
    .filter((e): e is [string, string] => preguntas.has(e[0]) && typeof e[1] === 'string' && e[1].trim().length >= 15)
    .map(([, v]) => v.trim())
}

export async function leerVozCliente(
  sb: SupabaseClient,
  tenantId: string,
  opciones: { desde: string; hasta: string; conCitas: boolean }
) {
  const { desde, hasta } = opciones
  const fragmentos: Fragmento[] = []
  const errores: string[] = []

  // Quién es cliente: venta activa que no sea una reserva abierta.
  const clientes = new Set<string>()
  {
    const { data, error } = await leerTodas(() =>
      sb
        .from('sales')
        .select('contact_id, reservation_completed_at, payment_plans(method)')
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .order('id')
    )
    if (error) errores.push('ventas')
    for (const v of (data ?? []) as unknown as {
      contact_id: string | null
      reservation_completed_at: string | null
      payment_plans: { method: string | null } | { method: string | null }[] | null
    }[]) {
      const plan = Array.isArray(v.payment_plans) ? v.payment_plans[0] : v.payment_plans
      if (!v.contact_id) continue
      if (plan?.method === 'reserva' && !v.reservation_completed_at) continue
      clientes.add(v.contact_id)
    }
  }

  // Una sola población: quien aplicó en el periodo. Sus respuestas y lo que dijo en su llamada.
  const aplico = await quienAplico(sb, tenantId, desde, hasta, MAX_CONTACTOS)
  errores.push(...aplico.errores)
  const preguntas = new Map<string, Set<string>>()

  // Formulario previo (potenciales o, si ya compraron, clientes).
  {
    const botones = respuestasDeBoton(aplico.personas.map((c) => c.qualification))
    for (const c of aplico.personas) {
      for (const { pregunta, texto } of vozDeQualification(c.qualification, botones)) {
        if (pregunta) preguntas.set(pregunta, (preguntas.get(pregunta) ?? new Set()).add(c.id))
        fragmentos.push({
          persona: c.id,
          grupo: clientes.has(c.id) ? 'clientes' : 'potenciales',
          origen: 'formulario_previo',
          texto,
        })
      }
    }
  }

  // Objeciones de la llamada de ventas.
  for (const ids of trozos(
    aplico.personas.map((c) => c.id),
    TROZO
  )) {
    const { data, error } = await leerTodas(() =>
      sb
        .from('appointments')
        .select('id, contact_id, objeciones:ai_analysis->objections')
        .eq('tenant_id', tenantId)
        .not('ai_analysis', 'is', null)
        .in('contact_id', ids)
        .order('id')
    )
    if (error) {
      errores.push('llamadas')
      break
    }
    for (const a of (data ?? []) as unknown as { contact_id: string; objeciones: unknown }[]) {
      if (!Array.isArray(a.objeciones)) continue
      for (const o of a.objeciones)
        if (typeof o === 'string' && o.trim())
          fragmentos.push({
            persona: a.contact_id,
            grupo: clientes.has(a.contact_id) ? 'clientes' : 'potenciales',
            origen: 'llamada_ventas',
            texto: o,
          })
    }
  }

  // Feedback y onboarding: formularios para alumnos (clientes) y de captación (potenciales).
  {
    const { data: formularios, error: eF } = await sb.from('forms').select('id, audience').eq('tenant_id', tenantId)
    if (eF) errores.push('formularios_alumnos')
    const audiencia = new Map(
      ((formularios ?? []) as { id: string; audience: string }[]).map((f) => [f.id, f.audience])
    )
    // Las versiones publicadas son inmutables: dicen qué se preguntó aunque el borrador haya cambiado después.
    const { data: versiones, error: eV } = await leerTodas(() =>
      sb
        .from('form_versions')
        .select('form_id, version_id:id, preguntas:config->questions')
        .eq('tenant_id', tenantId)
        .order('id')
    )
    if (eV) errores.push('formularios_versiones')
    const deVoz = new Map<string, Set<string>>()
    for (const v of (versiones ?? []) as unknown as { form_id: string; version_id: string; preguntas: unknown }[]) {
      const p = preguntasDeVoz(v.preguntas)
      if (p.length > 0 && audiencia.has(v.form_id)) deVoz.set(v.version_id, new Set(p))
    }
    const conVoz = new Set(
      ((versiones ?? []) as unknown as { form_id: string; version_id: string }[])
        .filter((v) => deVoz.has(v.version_id))
        .map((v) => v.form_id)
    )
    const ids = [...conVoz]
    for (const grupoIds of trozos(ids, TROZO)) {
      const { data, error } = await leerHasta(
        () =>
          sb
            .from('form_responses')
            .select('id, form_id, version_id, contact_id, answers')
            .eq('tenant_id', tenantId)
            .in('form_id', grupoIds)
            .gte('created_at', desde)
            .lte('created_at', hasta)
            .order('created_at', { ascending: false })
            .order('id'),
        MAX_RESPUESTAS
      )
      if (error) {
        errores.push('respuestas')
        break
      }
      for (const r of (data ?? []) as {
        id: string
        form_id: string
        version_id: string
        contact_id: string | null
        answers: unknown
      }[]) {
        const aud = audiencia.get(r.form_id)
        for (const texto of textosDeRespuesta(r.answers, deVoz.get(r.version_id) ?? new Set()))
          fragmentos.push({
            persona: r.contact_id ?? r.id,
            grupo: aud === 'alumnos' ? 'clientes' : 'potenciales',
            origen: aud === 'alumnos' ? 'feedback' : 'formulario_previo',
            texto,
          })
      }
    }
  }

  const voz = analizarVoz(fragmentos, { conCitas: opciones.conCitas })
  return {
    desde,
    hasta,
    voz,
    ideas: ideasDeContenido(voz),
    citasVisibles: opciones.conCitas,
    errores,
    /** De dónde sale: cuántas aplicaron, por qué formulario y a qué pregunta contestaron. */
    origen: {
      aplicaron: aplico.personas.length,
      porFormulario: aplico.porFormulario,
      formularios: aplico.formularios,
      preguntas: [...preguntas]
        .map(([pregunta, personas]) => ({ pregunta, personas: personas.size }))
        .sort((a, b) => b.personas - a.personas),
    },
  }
}
