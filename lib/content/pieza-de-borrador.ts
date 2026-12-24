import type { SupabaseClient } from '@supabase/supabase-js'
import { claveReferencia, tituloDeGuion } from '@/lib/content/piezas'

export type BorradorAprobado = {
  source_permalink: string | null
  caption: string | null
  transcript: string | null
  adapted_script: string | null
  testimonio_id: string | null
}

const PAGINA = 1000

async function piezaConReferencia(sb: SupabaseClient, tenantId: string, clave: string): Promise<string | null> {
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await sb
      .from('content_items')
      .select('id, reference_reel_url')
      .eq('tenant_id', tenantId)
      .not('reference_reel_url', 'is', null)
      .order('id')
      .range(desde, desde + PAGINA - 1)
    if (error) throw new Error(`No se pudo comprobar si la pieza ya existe: ${error.message}`)
    const igual = data?.find((p) => claveReferencia(p.reference_reel_url) === clave)
    if (igual) return igual.id
    if (!data || data.length < PAGINA) return null
  }
}

/**
 * Crea en Contenido la pieza de un borrador aprobado, o devuelve la que ya usa esa referencia. `sb` es service_role:
 * todas las consultas van acotadas a la subcuenta.
 */
export async function asegurarPiezaDeBorrador(
  sb: SupabaseClient,
  borrador: BorradorAprobado,
  autor: { tenantId: string; userId: string; rol: string | null }
): Promise<{ id: string; creada: boolean }> {
  const clave = claveReferencia(borrador.source_permalink)
  const existente = clave ? await piezaConReferencia(sb, autor.tenantId, clave) : null
  if (existente) return { id: existente, creada: false }

  const guion = borrador.adapted_script?.trim() || null
  const { data, error } = await sb
    .from('content_items')
    .insert({
      tenant_id: autor.tenantId,
      title: tituloDeGuion(guion, borrador.caption),
      content_type: 'reel',
      status: guion ? 'guionizado' : 'idea',
      script: guion,
      reference_reel_url: borrador.source_permalink,
      reference_transcript: borrador.transcript,
      testimonio_id: borrador.testimonio_id,
      created_by: autor.userId,
      // El editor solo ve las piezas a su nombre; sin esto no encontraría la que acaba de crear.
      assigned_to: autor.rol === 'editor' ? autor.userId : null,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(`No se pudo crear la pieza en Contenido: ${error?.message || 'sin respuesta'}`)
  return { id: data.id, creada: true }
}
