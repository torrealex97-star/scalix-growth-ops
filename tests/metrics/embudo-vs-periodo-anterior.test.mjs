import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compararEtapas, MUESTRA_MINIMA_COMPARACION } from '../../lib/funnels/comparacion.ts'
import { ok, sinDatos, errorFuente } from '../../lib/funnels/types.ts'

const stage = (id, count) => ({
  stage: { id, label: id },
  count,
  conversionFromPrevious: null,
  conversionFromTop: null,
  costPerUnit: null,
  baseCoste: 'ads',
})

test('compara cada etapa con la misma del periodo anterior', () => {
  const actual = [stage('clics', ok(1500, 'meta')), stage('leads', ok(120, 'crm'))]
  const previo = [stage('clics', ok(1000, 'meta')), stage('leads', ok(100, 'crm'))]
  const c = compararEtapas(actual, previo)
  assert.equal(c.clics.estado, 'ok')
  assert.equal(c.clics.deltaPct, 50)
  assert.equal(c.clics.previo, 1000)
  assert.equal(c.leads.deltaPct, 20)
})

test('sin base suficiente no pinta porcentaje: es muestra corta', () => {
  const actual = [stage('clics', ok(40, 'meta'))]
  const previo = [stage('clics', ok(MUESTRA_MINIMA_COMPARACION - 1, 'meta'))]
  const c = compararEtapas(actual, previo)
  assert.equal(c.clics.estado, 'muestra_corta')
  assert.equal(c.clics.deltaPct, undefined)
  assert.equal(c.clics.previo, MUESTRA_MINIMA_COMPARACION - 1)
})

test('un hueco de fuente no es un cero: sin datos en cualquiera de los dos periodos', () => {
  const actual = [stage('clics', ok(500, 'meta')), stage('leads', errorFuente('crm', 'fallo'))]
  const previo = [stage('clics', errorFuente('meta', 'fallo')), stage('leads', ok(100, 'crm'))]
  const c = compararEtapas(actual, previo)
  assert.equal(c.clics.estado, 'sin_datos')
  assert.equal(c.clics.deltaPct, undefined)
  assert.equal(c.leads.estado, 'sin_datos')
  assert.equal(c.leads.previo, 100)
})

test('cero legítimo en el periodo anterior es muestra corta, no una división por cero', () => {
  const actual = [stage('leads', ok(10, 'crm'))]
  const previo = [stage('leads', sinDatos('crm'))]
  const c = compararEtapas(actual, previo)
  assert.equal(c.leads.estado, 'muestra_corta')
  assert.equal(c.leads.previo, 0)
})

test('una etapa nueva (sin etapa previa) queda sin datos', () => {
  const actual = [stage('visitas', ok(300, 'vsl'))]
  const c = compararEtapas(actual, [])
  assert.equal(c.visitas.estado, 'sin_datos')
  assert.equal(c.visitas.previo, null)
})
