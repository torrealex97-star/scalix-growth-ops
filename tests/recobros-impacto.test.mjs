import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  autoSourceComisionRecobro,
  importeComisionAgencia,
  pausaAccesoActiva,
  porcentajeComisionAgencia,
  referenciaCobroRecobro,
  validarPorcentajeComision,
} from '../lib/recovery/casos.ts'

const CASO = '11111111-1111-1111-1111-111111111111'
const TENANT = '22222222-2222-2222-2222-222222222222'

test('interruptor de pausa de acceso: apagado por defecto y solo se enciende con 1 o true', () => {
  assert.equal(pausaAccesoActiva({}), false)
  assert.equal(pausaAccesoActiva({ RECOBROS_PAUSA_ACCESO: '' }), false)
  assert.equal(pausaAccesoActiva({ RECOBROS_PAUSA_ACCESO: '0' }), false)
  assert.equal(pausaAccesoActiva({ RECOBROS_PAUSA_ACCESO: 'sí' }), false)
  assert.equal(pausaAccesoActiva({ RECOBROS_PAUSA_ACCESO: '1' }), true)
  assert.equal(pausaAccesoActiva({ RECOBROS_PAUSA_ACCESO: ' TRUE ' }), true)
})

test('comisión de agencia: vacío es 0, acepta decimales con coma o punto y rechaza fuera de rango', () => {
  assert.deepEqual(validarPorcentajeComision(undefined), { ok: true, valor: 0 })
  assert.deepEqual(validarPorcentajeComision(null), { ok: true, valor: 0 })
  assert.deepEqual(validarPorcentajeComision(''), { ok: true, valor: 0 })
  assert.deepEqual(validarPorcentajeComision(25), { ok: true, valor: 25 })
  assert.deepEqual(validarPorcentajeComision('12,345'), { ok: true, valor: 12.35 })
  assert.deepEqual(validarPorcentajeComision('100'), { ok: true, valor: 100 })
  assert.equal(validarPorcentajeComision(-1).ok, false)
  assert.equal(validarPorcentajeComision(101).ok, false)
  assert.equal(validarPorcentajeComision('abc').ok, false)
  assert.equal(validarPorcentajeComision('Infinity').ok, false)
  assert.equal(validarPorcentajeComision(false).ok, false)
})

test('comisión guardada corrupta cuenta como 0 y el importe se redondea a céntimos', () => {
  assert.equal(porcentajeComisionAgencia('raro'), 0)
  assert.equal(porcentajeComisionAgencia('15'), 15)
  assert.equal(importeComisionAgencia(100, 15), 15)
  assert.equal(importeComisionAgencia(333.33, 12.5), 41.67)
  assert.equal(importeComisionAgencia(0, 25), 0)
  assert.equal(importeComisionAgencia(-50, 25), 0)
  assert.equal(importeComisionAgencia(NaN, 25), 0)
  assert.equal(importeComisionAgencia(100, 0), 0)
})

test('claves de idempotencia del cobro y del gasto de comisión', () => {
  assert.equal(referenciaCobroRecobro(CASO), `recobro:${CASO}`)
  assert.equal(autoSourceComisionRecobro(TENANT, CASO), `recobro:${TENANT}:${CASO}`)
})

test('el flujo de recobro conecta cobro recuperado, comisión y pausa/restauración de acceso', () => {
  const servidor = readFileSync(new URL('../lib/recovery/servidor.ts', import.meta.url), 'utf8')
  assert.match(servidor, /aplicarEfectosRecuperado/)
  assert.match(servidor, /pausarAccesosDeCasos/)
  assert.match(servidor, /validarPorcentajeComision/)
  assert.match(servidor, /importe_recuperado = f\.importeRecuperado/)

  const api = readFileSync(new URL('../lib/recovery/api-servidor.ts', import.meta.url), 'utf8')
  assert.match(api, /pausarAccesosDeCasos/)

  const correo = readFileSync(new URL('../lib/recovery/correo.ts', import.meta.url), 'utf8')
  assert.match(correo, /pausarAccesosDeCasos/)

  const efectos = readFileSync(new URL('../lib/recovery/cobros-recuperados.ts', import.meta.url), 'utf8')
  assert.match(efectos, /reference: 'collections'|\.from\('collections'\)/)
  assert.match(efectos, /\.from\('expenses'\)/)
  assert.match(efectos, /restaurarAccesoCaso/)
  assert.match(efectos, /generateCommissionsForCollection/)

  const acceso = readFileSync(new URL('../lib/recovery/acceso.ts', import.meta.url), 'utf8')
  assert.match(acceso, /fireCourseAccessWebhook/)
  assert.match(acceso, /onboardingWebhookConfigured/)
  assert.match(acceso, /pausaAccesoActiva/)

  const migracion = readFileSync(
    new URL('../supabase/migrations/20261221140000_recobros_cobro_acceso.sql', import.meta.url),
    'utf8'
  )
  for (const col of [
    'importe_recuperado',
    'fecha_recuperado',
    'collection_id',
    'agency_expense_id',
    'access_paused_at',
    'access_restored_at',
  ]) {
    assert.match(migracion, new RegExp(`add column if not exists ${col}`))
  }
})
