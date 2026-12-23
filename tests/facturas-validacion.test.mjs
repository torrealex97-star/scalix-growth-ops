import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  fallosDeValidacion,
  importeComisionesEsperado,
  isValidIban,
  isValidRouting,
  isValidSwift,
  lecturaDeExtraido,
  normalizeIban,
  paisDeIban,
  parsearCuentaBancaria,
  validarFactura,
} from '../lib/ai/invoice-validate.ts'

const fichaCompleta = {
  nombre: 'Ana García López',
  dni: '12345678Z',
  direccion: 'Calle Mayor 1, Madrid',
  pais: 'ES',
  iban: 'ES9121000418450200051332',
  swift: null,
  routing: null,
  cuenta: null,
}

const lecturaCorrecta = {
  emisorNombre: 'Ana García López',
  emisorIdFiscal: '12345678Z',
  pais: 'ES',
  iban: 'ES9121000418450200051332',
  swift: null,
  routing: null,
  cuenta: null,
  numeroFactura: 'F-2026-01',
  total: 1200,
  moneda: 'EUR',
}

const facturaCorrecta = { numero: 'F-2026-01', importe: 1200, importeEsperado: 1200, tienePdf: true }

test('IBAN: normaliza y valida el dígito de control (mod 97)', () => {
  assert.equal(normalizeIban('es91 2100 0418 4502 0005 1332'), 'ES9121000418450200051332')
  assert.equal(isValidIban('ES9121000418450200051332'), true)
  assert.equal(isValidIban('ES9121000418450200051333'), false)
  assert.equal(isValidIban('ES91'), false)
  assert.equal(paisDeIban('ES9121000418450200051332'), 'ES')
  assert.equal(paisDeIban(null), null)
})

test('SWIFT/BIC y routing ABA', () => {
  assert.equal(isValidSwift('BBVAESMM'), true)
  assert.equal(isValidSwift('BBVAESMMXXX'), true)
  assert.equal(isValidSwift('BBVAES'), false)
  assert.equal(isValidRouting('021000021'), true)
  assert.equal(isValidRouting('123456789'), false)
  assert.equal(isValidRouting('02100002'), false)
})

test('parsearCuentaBancaria separa IBAN de número de cuenta', () => {
  assert.deepEqual(parsearCuentaBancaria('ES91 2100 0418 4502 0005 1332'), {
    iban: 'ES9121000418450200051332',
    cuenta: null,
  })
  assert.deepEqual(parsearCuentaBancaria('0011223344'), { iban: null, cuenta: '0011223344' })
  assert.deepEqual(parsearCuentaBancaria(''), { iban: null, cuenta: null })
})

test('lecturaDeExtraido mapea los campos de la IA y detecta el IBAN', () => {
  const l = lecturaDeExtraido({
    counterparty: 'Ana García',
    counterparty_tax_id: '12345678Z',
    counterparty_bank_account: 'ES9121000418450200051332',
    invoice_number: 'F-1',
    amount: 500,
    currency: 'EUR',
  })
  assert.equal(l.emisorNombre, 'Ana García')
  assert.equal(l.iban, 'ES9121000418450200051332')
  assert.equal(l.total, 500)
  assert.equal(lecturaDeExtraido(null), null)
})

test('una factura que cuadra con la ficha pasa todas las comprobaciones', () => {
  const v = validarFactura({ ficha: fichaCompleta, factura: facturaCorrecta, lectura: lecturaCorrecta })
  assert.equal(v.ok, true, fallosDeValidacion(v).join(' | '))
  assert.equal(v.okParaPagar, true)
})

test('IBAN del PDF distinto de la ficha: falla, pero deja marcar pagada (solo cobro)', () => {
  const v = validarFactura({
    ficha: fichaCompleta,
    factura: facturaCorrecta,
    lectura: { ...lecturaCorrecta, iban: 'ES7921000813610123456789' },
  })
  assert.equal(v.ok, false)
  assert.equal(v.okParaPagar, true)
  assert.ok(fallosDeValidacion(v).some((t) => t.includes('IBAN del PDF no coincide')))
})

test('nombre, NIF, número o importe que no cuadran bloquean también el pago', () => {
  const nombre = validarFactura({
    ficha: fichaCompleta,
    factura: facturaCorrecta,
    lectura: { ...lecturaCorrecta, emisorNombre: 'Pedro Ruiz' },
  })
  assert.equal(nombre.okParaPagar, false)

  const nif = validarFactura({
    ficha: fichaCompleta,
    factura: facturaCorrecta,
    lectura: { ...lecturaCorrecta, emisorIdFiscal: '99999999X' },
  })
  assert.equal(nif.okParaPagar, false)

  const numero = validarFactura({
    ficha: fichaCompleta,
    factura: facturaCorrecta,
    lectura: { ...lecturaCorrecta, numeroFactura: 'F-2026-02' },
  })
  assert.ok(fallosDeValidacion(numero).some((t) => t.includes('número del PDF')))

  const total = validarFactura({
    ficha: fichaCompleta,
    factura: { ...facturaCorrecta, importe: 1300, importeEsperado: 1300 },
    lectura: lecturaCorrecta,
  })
  assert.ok(fallosDeValidacion(total).some((t) => t.includes('total del PDF')))

  const comisiones = validarFactura({
    ficha: fichaCompleta,
    factura: { ...facturaCorrecta, importe: 900, importeEsperado: 1200 },
    lectura: { ...lecturaCorrecta, total: 900 },
  })
  assert.ok(fallosDeValidacion(comisiones).some((t) => t.includes('no cuadra con sus comisiones')))
})

test('la ficha incompleta y el PDF sin datos bancarios se señalan', () => {
  const v = validarFactura({
    ficha: { nombre: 'Ana', dni: null, direccion: null },
    factura: facturaCorrecta,
    lectura: lecturaCorrecta,
  })
  const fallos = fallosDeValidacion(v).join(' | ')
  assert.ok(fallos.includes('nombre completo'))
  assert.ok(fallos.includes('DNI'))
  assert.ok(fallos.includes('dirección'))

  const sinBanco = validarFactura({
    ficha: fichaCompleta,
    factura: facturaCorrecta,
    lectura: { ...lecturaCorrecta, iban: null, swift: null, routing: null, cuenta: null },
  })
  assert.equal(sinBanco.okParaPagar, true)
  assert.ok(fallosDeValidacion(sinBanco).some((t) => t.includes('datos bancarios')))
})

test('lectura ausente: no bloquea, solo valida lo declarado y la ficha', () => {
  const v = validarFactura({ ficha: fichaCompleta, factura: facturaCorrecta, lectura: null })
  assert.equal(v.ok, true)
})

test('importeComisionesEsperado suma con signo, ignora canceladas y otros meses', () => {
  const filas = [
    { commission_amount: 100, status: 'pending', direction: 'positive', liquidation_month: '2026-11-01' },
    { commission_amount: '50.5', status: 'approved', direction: 'positive', liquidation_month: '2026-11-30' },
    { commission_amount: 20, status: 'cancelled', direction: 'positive', liquidation_month: '2026-11-01' },
    { commission_amount: 10, status: 'pending', direction: 'negative', liquidation_month: '2026-11-01' },
    { commission_amount: 999, status: 'pending', direction: 'positive', liquidation_month: '2026-12-01' },
  ]
  assert.equal(importeComisionesEsperado(filas, '2026-11'), 140.5)
  assert.equal(importeComisionesEsperado(filas, '2026-10'), 0)
})

const root = dirname(dirname(fileURLToPath(import.meta.url)))

test('la ruta de facturas lee DNI y dirección de user_private, no de users', () => {
  const route = readFileSync(join(root, 'app/api/[tenant]/evergreen/commissions/invoices/route.ts'), 'utf8')
  assert.match(route, /anexarPrivados\(sb,/)
  assert.doesNotMatch(route, /roles\(key\), dni, address'\)/)
})
