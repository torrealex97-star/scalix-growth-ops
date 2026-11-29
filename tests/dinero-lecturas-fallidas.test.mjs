import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── W3: DINERO DECIDIDO SOBRE UN HUECO ──────────────────────────────────────────────────────
//
// Tres lecturas de dinero descartaban `{ error }`:
//   · refunds/create: sin los cobros, «ya está devuelta por completo»; sin las devoluciones
//     previas, el tope se comparaba contra el total y un reintento reclamaba dos veces las
//     mismas comisiones; sin las comisiones/cobros, la devolución se registraba SIN clawback.
//   · sales/update: si no se podía leer el plan o el cobro de una reserva, la venta cambiaba de
//     importe y su cobro se quedaba con el antiguo, respondiendo `ok`.
//   · collections/[id]: si no se podía leer si quedaban cobros, la cuota se marcaba «pendiente»
//     con su cobro vivo (se podría re-cobrar).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

test('refunds/create: cobros y devoluciones previas se leen antes de decidir, con su error', () => {
  const src = leer('app/api/[tenant]/evergreen/refunds/create/route.ts')
  assert.match(src, /const \{ data: collections, error: collectionsErr \}/)
  assert.match(src, /const \{ data: previas, error: previasErr \}/)
  const idxCobrosErr = src.indexOf('if (collectionsErr)')
  const idxTotal = src.indexOf('const totalGross')
  const idxPrevErr = src.indexOf('if (previasErr)')
  const idxYaDevuelto = src.indexOf('const yaDevuelto')
  assert.ok(idxCobrosErr > -1 && idxCobrosErr < idxTotal, 'el guard va antes de calcular lo cobrado')
  assert.ok(idxPrevErr > -1 && idxPrevErr < idxYaDevuelto, 'el guard va antes de calcular lo ya devuelto')
})

test('refunds/create: las comisiones se leen ANTES de registrar el refund (sin clawback a medias)', () => {
  const src = leer('app/api/[tenant]/evergreen/refunds/create/route.ts')
  const idxLecturas = src.indexOf('const { data: commissions, error: commissionsErr }')
  const idxGuard = src.indexOf('if (commissionsErr || cobrosErr)')
  const idxInsert = src.indexOf(".from('refunds')\n      .insert(")
  assert.ok(idxLecturas > -1 && idxGuard > idxLecturas, 'captura y consume los dos errores')
  assert.ok(idxGuard < idxInsert, 'si fallan, la devolución no se inserta a medias')
})

test('sales/update: cambiar el importe de una reserva no deja su cobro desincronizado en silencio', () => {
  const src = leer('app/api/[tenant]/evergreen/sales/update/route.ts')
  assert.match(src, /const \{ data: plan, error: planErr \}/)
  assert.match(src, /const \{ data: colls, error: collsErr \}/)
  assert.match(src, /\.eq\('tenant_id', t\.tenantId\)\s*\n\s*\.eq\('sale_id', saleId\)/, 'el cobro se busca acotado')
  const idxPlanErr = src.indexOf('if (planErr)')
  const idxUpdateCobro = src.indexOf('.update({ gross_amount: payload.gross_amount })')
  assert.ok(idxPlanErr > -1 && idxPlanErr < idxUpdateCobro)
})

test('collections/[id]: un fallo al comprobar los cobros no marca la cuota como pendiente', () => {
  const src = leer('app/api/[tenant]/evergreen/collections/[id]/route.ts')
  const idxErr = src.indexOf('if (remainingErr)')
  const idxUpdate = src.indexOf("update({ status: hasCollection ? 'collected' : 'pending' })")
  assert.ok(idxErr > -1 && idxErr < idxUpdate, 'el guard corta antes del UPDATE')
})
