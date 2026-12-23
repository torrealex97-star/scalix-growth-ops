import assert from 'node:assert/strict'
import test from 'node:test'
import {
  agruparDeudaPorVenta,
  COLUMNAS_CSV_RECOBRO,
  esCuotaVencida,
  estadoDesdeAgencia,
  generarCsvRecobro,
  parsearCsv,
  parsearResultadoAgencia,
  puedeTransitar,
} from '../lib/recovery/casos.ts'

const HOY = '2026-12-21'

test('estadoDesdeAgencia entiende alias y rechaza lo desconocido', () => {
  assert.equal(estadoDesdeAgencia('En gestión'), 'en_recobro')
  assert.equal(estadoDesdeAgencia('cobrado'), 'recuperado')
  assert.equal(estadoDesdeAgencia('DEVUELTO'), 'devuelto')
  assert.equal(estadoDesdeAgencia('finalizado'), 'cerrado')
  assert.equal(estadoDesdeAgencia('en_recobro'), 'en_recobro')
  assert.equal(estadoDesdeAgencia('raro'), null)
  assert.equal(estadoDesdeAgencia(''), null)
})

test('transiciones: un caso cerrado no cambia y solo se envía lo revisado', () => {
  assert.equal(puedeTransitar('borrador', 'revisado'), true)
  assert.equal(puedeTransitar('borrador', 'enviado'), false)
  assert.equal(puedeTransitar('revisado', 'enviado'), true)
  assert.equal(puedeTransitar('enviado', 'en_recobro'), true)
  assert.equal(puedeTransitar('enviado', 'recuperado'), true)
  assert.equal(puedeTransitar('en_recobro', 'cerrado'), true)
  assert.equal(puedeTransitar('recuperado', 'en_recobro'), false)
  assert.equal(puedeTransitar('devuelto', 'recuperado'), false)
})

test('esCuotaVencida: overdue o pending con fecha pasada; nunca futura ni cobrada', () => {
  const base = { id: 'i', sale_id: 's', due_date: '2026-12-01', expected_gross_amount: 100, status: 'pending' }
  assert.equal(esCuotaVencida(base, HOY), true)
  assert.equal(esCuotaVencida({ ...base, due_date: '2027-01-01' }, HOY), false)
  assert.equal(esCuotaVencida({ ...base, status: 'overdue' }, HOY), true)
  assert.equal(esCuotaVencida({ ...base, status: 'collected' }, HOY), false)
  assert.equal(esCuotaVencida({ ...base, status: 'cancelled' }, HOY), false)
})

test('agruparDeudaPorVenta suma vencida y futura, excluye monitorización SeQura y ventas sin vencida', () => {
  const cuotas = [
    { id: 'a', sale_id: 's1', due_date: '2026-11-01', expected_gross_amount: 100, status: 'overdue' },
    { id: 'b', sale_id: 's1', due_date: '2026-12-05', expected_gross_amount: '50.5', status: 'pending' },
    { id: 'c', sale_id: 's1', due_date: '2027-01-05', expected_gross_amount: 80, status: 'pending' },
    {
      id: 'd',
      sale_id: 's2',
      due_date: '2026-12-01',
      expected_gross_amount: 200,
      status: 'overdue',
      is_monitoring: true,
    },
    { id: 'e', sale_id: 's3', due_date: '2027-02-01', expected_gross_amount: 90, status: 'pending' },
    { id: 'f', sale_id: 's1', due_date: '2026-10-01', expected_gross_amount: 999, status: 'collected' },
  ]
  const res = agruparDeudaPorVenta(cuotas, HOY)
  assert.equal(res.length, 1)
  assert.equal(res[0].saleId, 's1')
  assert.equal(res[0].vencida, 150.5)
  assert.equal(res[0].futura, 80)
  assert.equal(res[0].vencimientoMasAntiguo, '2026-11-01')
  assert.deepEqual(res[0].cuotasVencidas.sort(), ['a', 'b'])

  const conSeQura = agruparDeudaPorVenta(cuotas, HOY, { incluirSeQuraMonitoreo: true })
  assert.equal(conSeQura.find((v) => v.saleId === 's2')?.vencida, 200)
})

test('CSV de exportación: cabecera, escape de comillas y neutraliza fórmulas', () => {
  const csv = generarCsvRecobro([
    {
      idCaso: 'c-1',
      referencia: 'V-1',
      contacto: '=HYPERLINK("x")',
      email: 'a@b.c',
      telefono: '600111222',
      producto: 'Curso "pro"',
      deudaVencida: 100,
      deudaFutura: 20.5,
      moneda: 'EUR',
      vencimientoMasAntiguo: '2026-11-01',
      notas: 'linea1\nlinea2',
    },
  ])
  const lineas = csv.split('\r\n')
  assert.equal(lineas[0], COLUMNAS_CSV_RECOBRO.join(','))
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`))
  assert.ok(csv.includes(`"Curso ""pro"""`))
  assert.ok(csv.includes(`"linea1\nlinea2"`))
})

test('parsearCsv admite coma, punto y coma, comillas y BOM', () => {
  assert.deepEqual(parsearCsv('a,b\n1,"x,y"\n'), [
    ['a', 'b'],
    ['1', 'x,y'],
  ])
  assert.deepEqual(parsearCsv('\uFEFFa;b\r\n1;2\r\n'), [
    ['a', 'b'],
    ['1', '2'],
  ])
  assert.deepEqual(parsearCsv('a,b\n\n1,2\n'), [
    ['a', 'b'],
    ['1', '2'],
  ])
})

test('resultado de agencia: preview válido, errores por fila y duplicados', () => {
  const csv = [
    'id_caso,estado,importe_recuperado,fecha,nota',
    '11111111-1111-1111-1111-111111111111,en gestión,50,2026-12-01,contactado',
    '22222222-2222-2222-2222-222222222222,cobrado,120.5,2026-12-02,"pagó todo"',
    '33333333-3333-3333-3333-333333333333,estado raro,,,',
    ',recuperado,,,',
    '11111111-1111-1111-1111-111111111111,recuperado,,,',
  ].join('\n')
  const { filas, errorCabecera } = parsearResultadoAgencia(csv)
  assert.equal(errorCabecera, null)
  assert.equal(filas.length, 5)
  assert.equal(filas[0].estadoNuevo, 'en_recobro')
  assert.equal(filas[0].importeRecuperado, 50)
  assert.match(filas[0].error ?? '', /repetido/)
  assert.equal(filas[1].error, null)
  assert.equal(filas[1].estadoNuevo, 'recuperado')
  assert.equal(filas[1].importeRecuperado, 120.5)
  assert.equal(filas[1].nota, 'pagó todo')
  assert.match(filas[2].error ?? '', /Estado desconocido/)
  assert.match(filas[3].error ?? '', /id_caso/)
  // El id repetido invalida las dos filas.
  assert.match(filas[4].error ?? '', /repetido/)
})

test('resultado de agencia: cabecera sin columnas obligatorias', () => {
  const sin = parsearResultadoAgencia('foo,bar\n1,2\n')
  assert.match(sin.errorCabecera ?? '', /id_caso/)
  assert.match(parsearResultadoAgencia('').errorCabecera ?? '', /vacío/)
})
