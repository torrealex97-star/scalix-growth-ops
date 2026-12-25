import type { SupabaseClient } from '@supabase/supabase-js'
import { PREFIJO_REVISION, ventasCerradas } from '@/lib/payments/revision-cobro'
import { fetchAllRows } from '@/lib/supabase/paginate'

/**
 * Ventas de la subcuenta marcadas «No cobrar» o «Es baja» en Morosidad (MONEY D15): fuera de cualquier canal que
 * reclame. Lanza si no se puede leer: ante la duda no se manda una reclamación.
 */
export async function leerVentasCerradas(sb: SupabaseClient, tenantId: string): Promise<Set<string>> {
  const r = await fetchAllRows<{ sale_id: string; note: string; created_at: string }>(() =>
    sb
      .from('payment_follow_ups')
      .select('sale_id, note, created_at')
      .eq('tenant_id', tenantId)
      .like('note', `${PREFIJO_REVISION}%`)
      .order('created_at', { ascending: false })
      .order('id')
  )
  if (r.error) throw new Error(`No se pudieron leer las revisiones de impagos: ${r.error}`)
  return ventasCerradas(r.rows)
}
