import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { clientesConAcceso, diasEntre } from '../lib/conexiones-app/acceso.ts'
import { claveDeCabecera, hashDeClave, nuevaClave } from '../lib/conexiones-app/clave.ts'
import { responderConexionApp } from '../lib/conexiones-app/mcp.ts'
import { conexionDeCabecera, leerClientes } from '../lib/conexiones-app/servidor.ts'
import { businessToday, addDaysYmd } from '../lib/dates/business.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const HOY = '2026-06-20'
const venta = (extra) => ({
  id: 'v',
  status: 'active',
  email: 'ana@ejemplo.test',
  reservaAbierta: false,
  esBaja: false,
  accesoRetirado: false,
  debeDesde: null,
  ...extra,
})
const uno = (ventas, financiera = new Map()) => clientesConAcceso(ventas, financiera, HOY).clientes[0]

test('cada estado de venta da su estado de acceso', () => {
  assert.equal(uno([venta()]).estado, 'al_dia')
  assert.equal(uno([venta({ status: 'partial_refund' })]).estado, 'al_dia')
  assert.equal(uno([venta({ status: 'refunded' })]).estado, 'devolucion')
  assert.equal(uno([venta({ status: 'cancelled' })]).estado, 'cancelacion')
  assert.equal(uno([venta({ status: 'chargeback' })]).estado, 'contracargo')
  assert.equal(uno([venta({ reservaAbierta: true })]).estado, 'reserva')
  assert.deepEqual(uno([venta({ debeDesde: '2026-06-09' })]), {
    email: 'ana@ejemplo.test',
    estado: 'impago',
    dias_impago: 11,
    acceso_retirado: false,
  })
})

test('una venta viva pesa más que una baja, y deber en una pesa más que estar al día en otra', () => {
  const baja = venta({ status: 'refunded', email: ' ANA@ejemplo.test ' })
  assert.equal(uno([baja, venta()]).estado, 'al_dia')
  assert.equal(uno([venta(), baja]).estado, 'al_dia')
  assert.equal(uno([venta(), venta({ debeDesde: '2026-06-01' })]).estado, 'impago')
  assert.equal(clientesConAcceso([baja, venta()], new Map(), HOY).clientes.length, 1)
})

test('el impago con la financiera cuenta, pero no resucita una venta devuelta', () => {
  const financiera = new Map([['ana@ejemplo.test', '2026-06-15']])
  assert.equal(uno([venta()], financiera).dias_impago, 5)
  assert.equal(uno([venta({ status: 'refunded' })], financiera).estado, 'devolucion')
})

test('sin email no se inventa a nadie: se cuenta aparte', () => {
  const r = clientesConAcceso([venta({ email: null }), venta({ email: 'no-es-email' })], new Map(), HOY)
  assert.deepEqual(r, { clientes: [], sinEmail: 2 })
  assert.equal(diasEntre('2026-06-21', HOY), 0)
})

test('la clave tiene forma propia y no se confunde con un token OAuth', () => {
  const clave = nuevaClave()
  assert.equal(claveDeCabecera(`Bearer ${clave}`), clave)
  assert.equal(claveDeCabecera('Bearer eyJhbGciOi.J.x'), null)
  assert.equal(claveDeCabecera(null), null)
  assert.match(hashDeClave(clave), /^[0-9a-f]{64}$/)
  assert.notEqual(nuevaClave(), clave)
})

// Doble de PostgREST: aplica de verdad los filtros, para que quitar uno haga fallar la prueba.
function falsa(tablas, { falla } = {}) {
  const valor = (fila, col) => col.split('.').reduce((o, k) => o?.[k], fila)
  return {
    from(tabla) {
      let filas = [...(tablas[tabla] ?? [])]
      let rango = null
      let cambio = null
      const q = {
        select: () => q,
        order: () => q,
        returns: () => q,
        update: (v) => ((cambio = v), q),
        eq: (c, v) => ((filas = filas.filter((f) => valor(f, c) === v)), q),
        neq: (c, v) => ((filas = filas.filter((f) => valor(f, c) !== v)), q),
        is: (c, v) => ((filas = filas.filter((f) => (valor(f, c) ?? null) === v)), q),
        not: (c, _op, v) => ((filas = filas.filter((f) => (valor(f, c) ?? null) !== v)), q),
        in: (c, vs) => ((filas = filas.filter((f) => vs.includes(valor(f, c)))), q),
        like: (c, v) => ((filas = filas.filter((f) => valor(f, c).startsWith(v.slice(0, -1)))), q),
        lt: (c, v) => ((filas = filas.filter((f) => valor(f, c) < v)), q),
        range: (a, b) => ((rango = [a, b]), q),
        maybeSingle: () => ((q.unica = true), q),
        then(ok, ko) {
          const error = falla === tabla ? { message: 'caída' } : null
          if (cambio && !error) filas.forEach((f) => Object.assign(f, cambio))
          const data = error ? null : q.unica ? (filas[0] ?? null) : rango ? filas.slice(rango[0], rango[1] + 1) : filas
          return Promise.resolve({ data, error }).then(ok, ko)
        },
      }
      return q
    },
  }
}

const A = 'tenant-a'
const B = 'tenant-b'
const fila = (id, tenant_id, email, extra = {}) => ({
  id,
  tenant_id,
  status: 'active',
  product_id: 'p1',
  gross_amount: 300,
  access_email: null,
  reservation_completed_at: null,
  course_access_granted_at: null,
  course_access_revoked_at: null,
  payment_plans: null,
  contacts: { email },
  ...extra,
})
const conexion = (extra = {}) => ({ id: 'c', tenant_id: A, producto_ids: null, ultimo_uso_at: null, ...extra })

test('solo salen clientes de la subcuenta de la clave y del producto elegido', async () => {
  const sb = falsa({
    sales: [
      fila('1', A, 'uno@ejemplo.test'),
      fila('2', A, 'dos@ejemplo.test', { product_id: 'p2' }),
      fila('3', B, 'otra@ejemplo.test'),
    ],
  })
  assert.deepEqual(
    (await leerClientes(sb, conexion())).clientes.map((c) => c.email),
    ['dos@ejemplo.test', 'uno@ejemplo.test']
  )
  assert.deepEqual(
    (await leerClientes(sb, conexion({ producto_ids: ['p2'] }))).clientes.map((c) => c.email),
    ['dos@ejemplo.test']
  )
})

test('una cuota marcada impagada cuyo dinero ya entró no es impago (MONEY D14)', async () => {
  const vencida = addDaysYmd(businessToday(), -12)
  const cuota = (sale_id) => ({
    id: `q${sale_id}`,
    sale_id,
    tenant_id: A,
    due_date: vencida,
    expected_gross_amount: 300,
    status: 'overdue',
    is_monitoring: false,
  })
  const sb = falsa({
    sales: [fila('1', A, 'pago@ejemplo.test'), fila('2', A, 'debe@ejemplo.test')],
    sale_expected_installments: [cuota('1'), cuota('2')],
    collections: [
      { sale_id: '1', tenant_id: A, gross_amount: 300, status: 'collected', expected_installment_id: null },
    ],
  })
  const { clientes } = await leerClientes(sb, conexion())
  assert.deepEqual(
    clientes.map((c) => [c.email, c.estado, c.dias_impago]),
    [
      ['debe@ejemplo.test', 'impago', 12],
      ['pago@ejemplo.test', 'al_dia', 0],
    ]
  )
})

test('manda lo que el equipo decidió al revisar el impago (MONEY D15)', async () => {
  const hoy = businessToday()
  const cuota = { tenant_id: A, expected_gross_amount: 300, status: 'overdue', is_monitoring: false }
  const casos = {
    cobrar: ['Debe pagarla', 'impago'],
    tarde: ['Pagará más tarde — en enero', 'al_dia'],
    plan: ['Se acordó otro plan', 'al_dia'],
    nocobrar: ['No cobrar', 'al_dia'],
    baja: ['Es baja', 'cancelacion'],
  }
  const nota = (sale_id, texto, dia) => ({
    sale_id,
    tenant_id: A,
    note: `Revisión: ${texto}`,
    created_at: `${addDaysYmd(hoy, dia)}T10:00:00Z`,
  })
  const ids = [...Object.keys(casos), 'vieja']
  const sb = falsa({
    sales: ids.map((id) => fila(id, A, `${id}@ejemplo.test`)),
    sale_expected_installments: ids.map((id) => ({
      ...cuota,
      id: `q${id}`,
      sale_id: id,
      due_date: addDaysYmd(hoy, -20),
    })),
    payment_follow_ups: [
      ...Object.entries(casos).map(([id, [texto]]) => nota(id, texto, -5)),
      nota('vieja', 'Pagará más tarde', -40), // decidido antes de que venciera esta cuota: no la cubre
    ],
  })
  const estado = Object.fromEntries(
    (await leerClientes(sb, conexion())).clientes.map((c) => [c.email.split('@')[0], c.estado])
  )
  assert.deepEqual(estado, {
    ...Object.fromEntries(Object.entries(casos).map(([id, [, e]]) => [id, e])),
    vieja: 'impago',
  })
})

test('si cualquier lectura falla se lanza: nunca una lista a medias', async () => {
  for (const falla of [
    'sales',
    'sale_expected_installments',
    'recovery_cases',
    'sequra_delinquent_customers',
    'payment_follow_ups',
  ]) {
    await assert.rejects(
      leerClientes(falsa({ sales: [fila('1', A, 'a@ejemplo.test')] }, { falla }), conexion()),
      /caída/
    )
  }
})

test('clave revocada, desconocida o de subcuenta inactiva no entra; la válida anota el uso', async () => {
  const clave = nuevaClave()
  const registro = (extra) => ({
    ...conexion(),
    clave_hash: hashDeClave(clave),
    revocada_at: null,
    tenants: { status: 'active' },
    ...extra,
  })
  const probar = (c, k = clave) => conexionDeCabecera(falsa({ conexiones_app: [c] }), `Bearer ${k}`)
  const buena = registro()
  assert.equal((await probar(buena)).tenant_id, A)
  assert.ok(buena.ultimo_uso_at)
  assert.equal(await probar(registro({ revocada_at: '2026-01-01' })), null)
  assert.equal(await probar(registro({ tenants: { status: 'suspended' } })), null)
  assert.equal(await probar(registro(), nuevaClave()), null)
  await assert.rejects(conexionDeCabecera(falsa({}, { falla: 'conexiones_app' }), `Bearer ${clave}`), /comprobar/)
})

test('la migración no deja la tabla a tiro del navegador y la clave no se guarda', () => {
  const sql = leer('supabase/migrations/20261225120000_conexiones_app.sql')
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.conexiones_app FROM PUBLIC, anon, authenticated/)
  const alta = leer('app/api/[tenant]/evergreen/conexiones-app/route.ts')
  assert.match(alta, /if \(!t\.administraTenant\)/)
  assert.match(alta, /clave_hash: hashDeClave\(clave\)/)
})

test('en el MCP la clave se atiende antes del OAuth y solo permite una herramienta', async () => {
  const ruta = leer('app/api/mcp/route.ts')
  assert.ok(ruta.indexOf('return atenderConexionApp(request, id, body)') < ruta.indexOf('await autenticar(request)'))
  const clave = nuevaClave()
  const sb = falsa({
    conexiones_app: [
      { ...conexion(), clave_hash: hashDeClave(clave), revocada_at: null, tenants: { status: 'active' } },
    ],
    sales: [fila('1', A, 'uno@ejemplo.test'), fila('3', B, 'otra@ejemplo.test')],
  })
  const pedir = (metodo, params, k = clave) => responderConexionApp(`Bearer ${k}`, metodo, params, sb)
  assert.deepEqual(
    (await pedir('tools/list')).resultado.tools.map((h) => h.name),
    ['client_access']
  )
  const datos = JSON.parse((await pedir('tools/call', { name: 'client_access' })).resultado.content[0].text)
  assert.deepEqual(
    datos.clientes.map((c) => c.email),
    ['uno@ejemplo.test']
  )
  for (const name of ['query_db', 'write_db', 'list_sales']) {
    assert.equal((await pedir('tools/call', { name, arguments: { sql: 'select 1' } })).tipo, 'no_permitido')
  }
  assert.equal((await pedir('tools/list', {}, nuevaClave())).tipo, 'sin_acceso')
})
