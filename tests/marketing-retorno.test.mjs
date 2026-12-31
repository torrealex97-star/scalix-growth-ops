import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { filasCampanas, pasoEtapa, repartoCobrado, tonoRetorno, totalesMeta } from '../lib/marketing/retorno.ts'

const camp = (id, extra = {}) => ({
  id,
  name: id,
  provider: 'meta',
  status: 'activa',
  adspend: 100,
  meta_leads: 10,
  ...extra,
})
const res = (campaignId, extra = {}) => ({
  campaignId,
  booked: 4,
  shows: 2,
  noShows: 1,
  sales: 1,
  bookedRevenue: 500,
  cashCollected: 300,
  ...extra,
})

test('cada campaña lleva lo que costó y lo que trajo, cobrado y facturado', () => {
  const [f] = filasCampanas([camp('a')], [], [res('a')])
  assert.equal(f.porAsistida, 50)
  assert.equal(f.retorno, 3) // 300 cobrados / 100 de gasto
  assert.equal(f.retornoFacturado, 5) // 500 facturados / 100 de gasto
})

test('sin Atribución leída, los resultados son desconocidos, no cero', () => {
  const [f] = filasCampanas([camp('a')], [], null)
  assert.equal(f.resultado, null)
  assert.equal(f.retorno, null)
  assert.equal(f.retornoFacturado, null)
})

test('una campaña de Meta que gasta y no trae nada sí es un cero de verdad', () => {
  const [f] = filasCampanas([camp('a')], [], [])
  assert.equal(f.retorno, 0)
  assert.equal(f.retornoFacturado, 0)
  assert.equal(f.porAsistida, null)
})

test('una campaña manual no se cruza: guion, y sus leads son los apuntados a mano', () => {
  const [f] = filasCampanas([camp('m', { provider: null, meta_leads: 0, leads_generated: 7 })], [], [res('a')])
  assert.equal(f.resultado, null)
  assert.equal(f.retornoFacturado, null)
  assert.equal(f.leads, 7)
  assert.equal(totalesMeta([f]).gasto, 0, 'su gasto no se mezcla con llamadas que no se le pueden atribuir')
})

test('una campaña sin gasto en el periodo que trajo agendas entra, y la suma es el total', () => {
  const filas = filasCampanas([camp('a')], [camp('a'), camp('b', { adspend: 900 }), camp('c')], [res('a'), res('b')])
  assert.deepEqual(
    filas.map((f) => f.campana.id),
    ['a', 'b']
  )
  assert.equal(filas[1].gasto, 0)
  assert.equal(filas[1].retorno, null)
  assert.equal(filas[1].retornoFacturado, null)
  const t = totalesMeta(filas)
  assert.deepEqual([t.cobrado, t.facturado, t.gasto, t.asistieron], [600, 1000, 100, 4])
})

test('el color del retorno respeta el objetivo que hayan puesto', () => {
  assert.deepEqual(
    [2, 1.97, 1.9, 1, 0.9].map((r) => tonoRetorno(r)),
    ['verde', 'verde', 'ambar', 'ambar', 'rojo']
  )
  assert.equal(tonoRetorno(2.5, 3), 'ambar')
})

test('un paso del embudo nunca enseña más del 100 %', () => {
  const pct = (v) => `${Math.round(v)} %`
  assert.equal(pasoEtapa(36, 100, 'de los leads', pct), '36 % de los leads')
  assert.equal(pasoEtapa(12, 10, 'de los leads', pct), 'algunas vienen de antes')
  assert.equal(pasoEtapa(0, 0, 'de los leads', pct), '—')
})

test('la comisión no deja un resto negativo', () => {
  assert.deepEqual(repartoCobrado(1000, 100), { sinComision: 900, comision: 100 })
  assert.deepEqual(repartoCobrado(50, 80), { sinComision: 0, comision: 80 })
  assert.deepEqual(repartoCobrado(50, -20), { sinComision: 50, comision: 0 })
})

test('Campañas y Atribución leen lo cobrado de la misma ruta, con sitio para subcuentas grandes', () => {
  assert.match(readFileSync('lib/hooks/useCobradoAtribuido.ts', 'utf8'), /meta\/revenue-attribution\?/)
  assert.match(
    readFileSync('app/api/[tenant]/evergreen/meta/revenue-attribution/route.ts', 'utf8'),
    /MAX_CAMPANAS = 300/
  )
})
