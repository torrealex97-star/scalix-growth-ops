import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { generateCommissionsForCollection, reconcileSaleCommissions } from '../lib/commissions/generate.ts'

// ── W3 · DINERO: UN HUECO NO ES UN CERO (segunda pasada) ─────────────────────────────────────
//
// Lecturas de dinero que se degradaban a «no hay nada» y podían duplicar cash, borrar comisiones
// ya pagadas o comisionar un cobro revertido. Estilo de la casa: invariante estático sobre el
// código (los handlers dependen de Next/requireTenant) + unitario para el guard del motor.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const limpiar = (src) => src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

test('el motor no genera comisiones para un cobro revertido o en disputa', async () => {
  const sale = {
    id: 'sale-1',
    contact_id: null,
    setter_id: 'user-1',
    closer_id: 'user-2',
    affiliate_id: null,
    affiliate_commission_percent: null,
  }
  for (const status of ['reversed', 'disputed', 'pending']) {
    const n = await generateCommissionsForCollection(
      {},
      't1',
      { id: 'col-1', status, is_eligible_for_commission: true },
      sale
    )
    assert.equal(n, 0, `status ${status} no puede generar comisión`)
  }
})

test('reconciliar: si la reconstrucción falla, restaura las comisiones que acababa de borrar', async () => {
  const venta = {
    id: 'sale-1',
    tenant_id: 't1',
    contact_id: null,
    setter_id: 'user-1',
    closer_id: null,
    affiliate_id: null,
    affiliate_commission_percent: null,
    appointment_id: null,
    payment_plan_id: null,
  }
  const cobro = {
    id: 'col-1',
    tenant_id: 't1',
    sale_id: 'sale-1',
    collected_at: '2026-11-01T10:00:00.000Z',
    gross_amount: 100,
    commissionable_amount: 100,
    processing_fee: 0,
    payment_reference: null,
    status: 'collected',
    is_eligible_for_commission: true,
    needs_commission_review: false,
  }
  const positiva = {
    id: 'c1',
    tenant_id: 't1',
    sale_id: 'sale-1',
    collection_id: 'col-1',
    user_id: 'user-1',
    participant_type: 'setter',
    direction: 'positive',
    status: 'pending',
    percent: 5,
    base_amount: 100,
    commission_amount: 5,
    liquidation_month: '2026-12-01',
  }
  const insertResults = [
    { data: null, error: { message: 'conexión perdida' } },
    { data: [{ id: 'c1' }], error: null },
  ]
  let inserts = 0
  const calls = []
  const sb = {
    from(tabla) {
      let result = { data: [], error: null }
      if (tabla === 'sales') result = { data: venta, error: null }
      if (tabla === 'collections') result = { data: [cobro], error: null }
      if (tabla === 'commissions') result = { data: [positiva], error: null }
      const chain = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then') return Promise.resolve(result).then.bind(Promise.resolve(result))
            if (prop === 'insert') {
              return () => {
                if (tabla === 'commissions') {
                  calls.push('commissions.insert')
                  result = insertResults[inserts++] ?? { data: null, error: { message: 'inesperado' } }
                }
                return chain
              }
            }
            if (prop === 'delete') {
              return () => {
                if (tabla === 'commissions') {
                  calls.push('commissions.delete')
                  result = { data: [{ id: 'c1' }], error: null }
                }
                return chain
              }
            }
            return () => chain
          },
        }
      )
      return chain
    },
  }
  await assert.rejects(() => reconcileSaleCommissions(sb, 't1', 'sale-1'), /No se pudieron reconstruir/)
  assert.ok(calls.includes('commissions.delete'), 'se borra antes de reconstruir')
  assert.ok(calls.filter((c) => c === 'commissions.insert').length >= 2, 'tras el fallo se reinsertan las borradas')
})

test('payments/mark: un fallo al leer el cobro existente no crea un segundo cobro', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/payments/mark/route.ts'))
  const idxErr = src.indexOf('if (existingCollErr)')
  const idxInsert = src.indexOf('const { data: newCollection')
  assert.ok(idxErr > -1 && idxInsert > -1 && idxErr < idxInsert)
  assert.match(src.slice(idxErr, idxInsert), /No se pudo comprobar si la cuota ya tiene un cobro/)
})

test('payments/mark: la venta se lee antes de escribir, con tenant y error consumido', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/payments/mark/route.ts'))
  const idxSale = src.indexOf('const { data: saleRow, error: saleErr }')
  const idxInsert = src.indexOf('const { data: newCollection')
  assert.ok(idxSale > -1 && idxInsert > -1 && idxSale < idxInsert)
  const bloque = src.slice(idxSale, idxInsert)
  assert.match(bloque, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(bloque, /if \(saleErr \|\| !saleRow\)/)
  assert.match(bloque, /No se pudo leer la venta de la cuota/)
})

test('payments/mark: un reintento idempotente reconcilia comisiones antes de responder already', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/payments/mark/route.ts'))
  const idxAlready = src.indexOf("if (inst.status === 'collected' || cobroExistente?.status === 'collected')")
  const idxReconcile = src.indexOf('await reconcileSaleCommissions(sb, t.tenantId, inst.sale_id)')
  assert.ok(idxAlready > -1 && idxReconcile > idxAlready)
})

test('payments/mark: un fallo al leer la cuota es 500, no un 404 de recurso inexistente', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/payments/mark/route.ts'))
  const idxErr = src.indexOf('if (instErr)')
  const idx404 = src.indexOf("if (!inst) return NextResponse.json({ error: 'Cuota no encontrada' }")
  assert.ok(idxErr > -1 && idx404 > -1 && idxErr < idx404)
})

test('collections/[id]: las dos lecturas del cobro consumen su error antes de decidir', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/collections/[id]/route.ts'))
  assert.equal((src.match(/const \{ data: coll, error: collErr \}/g) || []).length, 2)
  assert.equal((src.match(/if \(collErr\)/g) || []).length, 2)
  assert.match(src, /No se pudo leer el cobro/)
})

test('collections/[id]: sin poder comprobar las comisiones liquidadas no se borra nada', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/collections/[id]/route.ts'))
  const idxLiq = src.indexOf('const { data: comisionesDelCobro, error: liqErr }')
  const idxGuard = src.indexOf('if (liqErr)')
  const idxDelete = src.indexOf(".from('commissions').delete()")
  const idxRestore = src.indexOf(".from('commissions').insert(comisionesDelCobro)")
  assert.ok(idxLiq > -1 && idxGuard > idxLiq && idxDelete > idxGuard && idxRestore > idxDelete)
  assert.match(src.slice(idxLiq, idxGuard), /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(src.slice(idxDelete, idxDelete + 200), /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(src, /comisiones restauradas, nada borrado/)
})

test('approve-review: solo un cobro realmente cobrado puede aprobar comisión', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/collections/approve-review/route.ts'))
  const idxStatus = src.indexOf("if (coll.status !== 'collected')")
  const idxUpdate = src.indexOf('.update({ is_eligible_for_commission: true')
  assert.ok(idxStatus > -1 && idxUpdate > idxStatus)
})

test('collections/record: un fallo al leer la venta no se disfraza de 404', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/collections/record/route.ts'))
  const idxErr = src.indexOf('if (saleErr)')
  const idxInsert = src.indexOf('const { data: coll, error: collErr }')
  assert.ok(idxErr > -1 && idxInsert > idxErr)
  assert.match(src, /No se pudo leer la venta/)
})

test('sales/update: el plan y el cobro de la reserva se leen/escriben acotados por tenant', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/sales/update/route.ts'))
  const plan = src.slice(src.indexOf(".from('payment_plans')"), src.indexOf("if (plan?.method === 'reserva')"))
  assert.match(plan, /\.eq\('tenant_id', t\.tenantId\)/)
  const idxUpdate = src.indexOf('.update({ gross_amount: payload.gross_amount })')
  assert.ok(idxUpdate > -1)
  assert.match(src.slice(idxUpdate, idxUpdate + 250), /\.eq\('tenant_id', t\.tenantId\)/)
})

test('generate: sin poder leer las exenciones no se genera la comisión de un socio', () => {
  const src = limpiar(leer('lib/commissions/generate.ts'))
  assert.match(src, /if \(collection\.status !== 'collected'\) return 0/)
  assert.match(src, /if \(error\) throw new Error\(`No se pudieron leer las exenciones de comisión/)
})

test('commissions/invoices: no se puede pisar una factura pagada si falla la lectura previa', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/commissions/invoices/route.ts'))
  const idxErr = src.indexOf('if (previaErr)')
  const idxPagada = src.indexOf("=== 'pagada'")
  const idxUpsert = src.indexOf(".from('commission_invoices')\n      .upsert(")
  assert.ok(idxErr > -1 && idxPagada > idxErr && idxUpsert > idxErr)
  assert.match(src.slice(idxErr, idxPagada), /No se pudo comprobar la factura del periodo/)
  assert.match(src, /if \(personaErr\)/)
})

test('contracts/student: ninguna lectura fallida crea un contrato duplicado o vacío', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/contracts/student/route.ts'))
  assert.match(src, /if \(error\) throw new Error\(`No se pudieron leer las plantillas/)
  assert.match(src, /if \(contractsErr\)/)
  assert.match(src, /if \(saleRowErr\)/)
  assert.match(src, /if \(saleErr\)/)
  assert.match(src, /if \(existingErr\) throw new Error\(`No se pudo comprobar el contrato existente/)
})

test('attribution: un fallo de lectura no se convierte en venta sin comisión', () => {
  const src = limpiar(leer('lib/commissions/attribution.ts'))
  for (const guard of ['apptErr', 'attrErr', 'perfilErr', 'affsErr']) {
    assert.match(src, new RegExp(`if \\(${guard}\\) throw new Error`))
  }
})

test('team-contract: sin reglas ni contrato previo legibles no se inventan condiciones', () => {
  const src = limpiar(leer('lib/contracts/team-contract.ts'))
  assert.match(src, /if \(previoErr\)/)
  assert.match(src, /if \(plantillasErr\)/)
  assert.match(src, /if \(tplErr\)/)
  assert.match(src, /if \(rulesErr\)/)
  assert.match(src, /No se pudieron leer las reglas de comisión/)
})

test('company: un error de lectura no estampa "Tu Empresa" en un contrato legal', () => {
  const src = limpiar(leer('lib/contracts/company.ts'))
  assert.match(src, /if \(error\) throw new Error\(`No se pudo leer el perfil de empresa/)
  assert.match(src, /if \(!data\) return \{ \.\.\.DEFAULT_COMPANY, tenantId \}/)
})

test('follow-ups y reconcile-all: leer mal no es 404 ni subcuenta inexistente', () => {
  const follow = limpiar(leer('app/api/[tenant]/evergreen/sales/[id]/follow-ups/route.ts'))
  assert.equal((follow.match(/if \(saleErr\)/g) || []).length, 2)
  const rec = limpiar(leer('app/api/[tenant]/evergreen/sales/reconcile-all/route.ts'))
  assert.match(rec, /if \(tenantErr\) return NextResponse\.json\(\{ error: tenantErr\.message \}, \{ status: 500 \}\)/)
})
