// GUARD DE PAGO: no se paga comisión de dinero que no está, ni de dinero cuya comisión ya se pagó.
//
// Lo aplican el cron de aprobación (`cron/reminders`) y la ruta manual de aprobar/liquidar
// (`commissions/batch`). Antes la ruta manual no comprobaba nada: una comisión de una venta cancelada
// se podía aprobar y liquidar a mano.
//   · venta_no_activa   → la venta ya no está activa (cancelada/reembolsada): el dinero no está.
//   · cobro_no_cobrado  → el cobro que la originó ya no está `collected` (revertido, disputa…).
//   · ya_pagada         → otra comisión idéntica (mismo cobro + persona + tipo) ya está LIQUIDADA.
// La retención por morosidad (`retencion-morosidad.ts`) es otra cosa y solo la aplica el cron: la
// aprobación manual es una decisión explícita del admin; estos tres motivos son hechos, no criterio.
import type { SupabaseClient } from '@supabase/supabase-js'

export type MotivoNoPagable = 'venta_no_activa' | 'cobro_no_cobrado' | 'ya_pagada'

export type ComisionAComprobar = {
  id: string
  sale_id: string
  collection_id: string | null
  user_id: string
  participant_type: string
}

// Ids por consulta: acota el tamaño del `.in()` (límite de URL de PostgREST).
const LOTE = 100

export function motivoNoPagable(c: {
  /** `null` = no se pudo leer la venta: no se da por pagable. */
  ventaStatus: string | null
  /** `null` = comisión sin cobro asociado (p. ej. la fija de una cold caller). */
  cobroStatus: string | null
  yaLiquidada: boolean
}): MotivoNoPagable | null {
  if (c.ventaStatus !== 'active') return 'venta_no_activa'
  if (c.cobroStatus !== null && c.cobroStatus !== 'collected') return 'cobro_no_cobrado'
  if (c.yaLiquidada) return 'ya_pagada'
  return null
}

function fallo(que: string, err: { message: string }): Error {
  // supabase-js no lanza: un fallo leído como «todo pagable» pagaría justo lo que hay que frenar.
  return new Error(`No se pudo leer ${que} para comprobar si la comisión es pagable: ${err.message}`)
}

const trozos = <T>(xs: T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += LOTE) out.push(xs.slice(i, i + LOTE))
  return out
}

/**
 * Comisiones (de `filas`) que NO deben aprobarse ni liquidarse, con su motivo. Las pagables no aparecen.
 * Todas las lecturas van por tenant, con proyección explícita, por lotes y con el error comprobado.
 */
export async function comisionesNoPagables(
  sb: SupabaseClient,
  tenantId: string,
  filas: ComisionAComprobar[]
): Promise<Map<string, MotivoNoPagable>> {
  const resultado = new Map<string, MotivoNoPagable>()
  if (filas.length === 0) return resultado

  const ventaStatus = new Map<string, string>()
  for (const lote of trozos([...new Set(filas.map((f) => f.sale_id))])) {
    const { data, error } = await sb.from('sales').select('id, status').eq('tenant_id', tenantId).in('id', lote)
    if (error) throw fallo('las ventas', error)
    for (const v of (data ?? []) as { id: string; status: string }[]) ventaStatus.set(v.id, v.status)
  }

  const idsCobro = [...new Set(filas.map((f) => f.collection_id).filter((x): x is string => !!x))]
  const cobroStatus = new Map<string, string>()
  const liquidadas: { id: string; collection_id: string; user_id: string; participant_type: string }[] = []
  for (const lote of trozos(idsCobro)) {
    const { data: cobros, error: cobrosErr } = await sb
      .from('collections')
      .select('id, status')
      .eq('tenant_id', tenantId)
      .in('id', lote)
    if (cobrosErr) throw fallo('los cobros', cobrosErr)
    for (const c of (cobros ?? []) as { id: string; status: string }[]) cobroStatus.set(c.id, c.status)

    const { data: pagadas, error: pagadasErr } = await sb
      .from('commissions')
      .select('id, collection_id, user_id, participant_type')
      .eq('tenant_id', tenantId)
      .eq('status', 'liquidated')
      .eq('direction', 'positive')
      .in('collection_id', lote)
    if (pagadasErr) throw fallo('las comisiones ya liquidadas', pagadasErr)
    liquidadas.push(...((pagadas ?? []) as typeof liquidadas))
  }

  for (const f of filas) {
    const yaLiquidada =
      !!f.collection_id &&
      liquidadas.some(
        (l) =>
          l.id !== f.id &&
          l.collection_id === f.collection_id &&
          l.user_id === f.user_id &&
          l.participant_type === f.participant_type
      )
    const motivo = motivoNoPagable({
      ventaStatus: ventaStatus.get(f.sale_id) ?? null,
      // Un cobro asociado que no se encuentra NO es «sin cobro»: no se da por cobrado.
      cobroStatus: f.collection_id ? (cobroStatus.get(f.collection_id) ?? 'desconocido') : null,
      yaLiquidada,
    })
    if (motivo) resultado.set(f.id, motivo)
  }
  return resultado
}
