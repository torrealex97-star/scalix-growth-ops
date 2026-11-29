import assert from 'node:assert/strict'
import test from 'node:test'

import { reconcileSaleCommissions, saleNeedsCommissionReview } from '../lib/commissions/generate.ts'

// ── UN HUECO NO ES UN CERO, TAMPOCO EN LA RECONCILIACIÓN DE COMISIONES ───────────────────────
//
// `reconcileSaleCommissions` borra y reconstruye las comisiones positivas no liquidadas de una
// venta. Sus tres lecturas descartaban `{ error }`:
//   · collections ilegible → se leía «la venta no tiene cobros» y el borrado se llevaba TODAS las
//     comisiones no liquidadas sin reconstruir ninguna (dinero prometido que desaparece).
//   · commissions ilegible → `liqKeys` vacío y se insertaban duplicados de comisiones YA PAGADAS.
//   · sales ilegible → se devolvía «nada que reconciliar» y la venta quedaba desalineada en silencio.
// Y `saleNeedsCommissionReview` (plan personalizado) leía «no hay cobro elegible» ante un fallo,
// generando la comisión al instante sin la revisión manual que exige el plan.

/** Cliente encadenable mínimo: cada tabla resuelve al resultado declarado y registra las mutaciones. */
function fakeSb(resultados) {
  const llamadas = []
  const sb = {
    from(tabla) {
      const res = resultados[tabla] ?? { data: [], error: null }
      const chain = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then') {
              const p = Promise.resolve(res)
              return p.then.bind(p)
            }
            return (...args) => {
              if (['insert', 'update', 'upsert', 'delete'].includes(prop)) llamadas.push(`${tabla}.${prop}`)
              return chain
            }
          },
        }
      )
      return chain
    },
  }
  return { sb, llamadas }
}

const venta = {
  id: 'sale-1',
  contact_id: null,
  setter_id: 'user-1',
  closer_id: 'user-2',
  affiliate_id: null,
  affiliate_commission_percent: null,
  appointment_id: null,
  payment_plan_id: null,
}

test('reconciliar: un error al leer los cobros NO borra las comisiones de la venta', async () => {
  const { sb, llamadas } = fakeSb({
    sales: { data: venta, error: null },
    collections: { data: null, error: { message: 'conexión perdida' } },
    commissions: {
      data: [
        {
          id: 'c1',
          collection_id: 'col-1',
          user_id: 'user-1',
          participant_type: 'setter',
          direction: 'positive',
          status: 'pending',
        },
      ],
      error: null,
    },
  })
  await assert.rejects(
    () => reconcileSaleCommissions(sb, 't1', 'sale-1'),
    /No se pudieron leer los cobros de la venta sale-1/
  )
  assert.ok(!llamadas.includes('commissions.delete'), 'no se borra nada cuando no se sabe qué comisiones corresponden')
})

test('reconciliar: sin poder leer las comisiones existentes NO duplica las ya liquidadas', async () => {
  const { sb, llamadas } = fakeSb({
    sales: { data: venta, error: null },
    collections: { data: [{ id: 'col-1', is_eligible_for_commission: true }], error: null },
    commissions: { data: null, error: { message: 'conexión perdida' } },
  })
  await assert.rejects(
    () => reconcileSaleCommissions(sb, 't1', 'sale-1'),
    /No se pudieron leer las comisiones de la venta sale-1/
  )
  assert.ok(!llamadas.includes('commissions.insert'), 'no se reconstruyen comisiones sin saber cuáles están pagadas')
  assert.ok(!llamadas.includes('commissions.delete'), 'no se toca la tabla de comisiones')
})

test('reconciliar: un error al leer la venta no se confunde con «no hay nada que reconciliar»', async () => {
  const { sb } = fakeSb({ sales: { data: null, error: { message: 'conexión perdida' } } })
  await assert.rejects(() => reconcileSaleCommissions(sb, 't1', 'sale-1'), /No se pudo leer la venta sale-1/)
})

test('revisión de comisión: no decide «sin cobro elegible» con una lectura fallida', async () => {
  const { sb } = fakeSb({ collections: { data: null, error: { message: 'conexión perdida' } } })
  await assert.rejects(
    () => saleNeedsCommissionReview(sb, 't1', 'sale-1', 'custom'),
    /No se pudo comprobar si la venta sale-1 ya tenía un cobro elegible/
  )
})

test('revisión de comisión: un plan personalizado sin cobros elegibles sí se revisa (cero real)', async () => {
  const { sb } = fakeSb({ collections: { data: [], error: null } })
  assert.equal(await saleNeedsCommissionReview(sb, 't1', 'sale-1', 'custom'), false)
})
