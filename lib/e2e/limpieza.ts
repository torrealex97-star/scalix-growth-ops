/**
 * Limpieza FK-safe del tenant QA de E2E (qa-e2e).
 *
 * Borra TODA la actividad transaccional de la subcuenta: las ventas de prueba no se
 * acumulan corrida tras corrida en las métricas del tenant. El orden de borrado respeta
 * las FK reales hacia `sales` (mismas restricciones que `sales/delete`, pero aquí borramos
 * también contratos/eventos/drops porque TODO el contenido del tenant QA es sintético).
 *
 *   contacts/leads/appointments/products/payment_plans/users → NO se tocan (fixtures que
 *   reutilizan los specs: borrarlos los recrearía en el siguiente setup, sin ganancia).
 *
 * Tablas con FK hacia sales (migraciones 10090000/10110000/11100000):
 *   document_verifications, payment_follow_ups, sale_expected_installments  (CASCADE al borrar venta)
 *   canonical_events                                                        (SET NULL al borrar venta)
 *   collections, commissions, refunds, contracts, csm_events, drops          (RESTRICT: bloquean)
 *   campaign_ads                                                             (FK opcional, por si acaso)
 *   student_journey_progress                                                 (CASCADE al borrar venta)
 *   sales.origin_sale_id, sales.converted_from_reservation_id                (autorreferencia)
 *
 * Módulo puro: recibe el cliente; el global-teardown lo llama con service-role y CI sin
 * BD solo ejecuta su test (que tampoco necesita red).
 */
import type { SupabaseClient } from '@supabase/supabase-js'

/** Orden de borrado: hijos → padres. Mantener en sync con las FK de las migraciones. */
export const ORDEN_BORRADO = [
  'document_verifications',
  'payment_follow_ups',
  'sale_expected_installments',
  'commissions',
  'refunds',
  'collections',
  // Outbox de accesos P8 (20261227130000): FK hacia contracts, sales y contacts. Va antes de
  // todos ellos para no depender del SET NULL.
  'student_access_outbox',
  'contracts',
  'csm_events',
  'drops',
  'campaign_ads',
  'canonical_events',
  // Journey del alumno: una fila de progreso por venta (20261207120000). Va antes de `sales` para que
  // el borrado no dependa solo del CASCADE y el recuento de la limpieza cuadre.
  'student_journey_progress',
  // Formación del alumno (20261222180000): FK hacia sales; sus recursos, hitos y contactos caen por
  // CASCADE al borrar la formación. Va antes de `sales` para no depender solo del CASCADE.
  'student_formations',
  // Referidos del alumno (20261222230000): FK hacia sales (ON DELETE SET NULL). Va antes de
  // `sales` para que el borrado no dependa solo del SET NULL y el recuento cuadre.
  'student_referrals',
  // Altas de tests/e2e/altas-subcuenta.spec.mjs. No dependen de `sales`: van antes solo porque `sales`
  // cierra la lista. Ningún fixture las usa.
  'content_items',
  'contact_notes',
  'targets',
  'saved_dashboard_views',
  'sales',
] as const

export type ResultadoLimpieza = { tabla: string; filas: number | null; error?: string }

/** Borra una tabla escopada por tenant y devuelve el nº de filas eliminadas (null si falla). */
async function borrarTabla(
  sb: SupabaseClient,
  tabla: string,
  tenantId: string,
  errores: string[]
): Promise<number | null> {
  // `count: 'exact'` en el delete devuelve el nº de filas borradas (sin el cast a `any` que hacía
  // falta cuando el recuento se pedía con un select posterior).
  const { count, error } = await sb.from(tabla).delete({ count: 'exact' }).eq('tenant_id', tenantId)
  if (error) {
    errores.push(`${tabla}: ${error.message}`)
    return null
  }
  return count ?? 0
}

/**
 * Limpia la actividad transaccional de un tenant. Idempotente: re-ejecutar sobre un tenant
 * limpio borra 0 filas y devuelve ok=true.
 */
export async function limpiarActividadTenant(
  sb: SupabaseClient,
  tenantId: string
): Promise<{ ok: boolean; total: number; resultados: ResultadoLimpieza[] }> {
  const errores: string[] = []
  const resultados: ResultadoLimpieza[] = []

  // Los contratos firmados guardan su PDF en Storage (bucket `contratos`, ruta
  // `{contractId}.pdf`): purgar los objetos antes de que el bucle borre las filas evita
  // huérfanos en el bucket corrida tras corrida (solo las filas ya limpiadas).
  {
    const { data: contratos } = await sb.from('contracts').select('id, signed_pdf_url').eq('tenant_id', tenantId)
    const paths = (contratos ?? [])
      .map((c) => c.signed_pdf_url)
      .filter((p): p is string => typeof p === 'string' && p.length > 0)
    if (paths.length) {
      const { error } = await sb.storage.from('contratos').remove(paths)
      if (error) {
        errores.push(`storage/contratos: ${error.message}`)
        // null = no se sabe cuántos objetos quedaron sin purgar (misma semántica que
        // un fallo de borrado en tabla).
        resultados.push({ tabla: 'storage/contratos', filas: null, error: error.message })
      } else {
        resultados.push({ tabla: 'storage/contratos', filas: paths.length })
      }
    }
  }

  for (const tabla of ORDEN_BORRADO) {
    const filas = await borrarTabla(sb, tabla, tenantId, errores)
    resultados.push({ tabla, filas, ...(filas === null ? { error: errores[errores.length - 1] } : {}) })
  }

  // Sin acta en audit_logs: la limpieza E2E es mantenimiento de QA, no actividad de
  // negocio, y su corrida diaria escribía 1 fila de ruido cada vez en producción
  // (medido 24-oct: 753 filas entity_type='e2e_cleanup' desde el 28-sep).
  // El resultado completo viaja de vuelta al arnés (ok/resultados), que es el
  // consumidor legítimo de este fallo; si algo falla la suite ya lo marca.

  return {
    ok: errores.length === 0,
    total: resultados.reduce((s, r) => s + (r.filas ?? 0), 0),
    resultados,
  }
}
