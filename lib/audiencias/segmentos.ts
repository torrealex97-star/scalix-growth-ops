import type { SupabaseClient } from '@supabase/supabase-js'
import { ACTIVE_SALE_STATUSES } from '@/lib/analytics'
import { leerTodas } from '@/lib/supabase/paginate'

// SEGMENTOS DE AUDIENCIA (servidor): quién pertenece a cada lista hoy. Cada segmento devuelve el conjunto de
// contactos o un ERROR: una lectura incompleta (fallo o tope de filas) NO se trata como «lista vacía», porque
// entonces la sincronización daría de baja a toda la lista. Un hueco no es un cero.

export type SegmentoId = 'compradoras' | 'asistieron_sin_comprar' | 'leads_sin_agenda' | 'no_show_sin_recuperar'

export const SEGMENTOS: Record<SegmentoId, { etiqueta: string; descripcion: string; uso: string }> = {
  compradoras: {
    etiqueta: 'Compradoras',
    descripcion: 'Contactos con una venta activa (una reserva sin completar no cuenta).',
    uso: 'Excluirlas de captación y usarlas como semilla de públicos similares.',
  },
  asistieron_sin_comprar: {
    etiqueta: 'Asistieron y no compraron',
    descripcion: 'Asistieron a la llamada y no tienen ninguna venta activa.',
    uso: 'Retargeting de seguimiento.',
  },
  leads_sin_agenda: {
    etiqueta: 'Leads sin agenda',
    descripcion: 'Enviaron el formulario en los últimos 60 días y nunca reservaron llamada.',
    uso: 'Retargeting para que reserven.',
  },
  no_show_sin_recuperar: {
    etiqueta: 'No-show sin recuperar',
    descripcion: 'No asistieron en los últimos 60 días y no han asistido después ni han comprado.',
    uso: 'Retargeting para reagendar.',
  },
}
export const SEGMENTOS_LISTA = Object.keys(SEGMENTOS) as SegmentoId[]

export function esSegmento(v: unknown): v is SegmentoId {
  return typeof v === 'string' && (SEGMENTOS_LISTA as string[]).includes(v)
}

const VENTANA_DIAS = 60
const ES_PRUEBA = /^x{3,}$/i

export type LecturaSegmento = { ok: true; contactos: Set<string> } | { ok: false; error: string }
export type LecturaSegmentos = Record<SegmentoId, LecturaSegmento>

type Fila = Record<string, unknown>

async function leer(
  etiqueta: string,
  consulta: PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>
): Promise<{ ok: true; filas: Fila[] } | { ok: false; error: string }> {
  const { data, error } = await consulta
  if (error) return { ok: false, error: `${etiqueta}: ${error.message}` }
  const filas = data ?? []
  return { ok: true, filas }
}

export async function leerSegmentos(
  sb: SupabaseClient,
  tenantId: string,
  ahora = new Date()
): Promise<LecturaSegmentos> {
  const desde = new Date(ahora.getTime() - VENTANA_DIAS * 86_400_000).toISOString()
  const [ventas, citas, leads, atribs] = await Promise.all([
    leer(
      'ventas',
      leerTodas(() =>
        sb
          .from('sales')
          .select('contact_id, status, reservation_completed_at, payment_plans(method)')
          .eq('tenant_id', tenantId)
          .in('status', ACTIVE_SALE_STATUSES)
          .not('contact_id', 'is', null)
          .order('id')
      ) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>
    ),
    leer(
      'citas',
      leerTodas(() =>
        sb
          .from('appointments')
          .select('contact_id, status, appointment_datetime, created_at')
          .eq('tenant_id', tenantId)
          .not('contact_id', 'is', null)
          .order('id')
      ) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>
    ),
    leer(
      'formularios',
      leerTodas(() =>
        sb
          .from('canonical_events')
          .select('contact_id')
          .eq('tenant_id', tenantId)
          .eq('event_name', 'typeform.formulario.enviado')
          .not('contact_id', 'is', null)
          .gte('occurred_at', desde)
          .order('id')
      ) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>
    ),
    leer(
      'atribuciones de prueba',
      leerTodas(() =>
        sb
          .from('contact_attributions')
          .select('contact_id, utm_source, last_utm_source, first_utm_source')
          .eq('tenant_id', tenantId)
          .order('id')
      ) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>
    ),
  ])

  const fallo = (e: string): LecturaSegmento => ({ ok: false, error: e })
  const prueba = new Set<string>()
  if (atribs.ok) {
    for (const a of atribs.filas) {
      const fuentes = [a.utm_source, a.last_utm_source, a.first_utm_source].map((x) => String(x ?? '').trim())
      if (fuentes.some((f) => ES_PRUEBA.test(f))) prueba.add(String(a.contact_id))
    }
  }
  const sinPruebas = (s: Set<string>) => new Set([...s].filter((id) => !prueba.has(id)))

  const compradoras = new Set<string>()
  if (ventas.ok) {
    for (const v of ventas.filas) {
      const plan = v.payment_plans as { method?: string } | { method?: string }[] | null
      const metodo = Array.isArray(plan) ? plan[0]?.method : plan?.method
      if (metodo === 'reserva' && !v.reservation_completed_at) continue // reservar no es comprar
      compradoras.add(String(v.contact_id))
    }
  }

  // Sin la lista de pruebas no se puede garantizar que no se suban contactos de prueba: ningún segmento es fiable.
  if (!atribs.ok) {
    const e = fallo(atribs.error)
    return { compradoras: e, asistieron_sin_comprar: e, leads_sin_agenda: e, no_show_sin_recuperar: e }
  }

  const salida = {} as LecturaSegmentos
  salida.compradoras = ventas.ok ? { ok: true, contactos: sinPruebas(compradoras) } : fallo(ventas.error)

  if (citas.ok && ventas.ok) {
    const asistieron = new Set<string>()
    const noShowReciente = new Set<string>()
    const conCitaViva = new Set<string>()
    const asistioDespues = new Map<string, number>()
    for (const c of citas.filas) {
      const id = String(c.contact_id)
      const estado = String(c.status ?? '')
      const cuando = Date.parse(String(c.appointment_datetime))
      if (!estado.startsWith('cancelled')) conCitaViva.add(id)
      if (estado === 'show') {
        asistieron.add(id)
        asistioDespues.set(id, Math.max(asistioDespues.get(id) ?? 0, cuando))
      }
    }
    for (const c of citas.filas) {
      const id = String(c.contact_id)
      const cuando = Date.parse(String(c.appointment_datetime))
      if (
        String(c.status ?? '') === 'no_show' &&
        cuando >= Date.parse(desde) &&
        (asistioDespues.get(id) ?? 0) <= cuando
      ) {
        noShowReciente.add(id)
      }
    }
    salida.asistieron_sin_comprar = {
      ok: true,
      contactos: sinPruebas(new Set([...asistieron].filter((id) => !compradoras.has(id)))),
    }
    salida.no_show_sin_recuperar = {
      ok: true,
      contactos: sinPruebas(new Set([...noShowReciente].filter((id) => !compradoras.has(id)))),
    }
    if (leads.ok) {
      const conLead = new Set(leads.filas.map((l) => String(l.contact_id)))
      salida.leads_sin_agenda = {
        ok: true,
        contactos: sinPruebas(new Set([...conLead].filter((id) => !conCitaViva.has(id) && !compradoras.has(id)))),
      }
    } else salida.leads_sin_agenda = fallo(leads.error)
  } else {
    const e = fallo(!citas.ok ? citas.error : !ventas.ok ? ventas.error : 'lectura incompleta')
    salida.asistieron_sin_comprar = e
    salida.no_show_sin_recuperar = e
    salida.leads_sin_agenda = e
  }
  return salida
}
