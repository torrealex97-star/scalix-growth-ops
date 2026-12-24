// TEST DE CUADRE: los mismos datos, por todos los caminos, tienen que dar la misma cifra.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { medirAsistencia, medirCierre, estadoAsistencia } from '../../lib/metrics/tasas-ventas.ts'
import { conObjetivoDelNegocio, leerTipoNegocio } from '../../lib/metrics/tipo-negocio.ts'
import { calcularAgregados } from '../../lib/metrics/agregados.ts'
import { buildPeriodFunnel } from '../../lib/metrics/period-funnel.ts'
import { buildSalesOverview } from '../../lib/unit-economics.ts'
import { agendasPorPersona } from '../../lib/analytics-agendas.ts'
import { setterAgendaStats } from '../../lib/analytics.ts'
import { tasasMiDia } from '../../lib/dashboard/mi-dia.ts'
import { buscarMetrica } from '../../lib/metrics/registro.ts'

const ahora = new Date('2026-09-28T12:00:00Z')
const cita = (id, status, extra = {}) => ({
  id,
  contact_id: `c-${id}`,
  closer_id: 'cl',
  setter_id: 'se',
  appointment_datetime: `2026-09-${id.padStart(2, '0')}T10:00:00Z`,
  status,
  offered: null,
  ...extra,
})
const venta = (id, extra = {}) => ({
  id,
  contact_id: `c-${id}`,
  closer_id: 'cl',
  appointment_id: id,
  sale_date: '2026-09-10',
  gross_amount: 1000,
  status: 'active',
  ...extra,
})

const citas = [
  cita('1', 'show', { offered: true }),
  cita('2', 'completed', { offered: true }),
  cita('3', 'show', { offered: true }),
  cita('4', 'show', { offered: false }),
  cita('5', 'no_show'),
  cita('6', 'no_show'),
  cita('7', 'cancelled_lead'),
  cita('8', 'rescheduled'),
  cita('9', 'scheduled'), // pasada, sin marcar
  cita('29', 'scheduled'), // futura
]
const ventas = [
  venta('1'),
  venta('2', { appointment_id: null }), // sin enlazar: cuenta y se avisa
  venta('3', { status: 'cancelled' }),
  venta('4', { payment_plan_method: 'reserva' }), // reserva sin completar: D8
  venta('5', { closer_id: null, appointment_id: null }), // venta sin closer: factura, no cierra
]
const rango = { from: new Date('2026-09-01T00:00:00Z'), to: new Date('2026-09-30T23:59:59Z') }

const ASISTENCIA = (4 / 6) * 100
const CIERRE = { asistidas: (2 / 4) * 100, agendas: (2 / 8) * 100, ofertas: (2 / 3) * 100 }
const casi = (a, b, que) => assert.ok(a !== null && Math.abs(a - b) < 0.01, `${que}: ${a} ≠ ${b}`)

test('la asistencia da lo mismo en todas las pantallas', () => {
  const nombres = new Map([
    ['cl', 'Closer'],
    ['se', 'Setter'],
  ])
  casi(medirAsistencia(citas, ahora).valor, ASISTENCIA, 'regla')
  casi(buildPeriodFunnel([], citas, ventas, true, rango, ahora).asistencia.valor, ASISTENCIA, 'embudo')
  casi(
    calcularAgregados({
      citas,
      ventas,
      cobros: [],
      campanas: [],
      periodo: { desde: '2026-09-01', hasta: '2026-09-30' },
      ahora,
    }).show_rate.valor,
    ASISTENCIA,
    'panel de growth'
  )
  casi(buildSalesOverview(citas, ventas, [], 'todos', ahora).tasaAsistencia, ASISTENCIA, 'unit economics')
  casi(
    agendasPorPersona(citas, { persona: 'closer', nameOf: nombres, collaboratorOf: new Map() })[0].showRate,
    ASISTENCIA,
    'agendas por persona'
  )
  casi(setterAgendaStats(citas, [{ id: 'se', full_name: 'Setter' }])[0].showRate, ASISTENCIA, 'agendas por setter')
  casi(tasasMiDia(citas, 2, ahora).show, ASISTENCIA, 'mi día')
})

test('el cierre da lo mismo en el embudo, el panel de growth y «mi día»', () => {
  const r = medirCierre(citas, ventas.slice(0, 2), ahora)
  casi(r.sobreAsistidas, CIERRE.asistidas, 'asistidas')
  casi(r.sobreAgendas, CIERRE.agendas, 'agendas')
  casi(r.sobreOfertas, CIERRE.ofertas, 'ofertas')
  assert.equal(r.ventasSinCita, 1)

  const e = buildPeriodFunnel([], citas, ventas, true, rango, ahora).cierre
  casi(e.sobreAsistidas, CIERRE.asistidas, 'embudo asistidas')
  casi(e.sobreAgendas, CIERRE.agendas, 'embudo agendas')
  casi(e.sobreOfertas, CIERRE.ofertas, 'embudo ofertas')

  const a = calcularAgregados({
    citas,
    ventas,
    cobros: [],
    campanas: [],
    periodo: { desde: '2026-09-01', hasta: '2026-09-30' },
    ahora,
  })
  casi(a.close_rate_llamadas.valor, CIERRE.asistidas, 'panel asistidas')
  casi(a.close_rate_agendas.valor, CIERRE.agendas, 'panel agendas')
  casi(a.close_rate_ofertas.valor, CIERRE.ofertas, 'panel ofertas')
  casi(tasasMiDia(citas, 2, ahora).cierre, CIERRE.asistidas, 'mi día')
})

test('con menos del 80 % de ofertas marcadas no hay cierre sobre ofertas, y se dice por qué', () => {
  const r = medirCierre(
    citas.map((c) => (c.id === '4' ? { ...c, offered: null } : c)),
    ventas.slice(0, 2),
    ahora
  )
  assert.equal(r.sobreOfertas, null)
  assert.match(r.motivoOfertas, /3 de 4/)
})

test('sin datos es un hueco, no un cero', () => {
  assert.equal(medirAsistencia([], ahora).valor, null)
  assert.deepEqual([medirCierre([], [], ahora)].map((c) => [c.sobreAsistidas, c.sobreAgendas, c.sobreOfertas])[0], [
    null,
    null,
    null,
  ])
})

test('las citas sin marcar son solo las que ya pasaron', () => {
  assert.equal(medirAsistencia(citas, ahora).sinMarcar, 1)
})

test('el tipo de negocio fija el mínimo de asistencia; si no se sabe, no hay objetivo', () => {
  assert.equal(leerTipoNegocio('Formación B2C'), 'b2c')
  assert.equal(leerTipoNegocio('consultoría b2b'), 'b2b')
  for (const t of [null, '', 'agencia', 'B2B y B2C']) assert.equal(leerTipoNegocio(t), null, String(t))

  const def = buscarMetrica('show_rate')
  assert.equal(def.targetType, 'ninguno')
  assert.equal(conObjetivoDelNegocio(def, 'b2c').target, 50)
  assert.equal(conObjetivoDelNegocio(def, 'b2b').target, 70)
  assert.equal(conObjetivoDelNegocio(buscarMetrica('aov'), 'b2b').targetType, 'ninguno')

  assert.equal(estadoAsistencia(95, 'b2c'), 'verde', 'superar el objetivo nunca es malo')
  assert.equal(estadoAsistencia(60, 'b2b'), 'rojo')
  assert.equal(estadoAsistencia(60, null), 'gris')
})

test('ninguna pantalla vuelve a poner su propio listón de asistencia o cierre', () => {
  const ficheros = ['components', 'app'].flatMap((d) =>
    readdirSync(d, { recursive: true })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => `${d}/${f}`)
  )
  for (const f of ficheros) {
    assert.doesNotMatch(
      readFileSync(f, 'utf8'),
      /(showRate|closeRate|tasaAsistencia)\b[^\n]{0,20}(>=|<|>)\s*[1-9]\d/,
      `${f} compara una tasa con un número fijo: usa estadoAsistencia()`
    )
  }
})

test('la pestaña Métricas de Agendas pide la fecha de la venta y descarta reservas abiertas', () => {
  const s = readFileSync('app/[tenant]/crm/agendas/page.tsx', 'utf8')
  // Filtraba por `sale_date` sin pedirla: con cualquier periodo elegido, el cierre salía a cero.
  assert.match(s, /gross_amount, sale_date, reservation_completed_at, payment_plans\(method\)/)
  assert.match(s, /cuentaComoVenta\(\{ \.\.\.s, payment_plan_method: metodoDePlan\(/)
})
