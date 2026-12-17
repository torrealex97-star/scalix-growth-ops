import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// ── W4: UN FALLO DE LECTURA NO ES UN 404 NI UN «NO HAY VENTAS ENLAZADAS» ─────────────────────
//
// `appointments/delete` comprobaba si la agenda tenía una venta (`sales`) descartando el error:
// una lectura fallida se leía como «no hay ventas» y el borrado seguía — justo la salvaguarda que
// protege el dinero. Y tanto delete como status convertían un `.single()` fallido en un 404
// («Agenda no encontrada»), culpando al id de un fallo de red.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

test('delete: no borra si no puede comprobar la venta enlazada', () => {
  const src = leer('app/api/[tenant]/evergreen/appointments/delete/route.ts')
  assert.match(src, /const \{ data: linkedSales, error: linkedErr \}/, 'captura el error de sales')
  const idxGuard = src.indexOf('if (linkedErr)')
  const idx409 = src.indexOf('Esta agenda tiene una venta enlazada')
  const idxDelete = src.indexOf(".from('appointments').delete()")
  assert.ok(idxGuard > -1 && idxGuard < idx409, 'el guard va antes de decidir que no hay venta')
  assert.ok(idxGuard < idxDelete, 'el guard va antes del DELETE')
  assert.match(src, /No se pudo comprobar si la agenda tiene una venta enlazada/, 'fallo explícito (500)')
})

test('delete y el resto de mutaciones: un `.single()` fallido no se pinta como 404', () => {
  for (const ruta of ['delete', 'status', 'cancel', 'update', 'reassign-closer', 'reassign-setter', 'followup-stage']) {
    const src = leer(`app/api/[tenant]/evergreen/appointments/${ruta}/route.ts`)
    assert.match(src, /const \{ data: appt, error: apptErr \}/, `${ruta}: captura el error de la agenda`)
    const idxError = src.indexOf('if (apptErr)')
    const idx404 = src.indexOf("'Agenda no encontrada'")
    assert.ok(idxError > -1 && idxError < idx404, `${ruta}: el 500 por lectura va antes del 404`)
  }
})
