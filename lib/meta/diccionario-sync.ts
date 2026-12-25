import type { SupabaseClient } from '@supabase/supabase-js'
import { inferirClase, type FilaEntidad, type NivelEntidad } from '@/lib/meta/diccionario'
import { leerTodas } from '@/lib/supabase/paginate'

// ESCRITURA DEL DICCIONARIO (servidor): cada sync declara QUÉ columnas son suyas por nivel. Una fila nueva se
// proyecta exactamente a esas columnas (null explícito si no hay dato): así un sync que no conoce, por ejemplo,
// el estado de una campaña no lo pisa con null, y `alias_manual`, `primera_vez` y la clase elegida a mano
// quedan intactos porque nunca van en el payload. El historial de nombres lo escribe el trigger de la BD.

export type ColumnasPropias = Partial<Record<NivelEntidad, string[]>>

/** Columnas que escribe el sync de anuncios, por nivel (todas las filas llevan además las comunes). */
export const PROPIAS_SYNC_ANUNCIOS: ColumnasPropias = {
  campana: ['cuenta_id', 'objetivo'],
  conjunto: ['cuenta_id', 'campana_external_id'],
  creativo: ['cuenta_id', 'url_tags', 'destino_url', 'tracking_ok'],
  anuncio: [
    'cuenta_id',
    'campana_external_id',
    'conjunto_external_id',
    'creativo_external_id',
    'estado',
    'estado_efectivo',
    'url_tags',
    'destino_url',
    'tracking_ok',
  ],
  pagina: ['cuenta_id'],
}

/** Columnas que escribe el sync de campañas (estado y objetivo vienen de la propia campaña). */
export const PROPIAS_SYNC_CAMPANAS: ColumnasPropias = {
  campana: ['cuenta_id', 'objetivo', 'estado'],
}

const COMUNES = ['tenant_id', 'nivel', 'external_id', 'nombre', 'ultima_vez']
const CHUNK = 300

export type ResultadoRegistro = { escritas: number; fallos: string[] }

export async function registrarEntidades(
  sb: SupabaseClient,
  tenantId: string,
  filas: FilaEntidad[],
  propias: ColumnasPropias
): Promise<ResultadoRegistro> {
  const fallos: string[] = []
  if (filas.length === 0) return { escritas: 0, fallos }

  // Clase elegida a mano: nunca se pisa. Si no se puede leer, no se escribe la clase (mejor sin inferir que
  // deshacer una decisión de una persona).
  let manuales: Set<string> | null = new Set()
  if (filas.some((f) => f.nivel === 'campana')) {
    const { data, error } = await leerTodas(() =>
      sb
        .from('meta_entidades')
        .select('external_id')
        .eq('tenant_id', tenantId)
        .eq('nivel', 'campana')
        .eq('clase_origen', 'manual')
        .order('id')
    )
    if (error) {
      fallos.push(`No se pudo leer la clase manual de las campañas (no se infiere ninguna): ${error.message}`)
      manuales = null
    } else {
      manuales = new Set((data ?? []).map((r) => String(r.external_id)))
    }
  }

  const grupos = new Map<string, Record<string, unknown>[]>()
  for (const f of filas) {
    const conClase = f.nivel === 'campana' && manuales !== null && !manuales.has(f.external_id)
    const columnas = [...COMUNES, ...(propias[f.nivel] ?? []), ...(conClase ? ['clase', 'clase_origen'] : [])]
    const origen: Record<string, unknown> = {
      ...f,
      tenant_id: tenantId,
      clase: conClase ? inferirClase(f.objetivo, f.nombre) : undefined,
      clase_origen: conClase ? 'inferida' : undefined,
    }
    const fila: Record<string, unknown> = {}
    for (const c of columnas) fila[c] = origen[c] === undefined ? null : origen[c]
    const clave = `${f.nivel}|${columnas.join(',')}`
    const lote = grupos.get(clave) ?? []
    lote.push(fila)
    grupos.set(clave, lote)
  }

  let escritas = 0
  for (const [clave, lote] of grupos) {
    for (let i = 0; i < lote.length; i += CHUNK) {
      const trozo = lote.slice(i, i + CHUNK)
      const { error } = await sb.from('meta_entidades').upsert(trozo, { onConflict: 'tenant_id,nivel,external_id' })
      if (error) fallos.push(`Diccionario de ${clave.split('|')[0]}: ${error.message}`)
      else escritas += trozo.length
    }
  }
  return { escritas, fallos }
}
