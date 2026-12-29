import assert from 'node:assert/strict'
import test from 'node:test'
import { makeNavFilter, pestanaVisible } from '../lib/nav.ts'
import { categoriaDeCita, filtrarMisAgendas, resumenMisAgendas } from '../lib/dashboard/mis-agendas.ts'

const ahora = new Date('2026-12-28T12:00:00Z')
const cita = (id, status, appointment_datetime) => ({
  id,
  status,
  appointment_datetime,
  contacto: id,
  contact_id: null,
})

const citas = [
  cita('a', 'show', '2026-12-20T10:00:00Z'),
  cita('b', 'completed', '2026-12-21T10:00:00Z'),
  cita('c', 'no_show', '2026-12-22T10:00:00Z'),
  cita('d', 'scheduled', '2026-12-23T10:00:00Z'), // ya pasó y nadie la marcó
  cita('e', 'confirmed', '2026-12-30T10:00:00Z'), // futura
  cita('f', 'cancelled', '2026-12-24T10:00:00Z'),
  cita('g', 'rescheduled', '2026-12-25T10:00:00Z'),
]

test('cada cita cae en una sola categoría', () => {
  assert.deepEqual(
    citas.map((c) => categoriaDeCita(c, ahora)),
    ['asistio', 'asistio', 'no_asistio', 'por_marcar', 'proxima', 'cancelada', 'reagendada']
  )
})

test('resumen: asignadas, asistieron, por marcar y asistencia solo sobre resueltas', () => {
  const r = resumenMisAgendas(citas, 1, ahora)
  assert.equal(r.asignadas, 7)
  assert.equal(r.asistieron, 2)
  assert.equal(r.noAsistieron, 1)
  assert.equal(r.porMarcar, 1)
  assert.equal(r.proximas, 1)
  assert.equal(r.canceladas, 1)
  assert.equal(r.ventas, 1)
  // 2 asistidas / (2 asistidas + 1 no se presentó): la sin marcar y las canceladas no cuentan.
  assert.ok(Math.abs(r.asistencia - (2 / 3) * 100) < 1e-9)
})

test('sin citas resueltas la asistencia es un hueco (null), no un 0', () => {
  const r = resumenMisAgendas([cita('x', 'scheduled', '2026-12-30T10:00:00Z')], 0, ahora)
  assert.equal(r.asistencia, null)
  assert.equal(resumenMisAgendas([], 0, ahora).asignadas, 0)
})

test('seguimiento: cuenta y filtra las marcadas', () => {
  const c = [
    { ...cita('s', 'show', '2026-12-20T10:00:00Z'), enSeguimiento: true },
    cita('t', 'show', '2026-12-20T10:00:00Z'),
  ]
  assert.equal(resumenMisAgendas(c, 0, ahora).enSeguimiento, 1)
  assert.deepEqual(
    filtrarMisAgendas(c, 'en_seguimiento', ahora).map((x) => x.id),
    ['s']
  )
})

test('filtro por estado', () => {
  assert.deepEqual(
    filtrarMisAgendas(citas, 'asistieron', ahora).map((c) => c.id),
    ['a', 'b']
  )
  assert.deepEqual(
    filtrarMisAgendas(citas, 'por_marcar', ahora).map((c) => c.id),
    ['d']
  )
  assert.deepEqual(
    filtrarMisAgendas(citas, 'proximas', ahora).map((c) => c.id),
    ['e']
  )
  assert.equal(filtrarMisAgendas(citas, 'todas', ahora).length, 7)
})

// ── El setter ve solo lo suyo y capta colaboradoras sin ver ganancias ──
import { readFileSync } from 'node:fs'

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8')

test('dashboard del setter: nada de empresa ni de otros setters', () => {
  const src = leer('app/[tenant]/dashboard/page.tsx')
  assert.match(src, /const vistaPropia = myRoleKey === 'setter'/)
  assert.match(src, /!leadershipView && !vistaPropia/)
  // Ranking, «Agendas por persona» y atribución global, ocultos para el setter.
  assert.match(src, /\{!vistaPropia && \(\s*<>\s*\{\/\* Ranking \+ Agendas por persona \*\/\}/)
  assert.match(src, /<MisAgendas /)
})

test('setter: capta colaboradoras (búsqueda y pipeline) pero no ve Gestión ni Campañas', () => {
  // Las pestañas de la sección salen de la misma regla que el menú (`usePestanas`).
  const filtro = makeNavFilter('setter')
  assert.ok(pestanaVisible('/marketing/afiliados/buscar', filtro))
  assert.ok(!pestanaVisible('/marketing/afiliados/afiliados', filtro))
  assert.ok(!pestanaVisible('/marketing/afiliados/campanas', filtro))
  const permisos = leer('lib/auth/permissions.ts')
  const bloque = permisos.slice(permisos.indexOf('const ROLE_ALLOWED_PREFIXES'))
  const setter = bloque.match(/setter: \[([\s\S]*?)\],\n  closer:/)?.[1] ?? ''
  assert.match(setter, /'\/marketing\/afiliados\/buscar'/)
  assert.doesNotMatch(
    setter,
    /'\/marketing\/afiliados\/afiliados'|'\/marketing\/afiliados\/campanas'|'\/comisiones\/colaboradores'/
  )
})
