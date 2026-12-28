import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mayorFuga, pasosEmbudo } from '../../lib/metrics/embudo-ventas.ts'
import { medirResultado } from '../../lib/metrics/resultado-agendas.ts'

const base = { agendas: 138, asistencias: 17, ofertas: 12, ventas: 4, motivoOfertas: null }

test('17 de 138 es un 12,3 %, no la asistencia: cada % es la cifra entre la del paso anterior', () => {
  const pasos = pasosEmbudo(base)
  assert.equal(pasos[1].pct.toFixed(1), '12.3')
  for (let i = 1; i < pasos.length; i++) assert.equal(pasos[i].pct, (pasos[i].valor / pasos[i - 1].valor) * 100)
  assert.deepEqual(
    pasos.map((p) => Math.round(p.largo)),
    [100, 12, 9, 3]
  )
})

test('con ofertas sin marcar se dice el motivo y el cierre se mide desde quien asistió', () => {
  const [, , ofertas, ventas] = pasosEmbudo({ ...base, ofertas: 2, motivoOfertas: 'Solo 2 marcadas' })
  assert.equal(ofertas.pct, null)
  assert.equal(ofertas.motivo, 'Solo 2 marcadas')
  assert.equal(ventas.pct, (4 / 17) * 100)
  assert.equal(ventas.base, 'de las que asistieron')
})

test('nunca hay porcentajes por encima de 100 ni divisiones por cero', () => {
  const raro = pasosEmbudo({ agendas: 0, asistencias: 0, ofertas: 0, ventas: 3, motivoOfertas: null })
  assert.ok(raro.every((p) => p.pct === null && p.largo <= 100))
  const mas = pasosEmbudo({ ...base, ofertas: 2 })
  assert.equal(mas[3].pct, null)
  assert.match(mas[3].motivo, /faltan citas por marcar/)
})

test('la mayor fuga sale del mismo reparto que suma el total de agendas', () => {
  const ahora = new Date('2026-09-28T12:00:00Z')
  const cita = (status) => ({ status, appointment_datetime: '2026-09-10T10:00:00Z' })
  const r = medirResultado(['cancelled', 'cancelled', 'no_show', 'show', 'rescheduled'].map(cita), ahora)
  assert.deepEqual(mayorFuga(r), { clave: 'canceladas', n: 2, pct: 50 })
  assert.equal(mayorFuga(medirResultado([], ahora)), null)
})

test('la pantalla no vuelve a poner la asistencia como conversión del embudo', () => {
  const page = readFileSync('app/[tenant]/analitica/embudo/page.tsx', 'utf8')
  assert.match(page, /pasosEmbudo\(/)
  assert.doesNotMatch(page, /conversion: metrics\.asistencia/)
})
