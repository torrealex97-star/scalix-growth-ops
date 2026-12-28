import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { allowedPrefixesFor, overrideDesdeSeleccion, paginasDePersona } from '../lib/auth/permissions.ts'
import { isAllowedLocation } from '../lib/marketing-navigation.ts'
import { makeNavFilter, NAV_SECTIONS, navItemForRole, pestanaVisible } from '../lib/nav.ts'
import { agendasDelPeriodo, comisionPorEstado, filasDeAgendas } from '../lib/dashboard/setter.ts'
import { calcularPorCanal, periodoEmbudo } from '../lib/conversaciones/embudo.ts'

const entra = (ov, ruta) => isAllowedLocation(allowedPrefixesFor('setter', null, ov), ruta)
const menu = (ov) => {
  const f = makeNavFilter('setter', null, ov)
  return NAV_SECTIONS.flatMap((s) => s.items.filter(f).map((i) => navItemForRole(i, 'setter', f).label))
}
const FUERA = ['/crm/fathom-revision', '/analitica/embudo', '/analitica/ranking', '/ventas/pagos', '/ventas/reservas']
const LISTA_ANTIGUA = [
  '/crm/contactos',
  '/crm/agendas',
  '/crm/seguimiento',
  '/crm/fathom-revision',
  '/ventas/registro',
  '/ventas/pagos',
  '/ventas/reservas',
  '/analitica/embudo',
  '/analitica/ranking',
  '/analitica/actividad',
  '/comisiones',
  '/tasks',
  '/recursos/enlaces',
  '/recursos/biblioteca',
  '/recursos/testimonios',
  '/setting-ai',
  '/conversaciones',
]

test('la setter ve lo suyo y no puede abrir lo demás', () => {
  for (const r of [
    '/dashboard',
    '/conversaciones',
    '/crm/agendas',
    '/ventas/registro',
    '/comisiones',
    '/recursos/enlaces',
  ])
    assert.ok(entra(null, r), r)
  for (const r of [...FUERA, '/marketing/afiliados/buscar', '/finanzas/analitica/pnl']) assert.ok(!entra(null, r), r)
  assert.ok(menu(null).includes('Mis ventas'))
  assert.ok(menu(null).includes('KPI Diario'))
  assert.equal(allowedPrefixesFor('setter')[0], '/dashboard', 'el layout manda a la primera zona')
})

test('una lista guardada antes del panel sigue al puesto y conserva lo que alguien añadió o quitó', () => {
  for (const r of FUERA) assert.ok(!entra(LISTA_ANTIGUA, r), r)
  assert.deepEqual(menu(LISTA_ANTIGUA), menu(null))
  const aMedida = [...LISTA_ANTIGUA.filter((p) => p !== '/tasks'), '/marketing/afiliados/buscar']
  assert.ok(entra(aMedida, '/marketing/afiliados/buscar'))
  assert.ok(!entra(aMedida, '/tasks'))
})

test('añadir una pantalla la enseña en el menú; ida y vuelta por Usuarios no pierde nada', () => {
  const ov = ['+/marketing/afiliados/buscar', '-/tasks']
  assert.ok(entra(ov, '/marketing/afiliados/buscar'))
  assert.ok(!entra(ov, '/marketing/afiliados/afiliados'), 'la búsqueda no abre las fichas de colaboradoras')
  assert.ok(menu(ov).includes('Búsqueda de colaboradores'))
  assert.deepEqual(overrideDesdeSeleccion('setter', paginasDePersona('setter', ov)), ov)
  assert.ok(entra(['+/analitica/embudo'], '/analitica/embudo'), 'se le puede devolver una que ya no es de su puesto')
})

test('las pestañas siguen la regla del menú', () => {
  const f = makeNavFilter('setter')
  assert.ok(pestanaVisible('/crm/agendas', f))
  assert.ok(!pestanaVisible('/crm/fathom-revision', f))
  assert.ok(!pestanaVisible('/ventas/pagos', f))
  assert.ok(pestanaVisible('/ventas/pagos', makeNavFilter('admin')))
})

const cita = (id, status, dia, extra = {}) => ({
  id,
  contact_id: `c${id}`,
  status,
  appointment_datetime: `2026-12-${dia}T10:00:00Z`,
  contacto: id,
  ...extra,
})

test('cada agenda sale con lo que pasó, y el cobro va a la suya', () => {
  const citas = agendasDelPeriodo([
    cita('a', 'show', '05'),
    cita('b', 'show', '06'),
    cita('c', 'no_show', '07'),
    cita('d', 'cancelled_lead', '08'),
    cita('e', 'scheduled', '09'),
    cita('f', 'scheduled', '30'),
    cita('g', 'rescheduled', '10'),
  ])
  const v = (id, contacto, cuenta) => ({
    id,
    contact_id: contacto,
    appointment_id: null,
    sale_date: '2026-12-06',
    gross_amount: 2000,
    cuenta,
    cobros: [{ gross_amount: 500, collected_at: '2026-12-06' }],
  })
  const filas = filasDeAgendas(citas, [v('v1', 'ca', true), v('v2', 'cb', false)], new Date('2026-12-15T10:00:00Z'))
  const de = Object.fromEntries(filas.map((f) => [f.id, f.estado]))
  assert.deepEqual(de, {
    a: 'cierre',
    b: 'asistio',
    c: 'no_show',
    d: 'cancelada',
    e: 'sin_marcar',
    f: 'por_celebrar',
  })
  assert.equal(filas.find((f) => f.id === 'a').cobrado, 500)
  assert.equal(filas.find((f) => f.id === 'b').cobrado, 0, 'una reserva abierta no es un cierre')
})

test('la comisión reparte por estado, resta las negativas e ignora las anuladas', () => {
  const c = (commission_amount, status, direction = 'positive') => ({ commission_amount, status, direction })
  assert.deepEqual(
    comisionPorEstado([
      c(100, 'liquidated'),
      c(50, 'approved'),
      c(20, 'pending'),
      c(10, 'approved', 'negative'),
      c(99, 'cancelled'),
    ]),
    { pagada: 100, porPagar: 40, porAprobar: 20, total: 160 }
  )
})

test('conversaciones por canal, y un periodo cerrado no cuenta las que empezaron después', () => {
  const ahora = new Date('2026-12-28T12:00:00Z')
  const p = periodoEmbudo({ desde: '2026-12-01', hasta: '2026-12-10' }, ahora)
  assert.equal(p.dias, 10)
  assert.equal(periodoEmbudo({ desde: '2026-12-01', hasta: '2026-12-31' }, ahora).hasta.getTime(), ahora.getTime())
  assert.equal(periodoEmbudo({ dias: '500' }, ahora).dias, 90)
  const conv = (id, channel, dia) => ({ id, channel, contact_id: id, created_at: `2026-12-${dia}T10:00:00Z` })
  const m = (conversation_id, direction, dia) => ({
    conversation_id,
    direction,
    author: direction === 'saliente' ? 'humano' : 'lead',
    sent_at: `2026-12-${dia}T10:00:00Z`,
  })
  const r = calcularPorCanal({
    conversaciones: [
      conv('1', 'instagram', '03'),
      conv('2', 'instagram', '04'),
      conv('3', 'tiktok', '05'),
      conv('4', 'tiktok', '20'),
    ],
    mensajes: [m('1', 'saliente', '03'), m('2', 'entrante', '04'), m('3', 'saliente', '05'), m('4', 'entrante', '20')],
    enlaces: null,
    origenes: [],
    citas: [],
    ventas: [],
    dias: p.dias,
    ahora: p.hasta,
  })
  assert.deepEqual(
    r.map((x) => [x.canal, x.iniciadas, x.aperturas, x.conEnlace]),
    [
      ['instagram', 2, 1, null],
      ['tiktok', 1, 1, null],
    ]
  )
})

test('los nombres de la bandeja no salen de la subcuenta ni sin permiso de pantalla', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/conversaciones/contactos/route.ts', 'utf8')
  assert.match(r, /requirePantalla\(tenant, '\/conversaciones'\)/)
  assert.match(r, /\.eq\('tenant_id', sesion\.tenantId\)/)
  assert.match(r, /\.eq\('contacts\.tenant_id', sesion\.tenantId\)/)
  assert.doesNotMatch(r, /email|phone/, 'solo nombre y usuario')
})
