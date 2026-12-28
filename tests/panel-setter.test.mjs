import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { allowedPrefixesFor, overrideDesdeSeleccion, paginasDePersona } from '../lib/auth/permissions.ts'
import { isAllowedLocation } from '../lib/marketing-navigation.ts'
import { makeNavFilter, NAV_SECTIONS, navItemForRole, pestanaVisible } from '../lib/nav.ts'
import {
  agendasDelPeriodo,
  comisionFutura,
  comisionPorEstado,
  dineroDelPeriodo,
  filasDeAgendas,
} from '../lib/dashboard/setter.ts'
import { esAjena } from '../lib/auth/acceso-por-propiedad.ts'
import { detallePersonal } from '../lib/commissions/detalle-personal.ts'
import { construirResumenMensual } from '../lib/commissions/mensual.ts'
import { calcularPorCanal, periodoEmbudo } from '../lib/conversaciones/embudo.ts'

const entra = (ov, ruta) => isAllowedLocation(allowedPrefixesFor('setter', null, ov), ruta)
const menu = (ov) => {
  const f = makeNavFilter('setter', null, ov)
  return NAV_SECTIONS.flatMap((s) => s.items.filter(f).map((i) => navItemForRole(i, 'setter', f).label))
}
const FUERA = ['/crm/fathom-revision', '/analitica/embudo', '/analitica/ranking']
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
    '/ventas/pagos',
    '/ventas/reservas',
    '/comisiones',
    '/recursos/enlaces',
    '/marketing/afiliados/buscar',
  ])
    assert.ok(entra(null, r), r)
  for (const r of [
    ...FUERA,
    '/marketing/afiliados/afiliados',
    '/marketing/afiliados/campanas',
    '/finanzas/analitica/pnl',
  ])
    assert.ok(!entra(null, r), r)
  assert.ok(menu(null).includes('Ventas & Cobros'))
  assert.ok(menu(null).includes('KPI Diario'))
  assert.equal(menu(null).filter((l) => l === 'Captar colaboradoras').length, 1, 'una sola entrada en el menú')
  assert.equal(allowedPrefixesFor('setter')[0], '/dashboard', 'el layout manda a la primera zona')
})

test('una lista guardada antes del panel sigue al puesto y conserva lo que alguien añadió o quitó', () => {
  for (const r of FUERA) assert.ok(!entra(LISTA_ANTIGUA, r), r)
  assert.deepEqual(menu(LISTA_ANTIGUA), menu(null))
  const aMedida = [...LISTA_ANTIGUA.filter((p) => p !== '/tasks'), '/marketing/afiliados/campanas']
  assert.ok(entra(aMedida, '/marketing/afiliados/campanas'))
  assert.ok(!entra(aMedida, '/tasks'))
})

test('añadir una pantalla la enseña en el menú; ida y vuelta por Usuarios no pierde nada', () => {
  const ov = ['+/marketing/afiliados/campanas', '-/tasks']
  assert.ok(entra(ov, '/marketing/afiliados/campanas'))
  assert.ok(!entra(ov, '/marketing/afiliados/afiliados'), 'las campañas no abren las fichas de colaboradoras')
  assert.ok(menu(ov).includes('Colaboradoras'), 'con dos pantallas vuelve a salir el grupo')
  assert.ok(!entra(['-/marketing/afiliados/buscar'], '/marketing/afiliados/buscar'), 'se le puede quitar')
  assert.deepEqual(overrideDesdeSeleccion('setter', paginasDePersona('setter', ov)), ov)
  assert.ok(entra(['+/analitica/embudo'], '/analitica/embudo'), 'se le puede devolver una que ya no es de su puesto')
})

test('las pestañas siguen la regla del menú', () => {
  const f = makeNavFilter('setter')
  assert.ok(pestanaVisible('/crm/agendas', f))
  assert.ok(!pestanaVisible('/crm/fathom-revision', f))
  assert.ok(pestanaVisible('/ventas/pagos', f))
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
    cobros: [
      {
        id: `q${id}`,
        payment_reference: null,
        gross_amount: 500,
        status: 'collected',
        collected_at: '2026-12-06T10:00:00Z',
      },
    ],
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

test('su dinero: el cobro cuenta cuando entra, y la devolución de Stripe resta', () => {
  const rango = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T22:00:00Z') }
  const cobro = (id, ref, importe, dia) => ({
    id,
    payment_reference: ref,
    gross_amount: importe,
    status: 'collected',
    collected_at: `2026-${dia}T10:00:00Z`,
  })
  const venta = (id, dia, cobros, cuenta = true) => ({
    id,
    contact_id: id,
    appointment_id: null,
    sale_date: `2026-${dia}`,
    gross_amount: 2000,
    cuenta,
    cobros,
  })
  const pago = (payment_id, amount, dia, extra = {}) => ({
    payment_id,
    charge_id: null,
    amount,
    refunded_amount: 0,
    refunded_at: null,
    currency: 'eur',
    fx_rate_to_eur: 1,
    status: 'succeeded',
    paid_at: `2026-${dia}T10:00:00Z`,
    ...extra,
  })
  const ventas = [
    venta('nueva', '12-05', [cobro('1', 'p1', 1000, '12-05')]),
    venta('vieja', '11-05', [cobro('2', null, 300, '11-05'), cobro('3', null, 300, '12-06')]),
    venta('reserva', '12-07', [], false),
  ]
  const r = dineroDelPeriodo(ventas, [pago('p1', 1000, '12-05'), pago('de-otra', 9999, '12-05')], rango)
  assert.equal(r.cierres, 1)
  assert.equal(r.vendido, 2000)
  assert.equal(r.cobrado, 1300, 'el pago de otra persona no entra')
  assert.equal(r.medio, 1000)
  const conDevolucion = [pago('p1', 1000, '12-05', { refunded_amount: 400, refunded_at: '2026-12-10T10:00:00Z' })]
  assert.equal(dineroDelPeriodo(ventas, conDevolucion, rango).cobrado, 900)
})

test('comisión futura: solo la suya, de las ventas del periodo, y el impago sin mes', () => {
  const f = (userId, saleId, amount, dueDate, estado = 'pending') => ({ userId, saleId, amount, dueDate, estado })
  assert.deepEqual(
    comisionFutura(
      [
        f('yo', 's1', 50, '2027-01-10'),
        f('yo', 's1', 20, '2026-12-01', 'overdue'),
        f('otra', 's1', 99, '2027-01-10'),
        f('yo', 's2', 70, '2027-01-10'),
      ],
      'yo',
      new Set(['s1'])
    ),
    { total: 70, meses: [{ mes: '2027-02', importe: 50 }] }
  )
})

test('comisiones cliente a cliente: cada mes suma lo mismo que «Mes a mes»', () => {
  const fila = (id, status, importe, pago, extra = {}) => ({
    id,
    sale_id: `s${id}`,
    collection_id: `c${id}`,
    user_id: 'yo',
    participant_type: 'setter',
    percent: 5,
    base_amount: importe * 20,
    commission_amount: importe,
    direction: 'positive',
    status,
    liquidation_month: pago,
    created_at: '2026-12-10T10:00:00Z',
    sales: { contacts: { full_name: `Cliente ${id}` } },
    collections: { collected_at: '2026-12-10T10:00:00Z' },
    ...extra,
  })
  const cuota = (id, amount, dueDate, estado = 'pending', extra = {}) => ({
    installmentId: id,
    saleId: 's1',
    contact: 'Cliente 1',
    userId: 'yo',
    userName: 'Yo',
    participantType: 'setter',
    base: amount * 20,
    percent: 5,
    amount,
    dueDate,
    estado,
    source: 'installment',
    tipo: 'recurrente',
    ...extra,
  })
  const filas = [
    fila('1', 'pending', 50, '2027-01-01'),
    fila('2', 'approved', 90, '2027-01-01'),
    fila('3', 'approved', 15, '2027-01-01', { direction: 'negative' }),
    fila('4', 'liquidated', 65, '2026-12-01'),
    fila('5', 'cancelled', 999, '2027-01-01'),
  ]
  const futuras = [
    cuota('f1', 35, '2027-01-02'),
    cuota('f2', 35, '2026-12-01', 'overdue'),
    cuota('f3', 0, '2027-01-02', 'pending', { exento: true }),
  ]
  const detalle = detallePersonal(filas, futuras)
  assert.equal(detalle.length, 6, 'ni la cancelada ni la exenta salen')
  for (const m of construirResumenMensual(filas, futuras, filas, new Date('2026-12-28T10:00:00Z'))) {
    const suma = detalle.filter((f) => f.mes === m.month).reduce((t, f) => t + f.importe, 0)
    assert.equal(suma, m.total, m.month)
  }
  const de = (estado) => detalle.filter((f) => f.estado === estado)
  assert.equal(de('impago')[0].mes, null, 'un impago no tiene mes hasta que pague')
  assert.equal(de('descuento')[0].importe, -15)
  assert.equal(de('futura')[0].mes, '2027-02', 'se cobra el mes siguiente a que pague el cliente')
})

test('Mis ventas y Mis comisiones: la setter solo pide y ve lo suyo', () => {
  const ventas = readFileSync('app/[tenant]/ventas/registro/page.tsx', 'utf8')
  assert.match(ventas, /setSales\(\(salesRes\.data as SaleWithRelations\[\]\)\.filter\(esMia\)\)/)
  assert.match(ventas, /\.eq\('user_id', miId\)/)
  assert.match(ventas, /!esColab && !esSetter && salesByChannel/)
  const suya = readFileSync('components/commissions/MisComisiones.tsx', 'utf8')
  assert.doesNotMatch(suya, /userName|participantType|link_templates|Todo el equipo/)
})

test('setter, closer y colaboradora ven todo lo de sus leads y nada de los demás', () => {
  const quien = (role, extra = {}) => ({ userId: 'yo', role, isSuperAdmin: false, ...extra })
  const venta = (f) => ({ setter_id: 's2', closer_id: 'c2', contact_id: 'p1', ...f })
  for (const role of ['setter', 'closer', 'affiliate']) {
    assert.ok(esAjena(quien(role), venta(), null), `${role}: de otros`)
    assert.ok(esAjena(quien(role), venta({ setter_id: null, closer_id: null }), null), `${role}: sin dueño no es suya`)
    assert.ok(!esAjena(quien(role), venta({ setter_id: 'yo' }), null), `${role}: como setter`)
    assert.ok(!esAjena(quien(role), venta({ closer_id: 'yo' }), null), `${role}: como closer`)
    assert.ok(!esAjena(quien(role), venta(), new Set(['p1'])), `${role}: contacto captado`)
    assert.ok(esAjena(quien(role), venta(), new Set(['p9'])), `${role}: captado por otra`)
  }
  // El fallo real: un closer con ficha de colaboradora perdía sus propios cierres.
  assert.ok(!esAjena(quien('closer'), venta({ closer_id: 'yo' }), new Set(['p9'])))
  assert.ok(!esAjena(quien('closer'), venta({ closer_id: 'yo' }), new Set()), 'aunque falle la lectura de su ficha')
  for (const role of ['admin', 'director', 'manager', 'cobros', 'csm'])
    assert.ok(!esAjena(quien(role), venta(), null), role)
  assert.ok(!esAjena(quien('setter', { isSuperAdmin: true }), venta(), null))

  const ruta = (r) => readFileSync(new URL(`../app/api/[tenant]/evergreen/${r}/route.ts`, import.meta.url), 'utf8')
  assert.match(ruta('finanzas/control-pagos'), /ventas\.rows\.filter\(\(v\) => !esAjena\(auth, v, atribuidos\)\)/)
  for (const r of [
    'sales/[id]/follow-ups',
    'documents/state',
    'contracts/student',
    'sales/payment-proof-url',
    'sales/complete-reservation',
  ])
    assert.match(ruta(r), /await esVentaAjena\(\w+, t, /, r)
  assert.match(ruta('fathom-revision'), /ROLES_SOLO_LO_SUYO\.includes\(session\.role/)
  assert.match(ruta('fathom-revision'), /requirePantalla\(tenant, '\/crm\/fathom-revision'\)/)
  for (const r of ['informe', 'informe/guardados', 'contenido', 'checklist'])
    assert.doesNotMatch(ruta(`lanzamiento/${r}`), /requireTenant\(/, r)
  for (const r of ['parte', 'tracking/calidad']) assert.match(ruta(r), /!isLeadership\(/, r)
})

test('todas las pantallas de leads y ventas recortan con la misma regla', () => {
  const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
  for (const p of [
    'app/[tenant]/ventas/registro/page.tsx',
    'app/[tenant]/ventas/reservas/page.tsx',
    'app/[tenant]/crm/agendas/page.tsx',
    'app/[tenant]/crm/seguimiento/page.tsx',
    'app/[tenant]/analitica/embudo/page.tsx',
    'app/[tenant]/analitica/ranking/page.tsx',
    'components/crm/ContactsAllView.tsx',
  ]) {
    assert.match(leer(p), /await filtroDeLoMio\(supabase, tenantId, sesion\)/, p)
    assert.match(leer(p), /\.filter\(esMia\)/, p)
  }
  assert.ok(!isAllowedLocation(allowedPrefixesFor('affiliate', null, LISTA_ANTIGUA), '/crm/fathom-revision'))
})
