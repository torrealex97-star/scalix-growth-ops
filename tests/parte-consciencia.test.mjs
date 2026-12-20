import test from 'node:test'
import assert from 'node:assert/strict'
import { separarPorClase, costesConsciencia } from '../lib/parte/consciencia.ts'

const f = (campaignId, spend, extra = {}) => ({
  campaignId,
  spend,
  impressions: 1000,
  reach: 800,
  clicks: 20,
  linkClicks: 10,
  leads: 2,
  landingViews: 5,
  ...extra,
})

test('separa el gasto y las métricas por clase sin perder nada: la suma cuadra', () => {
  const claseDe = new Map([
    ['vsl', 'conversion'],
    ['visual', 'consciencia'],
  ])
  const r = separarPorClase([f('vsl', 100), f('visual', 40), f('vsl', 60)], claseDe)
  assert.equal(r.conversion.gasto, 160)
  assert.equal(r.consciencia.gasto, 40)
  assert.equal(r.conversion.gasto + r.consciencia.gasto, 200)
  assert.equal(r.conversion.leads, 4)
  assert.equal(r.consciencia.impresiones, 1000)
  assert.equal(r.campanasConsciencia, 1)
  assert.deepEqual(r.sinClasificar, [])
})

test('una campaña sin clase cuenta como conversión pero se declara', () => {
  const r = separarPorClase([f('x', 50), f('x', 10)], new Map())
  assert.equal(r.conversion.gasto, 60)
  assert.equal(r.consciencia.gasto, 0)
  assert.deepEqual(r.sinClasificar, ['x'])
})

test('sin filas: todo a cero y nada sin clasificar', () => {
  const r = separarPorClase([], new Map())
  assert.equal(r.conversion.gasto, 0)
  assert.deepEqual(r.sinClasificar, [])
})

test('costes de consciencia: sin impresiones o sin alcance es null, no 0', () => {
  const sin = separarPorClase([], new Map()).consciencia
  assert.deepEqual(costesConsciencia(sin), { cpm: null, costePorMilAlcance: null })
  const con = separarPorClase([f('h', 40)], new Map([['h', 'consciencia']])).consciencia
  assert.equal(costesConsciencia(con).cpm, 40)
  assert.equal(costesConsciencia(con).costePorMilAlcance, 50)
})
