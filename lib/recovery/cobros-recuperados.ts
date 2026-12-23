import { generateCommissionsForCollection, saleNeedsCommissionReview } from '@/lib/commissions/generate'
import type { Collection, Sale } from '@/lib/types/database'
import { restaurarAccesoCaso } from './acceso'
import {
  autoSourceComisionRecobro,
  importeComisionAgencia,
  porcentajeComisionAgencia,
  referenciaCobroRecobro,
} from './casos'
import type { cliente } from './servidor'

// RECOBRO — efectos de un caso marcado como «recuperado» (RC-5 del plan 2026-12).
//
// Al confirmar una agencia que un caso está recuperado se aplican, de forma idempotente:
//   1. COBRO: una fila en `collections` por el importe recuperado, con referencia única
//      `recobro:<caso>`. Solo si el importe es mayor que 0 y la moneda es EUR; si falta importe no
//      se inventa nada, se avisa. Se generan las comisiones canónicas del cobro (o queda en
//      revisión según `saleNeedsCommissionReview`, igual que cualquier otro cobro).
//   2. COMISIÓN DE AGENCIA: si la agencia tiene un porcentaje configurado (> 0), un gasto en
//      `expenses` (categoría «otros», subcategoría «recobro», pendiente de pago y en revisión) con
//      clave única `recobro:<subcuenta>:<caso>`. Sin porcentaje configurado no se crea gasto.
//   3. ACCESO: si el caso tenía el acceso pausado por recobro, se restaura con el flujo canónico
//      de GHL (solo con el interruptor `RECOBROS_PAUSA_ACCESO` encendido).
//
// Un fallo en un efecto no deshace los demás: se devuelve en `avisos` para que el usuario lo vea.
// Repetir la importación del mismo caso recuperado reintenta los efectos pendientes sin duplicar.

type Sb = ReturnType<typeof cliente>

export type EfectosRecuperado = {
  avisos: string[]
  cobroCreado: boolean
  gastoCreado: boolean
  accesoRestaurado: boolean
}

type AgenciaCaso = { nombre?: string | null; config?: Record<string, unknown> | null }

type CasoCobro = {
  id: string
  sale_id: string
  estado: string
  moneda: string | null
  importe_recuperado: number | string | null
  fecha_recuperado: string | null
  collection_id: string | null
  agency_expense_id: string | null
  access_paused_at: string | null
  access_restored_at: string | null
  recovery_agencies?: AgenciaCaso | AgenciaCaso[] | null
}

type PlanCobro = {
  cash_collection_ratio?: number | null
  fee_percent?: number | null
  method?: string | null
}

type VentaCobro = {
  id: string
  contact_id: string | null
  setter_id: string | null
  closer_id: string | null
  affiliate_id: string | null
  affiliate_commission_percent: number | null
  reservation_completed_at: string | null
  payment_plans?: PlanCobro | PlanCobro[] | null
}

function primero<T>(raw: unknown): T | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  return (v ?? null) as T | null
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

async function registrarEvento(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseId: string,
  tipo: string,
  detalle: string
): Promise<string | null> {
  const { error } = await sb.from('recovery_events').insert({
    tenant_id: tenantId,
    case_id: caseId,
    tipo,
    estado: 'recuperado',
    detalle: detalle.slice(0, 500),
    actor: userId,
  })
  return error ? error.message : null
}

export async function aplicarEfectosRecuperado(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  caseId: string
): Promise<EfectosRecuperado> {
  const salida: EfectosRecuperado = { avisos: [], cobroCreado: false, gastoCreado: false, accesoRestaurado: false }

  const { data: casoRaw, error: errCaso } = await sb
    .from('recovery_cases')
    .select(
      'id, sale_id, estado, moneda, importe_recuperado, fecha_recuperado, collection_id, agency_expense_id, access_paused_at, access_restored_at, recovery_agencies(nombre, config)'
    )
    .eq('id', caseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (errCaso) throw new Error(`No se pudo leer el caso recuperado: ${errCaso.message}`)
  const caso = casoRaw as CasoCobro | null
  if (!caso || caso.estado !== 'recuperado') return salida

  const agencia = primero<AgenciaCaso>(caso.recovery_agencies)
  const nombreAgencia = agencia?.nombre?.trim() || 'agencia de recobro'
  const moneda = String(caso.moneda ?? 'EUR')
  const hoy = new Date().toISOString().slice(0, 10)
  const fechaRecuperado =
    typeof caso.fecha_recuperado === 'string' && FECHA_ISO.test(caso.fecha_recuperado) ? caso.fecha_recuperado : hoy
  const importe = caso.importe_recuperado === null ? null : Number(caso.importe_recuperado)
  const importeValido = importe !== null && Number.isFinite(importe) && importe > 0

  // 1) Cobro canónico en `collections` (referencia única `recobro:<caso>`).
  if (!caso.collection_id) {
    if (moneda !== 'EUR') {
      salida.avisos.push(`Caso recuperado en ${moneda}: no se registró el cobro (la caja solo admite EUR).`)
    } else if (!importeValido) {
      salida.avisos.push('Caso recuperado sin importe recuperado: no se registró el cobro.')
    } else {
      const monto = importe as number
      const referencia = referenciaCobroRecobro(caseId)
      let collectionId: string | null = null
      let collectionCreada = false
      let venta: VentaCobro | null = null
      let plan: PlanCobro | null = null
      let needsReview = true
      let revisable = false

      const { data: previa, error: errPrevia } = await sb
        .from('collections')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('payment_reference', referencia)
        .neq('status', 'reversed')
        .limit(1)
        .maybeSingle()
      if (errPrevia) {
        salida.avisos.push(`No se pudo comprobar el cobro recuperado: ${errPrevia.message}`)
      } else if (previa) {
        collectionId = String(previa.id)
      } else {
        const { data: ventaRaw, error: errVenta } = await sb
          .from('sales')
          .select(
            'id, contact_id, setter_id, closer_id, affiliate_id, affiliate_commission_percent, reservation_completed_at, payment_plans(cash_collection_ratio, fee_percent, method)'
          )
          .eq('id', caso.sale_id)
          .eq('tenant_id', tenantId)
          .maybeSingle()
        if (errVenta || !ventaRaw) {
          salida.avisos.push(`No se pudo leer la venta del caso recuperado: ${errVenta?.message ?? 'no encontrada'}.`)
        } else {
          venta = ventaRaw as unknown as VentaCobro
          plan = primero<PlanCobro>(venta.payment_plans)
          const ratio = Number(plan?.cash_collection_ratio ?? 1)
          const feePct = Number(plan?.fee_percent ?? 0)
          try {
            needsReview = await saleNeedsCommissionReview(
              sb,
              tenantId,
              caso.sale_id,
              plan?.method,
              venta.reservation_completed_at
            )
            revisable = true
          } catch (e) {
            needsReview = true
            salida.avisos.push(
              `No se pudo evaluar la revisión de comisiones del cobro recuperado: ${e instanceof Error ? e.message : String(e)}`
            )
          }
          const ahora = new Date().toISOString()
          const cobradoEn = FECHA_ISO.test(fechaRecuperado) ? `${fechaRecuperado}T12:00:00.000Z` : ahora
          const insercion = {
            tenant_id: tenantId,
            sale_id: caso.sale_id,
            expected_installment_id: null,
            collected_at: cobradoEn,
            gross_amount: redondear(monto),
            commissionable_amount: redondear(monto * (Number.isFinite(ratio) ? ratio : 1)),
            processing_fee: redondear(monto * ((Number.isFinite(feePct) ? feePct : 0) / 100)),
            extra_fee: 0,
            is_confirmed: true,
            is_eligible_for_commission: !needsReview,
            eligible_at: needsReview ? null : ahora,
            needs_commission_review: needsReview,
            status: 'collected',
            payment_method: 'recobro',
            payment_provider: 'agencia',
            payment_reference: referencia,
            recovered: true,
            recovered_at: fechaRecuperado,
            notes: `Cobro recuperado por ${nombreAgencia} (caso ${caseId})`,
          }
          const { data: creada, error: errColl } = await sb.from('collections').insert(insercion).select('id').single()
          if (errColl?.code === '23505') {
            const { data: existente, error: errExistente } = await sb
              .from('collections')
              .select('id')
              .eq('tenant_id', tenantId)
              .eq('payment_reference', referencia)
              .neq('status', 'reversed')
              .limit(1)
              .maybeSingle()
            if (errExistente || !existente) {
              salida.avisos.push(
                `El cobro recuperado ya existía pero no se pudo enlazar: ${errExistente?.message ?? 'no encontrado'}.`
              )
            } else {
              collectionId = String(existente.id)
            }
          } else if (errColl || !creada) {
            salida.avisos.push(`No se pudo registrar el cobro recuperado: ${errColl?.message ?? 'sin fila creada'}.`)
          } else {
            collectionId = String(creada.id)
            collectionCreada = true
            const { error: errLink } = await sb
              .from('recovery_cases')
              .update({ collection_id: collectionId })
              .eq('id', caseId)
              .eq('tenant_id', tenantId)
            if (errLink) {
              salida.avisos.push(`Cobro creado, pero no se pudo enlazar al caso: ${errLink.message}.`)
            }
            const errEvento = await registrarEvento(
              sb,
              tenantId,
              userId,
              caseId,
              'cobro_recuperado',
              `Cobro de ${monto.toFixed(2)} € registrado (ref. ${referencia}).`
            )
            if (errEvento) salida.avisos.push(`Cobro creado, pero sin historial: ${errEvento}.`)
            salida.cobroCreado = true

            // Comisiones canónicas del cobro (mismas reglas que cualquier pago).
            if (venta && plan && revisable && !needsReview) {
              try {
                const coleccion = {
                  ...insercion,
                  id: collectionId,
                  created_at: ahora,
                  updated_at: ahora,
                } as unknown as Collection
                const generadas = await generateCommissionsForCollection(
                  sb,
                  tenantId,
                  coleccion,
                  venta as unknown as Sale
                )
                if (generadas === 0) {
                  salida.avisos.push('El cobro recuperado se registró sin comisiones generadas.')
                }
              } catch (e) {
                salida.avisos.push(
                  `Cobro recuperado creado, pero fallaron las comisiones: ${e instanceof Error ? e.message : String(e)}.`
                )
              }
            }
          }
        }
      }
      if (collectionId && !collectionCreada) {
        const { error: errLink } = await sb
          .from('recovery_cases')
          .update({ collection_id: collectionId })
          .eq('id', caseId)
          .eq('tenant_id', tenantId)
        if (errLink) salida.avisos.push(`No se pudo enlazar el cobro recuperado al caso: ${errLink.message}.`)
      }
    }
  }

  // 2) Comisión de la agencia como gasto en `expenses` (clave única `recobro:<subcuenta>:<caso>`).
  if (!caso.agency_expense_id) {
    const config = agencia?.config && typeof agencia.config === 'object' ? agencia.config : {}
    const pct = porcentajeComisionAgencia(config.comision_porcentaje)
    const base = importeValido ? (importe as number) : 0
    const importeGasto = importeComisionAgencia(base, pct)
    if (pct > 0 && importeGasto > 0) {
      const fechaGasto = FECHA_ISO.test(fechaRecuperado) ? fechaRecuperado : hoy
      const period = fechaGasto.slice(0, 7)
      const autoSource = autoSourceComisionRecobro(tenantId, caseId)
      let expenseId: string | null = null
      let gastoCreadoAhora = false
      const { data: previo, error: errPrevio } = await sb
        .from('expenses')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('auto_source', autoSource)
        .eq('period', period)
        .limit(1)
        .maybeSingle()
      if (errPrevio) {
        salida.avisos.push(`No se pudo comprobar la comisión de la agencia: ${errPrevio.message}.`)
      } else if (previo) {
        expenseId = String(previo.id)
      } else {
        const { data: creado, error: errGasto } = await sb
          .from('expenses')
          .insert({
            tenant_id: tenantId,
            concept: `Comisión de recobro — ${nombreAgencia}`,
            category: 'otros',
            subcategory: 'recobro',
            amount: importeGasto,
            expense_date: fechaGasto,
            status: 'pendiente',
            counterparty: nombreAgencia,
            notes: `Comisión ${pct}% sobre ${base.toFixed(2)} € recuperados · caso ${caseId}`,
            auto_source: autoSource,
            period,
            needs_review: true,
            created_by: userId,
          })
          .select('id')
          .single()
        if (errGasto?.code === '23505') {
          const { data: existente, error: errExistente } = await sb
            .from('expenses')
            .select('id')
            .eq('tenant_id', tenantId)
            .eq('auto_source', autoSource)
            .eq('period', period)
            .limit(1)
            .maybeSingle()
          if (errExistente || !existente) {
            salida.avisos.push(
              `La comisión de la agencia ya existía pero no se pudo enlazar: ${errExistente?.message ?? 'no encontrada'}.`
            )
          } else expenseId = String(existente.id)
        } else if (errGasto || !creado) {
          salida.avisos.push(
            `No se pudo registrar la comisión de la agencia en Gastos: ${errGasto?.message ?? 'sin fila creada'}.`
          )
        } else {
          expenseId = String(creado.id)
          gastoCreadoAhora = true
        }
      }
      if (expenseId) {
        const { error: errLink } = await sb
          .from('recovery_cases')
          .update({ agency_expense_id: expenseId })
          .eq('id', caseId)
          .eq('tenant_id', tenantId)
        if (errLink) salida.avisos.push(`Comisión registrada, pero no se pudo enlazar al caso: ${errLink.message}.`)
        if (gastoCreadoAhora) {
          const errEvento = await registrarEvento(
            sb,
            tenantId,
            userId,
            caseId,
            'gasto_comision',
            `Comisión de agencia ${pct}%: ${importeGasto.toFixed(2)} € en Gastos (pendiente de pago).`
          )
          if (errEvento) salida.avisos.push(`Comisión registrada, pero sin historial: ${errEvento}.`)
          salida.gastoCreado = true
        }
      }
    }
  }

  // 3) Restaurar el acceso si estaba pausado por recobro.
  if (caso.access_paused_at && !caso.access_restored_at) {
    try {
      const res = await restaurarAccesoCaso(sb, tenantId, userId, caseId)
      if (res.estado === 'restaurado') salida.accesoRestaurado = true
      else if (res.estado === 'error' && res.motivo) salida.avisos.push(res.motivo)
    } catch (e) {
      salida.avisos.push(`No se pudo restaurar el acceso al curso: ${e instanceof Error ? e.message : String(e)}.`)
    }
  }

  return salida
}
