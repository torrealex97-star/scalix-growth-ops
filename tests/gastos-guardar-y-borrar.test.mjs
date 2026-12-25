import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { nombreParaAlmacen } from '../lib/storage/nombre-archivo.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const gastos = leer('app/[tenant]/finanzas/gastos-facturas/gastos/page.tsx')

test('el nombre del archivo queda en caracteres que el almacén acepta, con su extensión', () => {
  assert.equal(nombreParaAlmacen('Factura señal nº3.pdf'), 'Factura-senal-n3.pdf')
  assert.equal(nombreParaAlmacen('a/b\\c?.png'), 'abc.png')
  assert.equal(nombreParaAlmacen('請求書.pdf'), 'archivo.pdf')
  assert.ok(nombreParaAlmacen('x'.repeat(400) + '.pdf').endsWith('.pdf'))
  assert.ok(nombreParaAlmacen('x'.repeat(400) + '.pdf').length <= 120)
})

test('todas las subidas de Gastos pasan por ese nombre', () => {
  assert.doesNotMatch(gastos, /-\$\{(file|aiFile)\.name\}/)
  assert.equal(gastos.match(/nombreParaAlmacen\(/g).length, 3)
})

test('al borrar un gasto, su factura se borra después y solo si el gasto se borró', () => {
  const f = gastos.slice(gastos.indexOf('const removeExpense'), gastos.indexOf('const generateMonth'))
  assert.ok(f.indexOf(".from('expenses').delete()") < f.indexOf(".from('facturas').remove("))
  assert.match(f, /if \(error \|\| !data\?\.length\)[\s\S]*?return/)
})

test('un fallo al leer los gastos se dice, no se enseña como cero', () => {
  assert.match(gastos, /setFallo\(eRes\.error/)
  assert.match(gastos, /: fallo \? \(/)
})

test('Gestoría y Facturas abren el archivo con un enlace firmado, no con la ruta guardada', () => {
  assert.match(leer('components/finanzas/TablaFacturas.tsx'), /openSignedStorageFile\('facturas'/)
  for (const p of ['gestoria', 'facturas']) {
    const s = leer(`app/[tenant]/finanzas/gastos-facturas/${p}/page.tsx`)
    assert.match(s, /<TablaFacturas/)
    assert.doesNotMatch(s, /href=\{e\.invoice_url\}/)
  }
})
