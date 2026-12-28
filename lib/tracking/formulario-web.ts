// Une la respuesta de un formulario con la visita web y el vídeo de la misma persona, a partir de los campos ocultos
// que rellena el pixel (`gop_id`, `gop_vsl`, `gop_page`). Best-effort: la respuesta ya está guardada.

import type { SupabaseClient } from '@supabase/supabase-js'
import { aplicarVinculo } from './identity-apply'

export type DatosFormularioWeb = {
  token: string
  email: string | null
  telefono: string | null
  contactId: string
  ocurridoEn: string
}

/** Solo dominio y ruta: nada de query ni hash, que pueden llevar datos personales. */
export function paginaLimpia(valor: string | undefined): string | null {
  if (!valor) return null
  try {
    const u = new URL(valor)
    return u.protocol === 'https:' || u.protocol === 'http:' ? `${u.origin}${u.pathname}`.slice(0, 500) : null
  } catch {
    return null
  }
}

const idValido = (v: string | undefined) => (v && /^[A-Za-z0-9_-]{8,128}$/.test(v) ? v : null)

export async function enlazarFormularioWeb(
  sb: SupabaseClient,
  tenantId: string,
  ocultos: Record<string, string>,
  d: DatosFormularioWeb,
  /** De dónde llega el envío. `null` = no es un formulario (una reserva): solo se une la visita. */
  fuente: string | null = 'typeform'
): Promise<void> {
  try {
    const anon = idValido(ocultos.gop_id)
    let visorDeLaVisita: string | null = null
    if (anon) {
      const { data } = await sb
        .from('analytics_visitors')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('anonymous_id', anon)
        .maybeSingle()
      let visitorId = (data as { id: string } | null)?.id
      if (!visitorId) {
        // El reproductor de vídeo también rellena ese campo, con SU id: se busca en qué navegador se vio.
        const { data: visto } = await sb
          .from('canonical_events')
          .select('visitor_id')
          .eq('tenant_id', tenantId)
          .eq('event_name', 'vsl_viewer')
          .eq('properties->>vsl', anon)
          .not('visitor_id', 'is', null)
          .limit(1)
          .maybeSingle()
        visitorId = (visto as { visitor_id: string } | null)?.visitor_id
      }
      if (visitorId) {
        if (!idValido(ocultos.gop_vsl)) {
          const { data: visor } = await sb
            .from('canonical_events')
            .select('properties')
            .eq('tenant_id', tenantId)
            .eq('visitor_id', visitorId)
            .eq('event_name', 'vsl_viewer')
            .order('occurred_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          const v = (visor as { properties: { vsl?: unknown } | null } | null)?.properties?.vsl
          visorDeLaVisita = typeof v === 'string' ? v : null
        }
        await aplicarVinculo({
          sb,
          tenantId,
          visitorId,
          canonicalEventId: null,
          email: d.email,
          phone: d.telefono,
        })
        if (fuente) {
          const { error } = await sb.from('canonical_events').upsert(
            {
              tenant_id: tenantId,
              source: fuente,
              source_event_id: `${d.token}:web`,
              event_id: `${d.token}:web`,
              idempotency_key: `${d.token}:web`,
              event_name: 'form_submit',
              occurred_at: d.ocurridoEn,
              visitor_id: visitorId,
              contact_id: d.contactId,
              properties: { url: paginaLimpia(ocultos.gop_page) },
              processing_status: 'processed',
            },
            { onConflict: 'tenant_id,source,source_event_id', ignoreDuplicates: true }
          )
          if (error) console.warn('[formulario-web] no se pudo anotar el envío:', error.message)
        }
      }
    }

    const vsl = idValido(ocultos.gop_vsl) ?? idValido(visorDeLaVisita ?? undefined)
    if (vsl && d.email) {
      // Carga diferida: la conexión SQL del vídeo solo se abre cuando la respuesta trae un visor.
      const { enlazarSesionesDeVideo } = await import('@/lib/vsl/enlazar')
      await enlazarSesionesDeVideo(tenantId, vsl, d.email)
    }
  } catch (e) {
    console.warn('[formulario-web] no se pudo enlazar:', e instanceof Error ? e.message : e)
  }
}
