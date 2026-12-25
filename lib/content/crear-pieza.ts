import { createClient } from '@/lib/supabase/client'

/** Crea en Contenido la idea que nace de un gancho o de un título ya elegido. Lanza si la base de datos la rechaza. */
export async function crearPieza(p: {
  tenantId: string
  sesion: { userId: string; rol: string | null } | null
  titulo: string
  tipo: string
  guion?: string | null
  notas?: string | null
}): Promise<string> {
  const { data, error } = await createClient()
    .from('content_items')
    .insert({
      tenant_id: p.tenantId,
      title: p.titulo.trim().slice(0, 200),
      content_type: p.tipo,
      status: 'idea',
      script: p.guion || null,
      notes: p.notas || null,
      created_by: p.sesion?.userId ?? null,
      // El editor solo puede crear piezas a su nombre.
      assigned_to: p.sesion?.rol === 'editor' ? p.sesion.userId : null,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(error?.message || 'La pieza no se guardó')
  return data.id as string
}
