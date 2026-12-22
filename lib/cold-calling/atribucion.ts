import type { SupabaseClient } from '@supabase/supabase-js'
import { ErrorColdCalling, esUuid } from './policy'

// CC-4 — Atribución tardía de una venta a un lanzamiento.
//
// Solo cambia el informe del lanzamiento: la venta conserva su fecha, su importe y su comisión.
// La escritura va por una RPC transaccional que valida y audita; aquí solo se comprueban los datos
// y se traducen los fallos a mensajes para el panel.

export const MAX_MOTIVO_ATRIBUCION = 2000
const MOTIVO_OBLIGATORIO = 'Escribe el motivo de la reatribución'

/** Devuelve el motivo limpio o lanza un error de validación. */
export function validarMotivoAtribucion(motivo: unknown): string {
  if (typeof motivo !== 'string') throw new ErrorColdCalling(MOTIVO_OBLIGATORIO)
  const limpio = motivo.trim()
  if (!limpio) throw new ErrorColdCalling(MOTIVO_OBLIGATORIO)
  if (limpio.length > MAX_MOTIVO_ATRIBUCION) {
    throw new ErrorColdCalling(`El motivo no puede superar ${MAX_MOTIVO_ATRIBUCION} caracteres`)
  }
  return limpio
}

/** Lanzamiento al que cuenta una venta en el informe: el atribuido o, si no hay, el de origen. */
export function lanzamientoEfectivoVenta(v: { launchId: string; attributedLaunchId?: string | null }): string {
  return v.attributedLaunchId ?? v.launchId
}

type FilaVentaAtribucion = {
  id: string
  contact_id: string
  status: string
  attributed_launch_id: string | null
}

type FilaLanzamientoActivo = {
  id: string
  fecha: string
  created_at: string | null
}

export async function atribuirVentaLanzamiento(
  sb: SupabaseClient,
  tenantId: string,
  args: { saleId: unknown; launchId: unknown; motivo: unknown; actorId: string }
): Promise<{ saleId: string; launchId: string }> {
  if (!esUuid(args.saleId) || !esUuid(args.launchId) || !esUuid(args.actorId)) {
    throw new ErrorColdCalling('Indica una venta y un lanzamiento válidos')
  }
  const motivo = validarMotivoAtribucion(args.motivo)

  const [ventaRes, activosRes] = await Promise.all([
    sb
      .from('sales')
      .select('id, contact_id, status, attributed_launch_id')
      .eq('tenant_id', tenantId)
      .eq('id', args.saleId)
      .maybeSingle(),
    sb
      .from('launches')
      .select('id, fecha, created_at')
      .eq('tenant_id', tenantId)
      .not('opened_at', 'is', null)
      .is('closed_at', null)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false }),
  ])
  if (ventaRes.error) throw new Error(`No se pudo leer la venta: ${ventaRes.error.message}`)
  if (activosRes.error) throw new Error(`No se pudo leer el lanzamiento activo: ${activosRes.error.message}`)

  const venta = ventaRes.data as FilaVentaAtribucion | null
  if (!venta || venta.status !== 'active') {
    throw new ErrorColdCalling('Venta activa no encontrada', 404)
  }

  const activo = ((activosRes.data ?? []) as FilaLanzamientoActivo[])[0]
  if (!activo || activo.id !== args.launchId) {
    throw new ErrorColdCalling('Solo se puede atribuir al lanzamiento activo', 409)
  }

  const asignacionRes = await sb
    .from('cold_calling_assignments')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('contact_id', venta.contact_id)
    .limit(1)
  if (asignacionRes.error) {
    throw new Error(`No se pudo comprobar el origen de la venta: ${asignacionRes.error.message}`)
  }
  if (!asignacionRes.data || asignacionRes.data.length === 0) {
    throw new ErrorColdCalling('La venta no procede de cold calling', 403)
  }

  const { data, error } = await sb.rpc('atribuir_venta_lanzamiento', {
    p_tenant_id: tenantId,
    p_sale_id: args.saleId,
    p_launch_id: args.launchId,
    p_actor_id: args.actorId,
    p_motivo: motivo,
  })
  if (error) throw new Error(`No se pudo guardar la atribución de la venta: ${error.message}`)
  if (!data) {
    throw new ErrorColdCalling('La venta o el lanzamiento han cambiado. Actualiza e inténtalo de nuevo.', 409)
  }

  return { saleId: args.saleId, launchId: args.launchId }
}
