// GASTOS POR REVISAR QUE EL FILTRO DE PERIODO ESCONDE.
//
// La pantalla de Gastos filtra por `expense_date`. La factura de un colaborador se fecha en su MES DE PAGO
// (lo generado en un mes se paga el siguiente, ver lib/commissions/invoice-expense.ts), así que la factura
// del mes en curso nace con fecha del mes que viene: llegaba a Gastos con «Revisar»… en un mes que nadie
// estaba mirando. La bandeja de revisión no puede depender de la fecha contable: lo pendiente de revisar no
// se lista dentro de la tabla del periodo (su fecha pertenece a otro rango), pero el aviso de la pantalla dice
// cuántos quedan fuera para que no se pierdan, y nunca suman en los totales del periodo.

import { inPeriod, type PeriodRange } from '@/lib/filters/period'

type GastoRevisable = { needs_review?: boolean | null; expense_date: string }

/** Gastos con revisión pendiente cuya fecha queda FUERA del periodo elegido (los de dentro ya se ven). */
export function porRevisarFueraDelPeriodo<T extends GastoRevisable>(items: T[], rango: PeriodRange): T[] {
  return items.filter((e) => e.needs_review === true && !inPeriod(e.expense_date, rango))
}

export type RangoDias = { from: string; to: string }

/**
 * Rango de días (YYYY-MM-DD) que CONTIENE esas facturas, de la más antigua a la más reciente, para que el
 * aviso pueda ofrecer «verlas» en un clic: es el extremo de sus propias fechas, no un rango inventado.
 * Devuelve null si no hay nada que contener (sin fechas válidas no se pinta ningún botón).
 */
export function rangoQueContiene<T extends { expense_date?: string | null }>(items: T[]): RangoDias | null {
  let from: string | null = null
  let to: string | null = null
  for (const item of items) {
    const dia = String(item.expense_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) continue
    if (from === null || dia < from) from = dia
    if (to === null || dia > to) to = dia
  }
  return from !== null && to !== null ? { from, to } : null
}
