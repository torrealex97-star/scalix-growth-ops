import type { SupabaseClient } from '@supabase/supabase-js'
import type { RespuestaFormulario, Veredicto } from '@/lib/metrics/cualificacion'
import { leerTodas } from '@/lib/supabase/paginate'
import { leerLeads, type Lead, type OrigenLead } from './leads'
import { aRespuestas, juicioCloser } from './perfil'
import { claveTexto } from './reglas'

// QUÉ PREGUNTA CADA FORMULARIO, para marcar qué respuestas encajan. Solo salen preguntas de opciones: un texto libre
// (nombre, correo, «cuéntame») ni se puede marcar ni debe viajar a la pantalla. Cada persona sale sin nombre ni id.

export type PreguntaFormulario = { texto: string; opciones: string[] }
export type FormularioLeads = {
  form: string
  origen: OrigenLead
  nombre: string
  personas: number
  ultimo: string
  preguntas: PreguntaFormulario[]
}
export type PersonaAnonima = { forms: string[]; respuestas: RespuestaFormulario[]; closer: Veredicto }

const MAX_OPCIONES = 12
/** Typeform solo describe las preguntas que vio cada persona: hacen falta varias para tener el formulario entero. */
const MUESTRA = 40

/** Sin definición del formulario, una pregunta es de opciones si las mismas pocas respuestas se repiten. */
export function preguntasDeOpciones(personas: readonly (readonly RespuestaFormulario[])[]): PreguntaFormulario[] {
  const por = new Map<string, { texto: string; total: number; veces: Map<string, { texto: string; n: number }> }>()
  for (const r of personas.flat()) {
    const p = por.get(claveTexto(r.pregunta)) ?? { texto: r.pregunta.trim(), total: 0, veces: new Map() }
    const k = claveTexto(r.respuesta)
    const v = p.veces.get(k) ?? { texto: r.respuesta.trim(), n: 0 }
    v.n += 1
    p.total += 1
    p.veces.set(k, v)
    por.set(claveTexto(r.pregunta), p)
  }
  return [...por.values()]
    .filter((p) => p.total >= 4 && p.veces.size <= MAX_OPCIONES && p.veces.size <= p.total / 2)
    .map((p) => ({
      texto: p.texto,
      // Lo que solo ha dicho una persona puede ser un texto suyo.
      opciones: [...p.veces.values()].filter((v) => v.n > 1).map((v) => v.texto),
    }))
    .filter((p) => p.opciones.length > 0)
}

type Campo = { type?: string; title?: string; choices?: { label?: string }[] }

/** Une lo que describe cada respuesta de Typeform, en el orden del formulario. */
export function preguntasDeTypeform(definiciones: readonly (readonly Campo[])[]): PreguntaFormulario[] {
  const por = new Map<string, PreguntaFormulario & { orden: number }>()
  for (const campos of definiciones)
    campos.forEach((c, orden) => {
      const texto = c.title?.trim()
      const opciones =
        c.type === 'yes_no' ? ['Sí', 'No'] : (c.choices ?? []).map((o) => o.label?.trim() ?? '').filter(Boolean)
      if (!texto || !opciones.length) return
      const previa = por.get(claveTexto(texto))
      if (previa) previa.orden = Math.max(previa.orden, orden)
      else por.set(claveTexto(texto), { texto, opciones, orden })
    })
  return [...por.values()].sort((a, b) => a.orden - b.orden).map(({ texto, opciones }) => ({ texto, opciones }))
}

async function deTypeform(sb: SupabaseClient, tenantId: string, formId: string): Promise<PreguntaFormulario[]> {
  const { data } = await sb
    .from('raw_events')
    .select('campos:payload->form_response->definition->fields')
    .eq('tenant_id', tenantId)
    .eq('source', 'typeform')
    .eq('processing_status', 'normalized')
    .eq('payload->form_response->>form_id', formId)
    .order('received_at', { ascending: false })
    .limit(MUESTRA)
  return preguntasDeTypeform((data ?? []).map((r) => (Array.isArray(r.campos) ? (r.campos as Campo[]) : [])))
}

async function dePropio(sb: SupabaseClient, tenantId: string, formId: string): Promise<PreguntaFormulario[]> {
  const { data } = await sb
    .from('form_versions')
    .select('config')
    .eq('tenant_id', tenantId)
    .eq('form_id', formId)
    .order('version', { ascending: false })
    .limit(1)
  const preguntas = (data?.[0]?.config as { questions?: { title?: string; options?: { label?: string }[] }[] } | null)
    ?.questions
  return (preguntas ?? []).flatMap((q) => {
    const opciones = (q.options ?? []).map((o) => o.label?.trim() ?? '').filter(Boolean)
    return q.title && opciones.length ? [{ texto: q.title.trim(), opciones }] : []
  })
}

export async function leerFormularios(
  sb: SupabaseClient,
  tenantId: string,
  ahora = new Date()
): Promise<{ formularios: FormularioLeads[]; personas: PersonaAnonima[] } | null> {
  const { leads, error } = await leerLeads(sb, tenantId, new Date(ahora.getTime() - 30 * 86_400_000))
  if (error) return null
  const deCada = new Map<string, Lead[]>()
  for (const l of leads) deCada.set(l.contactId, [...(deCada.get(l.contactId) ?? []), l])
  const ids = [...deCada.keys()]
  const personas = new Map<string, PersonaAnonima>()
  for (let i = 0; i < ids.length; i += 150) {
    const lote = ids.slice(i, i + 150)
    const [contactos, citas] = await Promise.all([
      sb.from('contacts').select('id, respuestas:qualification->respuestas').eq('tenant_id', tenantId).in('id', lote),
      leerTodas(() =>
        sb
          .from('appointments')
          .select('id, contact_id, offered, result')
          .eq('tenant_id', tenantId)
          .in('contact_id', lote)
          .or('offered.not.is.null,result.eq.no_cualificado')
          .order('appointment_datetime', { ascending: true })
          .order('id')
      ),
    ])
    if (contactos.error || citas.error) return null
    for (const c of contactos.data ?? [])
      personas.set(String(c.id), {
        forms: [...new Set((deCada.get(String(c.id)) ?? []).map((l) => l.form))],
        respuestas: aRespuestas(c.respuestas),
        closer: null,
      })
    for (const c of citas.data ?? []) {
      const p = personas.get(String(c.contact_id))
      if (p) p.closer = juicioCloser(c)
    }
  }

  const formularios = await Promise.all(
    [...new Set(leads.map((l) => l.form))].map(async (form): Promise<FormularioLeads> => {
      const suyos = leads.filter((l) => l.form === form)
      const { origen, formNombre } = suyos[suyos.length - 1]
      const id = form.slice(form.indexOf(':') + 1)
      const preguntas =
        origen === 'typeform'
          ? await deTypeform(sb, tenantId, id)
          : origen === 'formulario'
            ? await dePropio(sb, tenantId, id)
            : []
      return {
        form,
        origen,
        nombre: formNombre,
        personas: new Set(suyos.map((l) => l.contactId)).size,
        ultimo: suyos[suyos.length - 1].en.toISOString(),
        preguntas,
      }
    })
  )
  // Calendly y las demás herramientas no describen sus preguntas: salen de lo contestado, sin repetir las que ya
  // describe otro formulario (la ficha de la persona junta las respuestas de todos).
  const descritas = new Set(formularios.flatMap((f) => f.preguntas.map((p) => claveTexto(p.texto))))
  for (const f of formularios) {
    if (f.preguntas.length) continue
    const respuestas = [...personas.values()].filter((p) => p.forms.includes(f.form)).map((p) => p.respuestas)
    f.preguntas = preguntasDeOpciones(respuestas).filter((p) => !descritas.has(claveTexto(p.texto)))
  }
  formularios.sort((a, b) => b.personas - a.personas)

  // A la pantalla solo viaja lo que se puede marcar.
  const marcables = new Set(formularios.flatMap((f) => f.preguntas.map((p) => claveTexto(p.texto))))
  return {
    formularios,
    personas: [...personas.values()].map((p) => ({
      ...p,
      respuestas: p.respuestas.filter((r) => marcables.has(claveTexto(r.pregunta))),
    })),
  }
}
