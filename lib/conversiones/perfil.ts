import type { SupabaseClient } from '@supabase/supabase-js'
import { evaluarCualificacion, type RespuestaFormulario, type Veredicto } from '@/lib/metrics/cualificacion'
import { leerTodas } from '@/lib/supabase/paginate'
import type { EventoInterno } from './catalogo'

// DE QUIÉN SE AVISA A LAS PLATAFORMAS. Una plataforma busca a más personas como las que se le cuentan: avisar de
// leads no cualificados es pedirle más leads no cualificados. Por eso, por defecto, solo se avisa de las cualificadas.
//
// La regla es la de las métricas (`evaluarCualificacion`), no otra. El closer solo puede RESTAR a quien el formulario
// aprobó, o decidir donde el formulario no preguntó. Un hueco no es un sí: sin dato no se avisa.
// La VENTA no pasa por aquí: quien paga es justo a quien se busca.

export type AjustesEnvio = { soloCualificados: boolean; apagados: ReadonlySet<EventoInterno> }

/** ¿Encaja esta persona? Cualquier «no» manda sobre un «sí». */
export function juzgarPersona(formulario: Veredicto, closer: Veredicto): Veredicto {
  if (formulario === false || closer === false) return false
  return formulario === true || closer === true ? true : null
}

/** Lo que el closer dejó ESCRITO. Una oferta supuesta (llamada sin marcar) no cuenta como «encaja». */
export function juicioCloser(cita: { offered?: boolean | null; result?: string | null }): Veredicto {
  if (cita.result === 'no_cualificado') return false
  return typeof cita.offered === 'boolean' ? cita.offered : null
}

/** Motivo por el que un hecho no se envía según los ajustes, o null si puede salir. */
export function motivoNoEnviar(evento: EventoInterno, veredicto: Veredicto, a: AjustesEnvio): string | null {
  if (a.apagados.has(evento)) return 'paso_apagado'
  if (evento === 'venta') return null
  // «lead» es cualquiera que deja sus datos: con el filtro puesto, el aviso que sale es el de lead cualificado.
  if (evento === 'lead' && a.soloCualificados) return 'solo_cualificados'
  if (evento !== 'lead_cualificado' && !a.soloCualificados) return null
  if (veredicto === true) return null
  return veredicto === false ? 'no_cualificado' : 'sin_dato_de_cualificacion'
}

function aRespuestas(v: unknown): RespuestaFormulario[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x) => {
    const r = (x ?? {}) as { q?: unknown; a?: unknown }
    return typeof r.q === 'string' && r.a != null ? [{ pregunta: r.q, respuesta: String(r.a) }] : []
  })
}

/** Veredicto de cada contacto. `null` = no se ha podido leer (quien llama no debe enviar nada). */
export async function leerVeredictos(
  sb: SupabaseClient,
  tenantId: string,
  ids: readonly string[]
): Promise<Map<string, Veredicto> | null> {
  const salida = new Map<string, Veredicto>()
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
    const closer = new Map<string, Veredicto>()
    // En orden: manda la última llamada juzgada.
    for (const c of citas.data ?? []) closer.set(String(c.contact_id), juicioCloser(c))
    for (const c of contactos.data ?? []) {
      const id = String(c.id)
      salida.set(id, juzgarPersona(evaluarCualificacion(aRespuestas(c.respuestas)).cualificada, closer.get(id) ?? null))
    }
  }
  return salida
}

export type RecuentoPerfil = { total: number; si: number; no: number; sinDato: number }

/** Cuántas personas de los últimos 30 días pasarían el filtro. Se pide solo al abrir el panel. */
export async function contarPerfil(
  sb: SupabaseClient,
  tenantId: string,
  ahora = new Date()
): Promise<RecuentoPerfil | null> {
  const leads = await leerTodas(() =>
    sb
      .from('canonical_events')
      .select('contact_id')
      .eq('tenant_id', tenantId)
      .eq('event_name', 'typeform.formulario.enviado')
      .not('contact_id', 'is', null)
      .gte('occurred_at', new Date(ahora.getTime() - 30 * 86_400_000).toISOString())
      .order('id')
  )
  if (leads.error) return null
  const ids = [...new Set((leads.data ?? []).map((l) => String(l.contact_id)))]
  const v = await leerVeredictos(sb, tenantId, ids)
  if (!v) return null
  const n = (x: Veredicto) => ids.filter((id) => (v.get(id) ?? null) === x).length
  return { total: ids.length, si: n(true), no: n(false), sinDato: n(null) }
}
