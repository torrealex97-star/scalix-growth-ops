import assert from 'node:assert/strict'
import test from 'node:test'

import {
  crearPresupuestoCron,
  cuantasCaben,
  cuotaAgotada,
  marcarOmitidas,
  MOTIVO_SIN_TIEMPO,
  porAntiguedad,
  repartirTurno,
} from '../lib/perf/presupuesto-cron.ts'

test('reparte el presupuesto global anclado: la suma de cuotas cabe en el presupuesto', () => {
  const now = 1_000_000
  const P = crearPresupuestoCron(45_000, now, 4)
  assert.equal(P.stopAt, 1_045_000)
  const sumaCuotas = P.cuotas.reduce((t, c) => t + c.cuotaMs, 0)
  assert.ok(sumaCuotas <= 45_000 + 1e-6, `suma ${sumaCuotas} no cabe en el presupuesto`)
  // Cuatro cuotas iguales de 11.250 ms, decididas al repartir (no al ejecutarse).
  for (const c of P.cuotas) assert.equal(c.cuotaMs, 11_250)
})

test('los deadlines están anclados al stopAt: la 2ª cuota no se extiende por el reloj', () => {
  const now = 1_000_000
  const P = crearPresupuestoCron(45_000, now, 2)
  // Cuota 22.500: la 1ª cierra en now+22.500 y la 2ª en min(stopAt, now+45.000) = stopAt.
  assert.equal(P.cuotas[0].deadlineMs, 1_022_500)
  assert.equal(P.cuotas[1].deadlineMs, 1_045_000)
  for (const c of P.cuotas) assert.ok(c.deadlineMs <= P.stopAt)
})

// Esto documenta el bug corregido: en el reparto legacy el deadline de la subcuenta n-ésima
// se calculaba DESPUÉS de ejecutar las anteriores (`Date.now() + presupuesto/n` en cada vuelta),
// así que el peor caso del run completo era n × presupuesto. Con cuotas ancladas queda cerrado:
// aunque cada subcuenta consuma TODO su margen, el run acaba en stopAt.
test('simulación al peor caso: el run completo nunca supera el presupuesto global', () => {
  let now = 1_000_000
  const BUDGET = 45_000
  const P3000 = crearPresupuestoCron(BUDGET, now, 3) // cuota 15.000
  let finReal = now
  for (const c of P3000.cuotas) {
    assert.ok(c.deadlineMs <= P3000.stopAt, 'ningún deadline posterior a stopAt')
    if (!cuotaAgotada(c.deadlineMs, now)) finReal = c.deadlineMs
    now = c.deadlineMs // consume su franja hasta el margen
  }
  // Con cuotas de 15.000 ancladas: 1.015.000 → 1.030.000 → 1.045.000 (la 3ª cierra en stopAt).
  assert.equal(finReal, 1_045_000)
  assert.ok(finReal - 1_000_000 <= BUDGET)
})

test('una subcuenta cierra con el presupuesto; cero subcuentas no reparte nada', () => {
  const P1 = crearPresupuestoCron(45_000, 100, 1)
  assert.equal(P1.cuotas[0].deadlineMs, 45_100)
  assert.equal(P1.stopAt, 45_100)
  const P0 = crearPresupuestoCron(45_000, 100, 0)
  assert.deepEqual(P0.cuotas, [])
  assert.equal(P0.stopAt, 45_100)
})

test('cuotas fraccionarias claman al stopAt sin pasarse (n=7, presupuesto 10.000)', () => {
  const now = 1_000_000
  const P = crearPresupuestoCron(10_000, now, 7)
  assert.ok(Math.abs(P.cuotas[0].cuotaMs - 10_000 / 7) < 1e-9)
  // Con 7×1.428,57 la última franja excede stopAt y queda clampeada al margen global.
  const ultima = P.cuotas[P.cuotas.length - 1]
  assert.ok(ultima.deadlineMs <= P.stopAt)
})

test('el corte se declara: una cuota agotada es un booleano, no un error', () => {
  assert.equal(cuotaAgotada(1_000, 999), false)
  assert.equal(cuotaAgotada(1_000, 1_000), true)
  assert.equal(cuotaAgotada(1_000, 1_500), true)
})

test('entradas inválidas se rechazan en vez de heredar silenciosamente', () => {
  assert.throws(() => crearPresupuestoCron(0, 100, 3))
  assert.throws(() => crearPresupuestoCron(-5, 100, 3))
  assert.throws(() => crearPresupuestoCron(1_000, NaN, 3))
  // Un número de subcuentas no finito o negativo se rechaza: nunca heredar silenciosamente
  // ni entrar a bucle sin fin por un count corrupto.
  assert.throws(() => crearPresupuestoCron(1_000, 100, Infinity))
  assert.throws(() => crearPresupuestoCron(1_000, 100, -1))
})

test('con muchas subcuentas se atienden las que caben con tiempo útil, no todas a medias', () => {
  assert.equal(cuantasCaben(45_000, 22_000, 1), 1)
  assert.equal(cuantasCaben(45_000, 22_000, 6), 2)
  assert.equal(cuantasCaben(45_000, 60_000, 6), 1, 'al menos una')
  assert.equal(cuantasCaben(45_000, 22_000, 0), 0)
  for (const c of crearPresupuestoCron(45_000, 0, cuantasCaben(45_000, 22_000, 40)).cuotas)
    assert.ok(c.cuotaMs >= 22_000)
})

test('repartirTurno: con 1, 6 y 50 subcuentas todas reciben turno y por encima del mínimo útil', () => {
  const DIA = 24 * 60 * 60 * 1000
  const base = Date.UTC(2026, 11, 26)
  for (const n of [1, 6, 50]) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `t${String(i).padStart(3, '0')}` }))
    const atendidas = new Set()
    const ultima = new Map()
    for (let d = 0; d < Math.ceil(n / 3) + 2; d++) {
      const r = repartirTurno(items, 45_000, 15_000, ultima, base + d * DIA)
      assert.equal(r.atender.length + r.omitidas.length, n, 'nadie se pierde del reparto')
      assert.ok(r.atender.length >= 1, 'al menos una por pasada')
      for (const { item, cuota } of r.atender) {
        assert.ok(cuota.cuotaMs >= 15_000, `con ${n} subcuentas la cuota ${cuota.cuotaMs} baja del mínimo útil`)
        assert.ok(cuota.deadlineMs <= base + d * DIA + 45_000, 'el turno cabe en el presupuesto global')
        atendidas.add(item.id)
        ultima.set(item.id, new Date(base + d * DIA).toISOString())
      }
    }
    assert.equal(atendidas.size, n, `con ${n} subcuentas ninguna puede quedarse sin turno`)
  }
})

test('repartirTurno: primero las que llevan más tiempo sin hacerse, y una sin historial va delante', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'nueva' }]
  const ultima = new Map([
    ['a', '2026-12-25T10:00:00Z'],
    ['b', '2026-12-20T10:00:00Z'],
    ['c', '2026-12-24T10:00:00Z'],
  ])
  const r = repartirTurno(items, 45_000, 20_000, ultima, Date.UTC(2026, 11, 26))
  assert.equal(r.atender.length, 2)
  assert.equal(r.atender[0].item.id, 'nueva')
  assert.equal(r.atender[1].item.id, 'b')
  assert.deepEqual(
    r.omitidas.map((x) => x.id),
    ['c', 'a']
  )
})

test('repartirTurno: con 6 subcuentas un turno de 2 no atiende a las mismas cada día aunque no haya historial', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}` }))
  const DIA = 24 * 60 * 60 * 1000
  const turnos = new Set()
  for (let d = 0; d < 4; d++)
    for (const { item } of repartirTurno(items, 45_000, 20_000, new Map(), Date.UTC(2026, 11, 26) + d * DIA).atender)
      turnos.add(item.id)
  assert.equal(turnos.size, 6)
})

test('marcarOmitidas declara la omisión con el motivo por defecto o el específico', () => {
  const destino = {}
  marcarOmitidas(destino, [{ slug: 'a' }])
  marcarOmitidas(destino, [{ slug: 'b' }], 'Sin configurar')
  assert.deepEqual(destino.a, { omitida: true, motivo: MOTIVO_SIN_TIEMPO })
  assert.deepEqual(destino.b, { omitida: true, motivo: 'Sin configurar' })
})

test('la que lleva más tiempo sin hacerse va primero: nadie se queda fuera para siempre', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const ultima = new Map()
  const hechas = new Set()
  for (let dia = 1; dia <= 3; dia++)
    for (const { id } of porAntiguedad(ids, ultima).slice(0, 2)) {
      hechas.add(id)
      ultima.set(id, `2026-12-0${dia}`)
    }
  assert.equal(hechas.size, 5)
})
