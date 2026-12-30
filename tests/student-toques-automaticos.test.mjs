import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { TOQUES, calendarioToques, fechaDeToque, fechaInicioCliente, planificarToques } from '../lib/students/toques.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

const clienteBase = (extra = {}) => ({
  formacionId: 'f1',
  programa: 'Programa X',
  cohorte: 'Enero',
  startDate: '2026-12-20',
  createdAt: '2026-12-20T10:00:00.000Z',
  autoTouchesActivo: true,
  email: 'ana@example.test',
  nombreContacto: 'Ana',
  hubVisible: true,
  hubToken: 'token-1',
  ...extra,
})

test('P7-bis: día 1 es la fecha de inicio, día 3 inicio + 2 y día 7 inicio + 6', () => {
  assert.equal(TOQUES.length, 3)
  assert.equal(fechaDeToque('2026-12-20', 'day_1'), '2026-12-20')
  assert.equal(fechaDeToque('2026-12-20', 'day_3'), '2026-12-22')
  assert.equal(fechaDeToque('2026-12-20', 'day_7'), '2026-12-26')
  assert.deepEqual(
    calendarioToques('2026-12-20').map((t) => [t.clave, t.fecha]),
    [
      ['day_1', '2026-12-20'],
      ['day_3', '2026-12-22'],
      ['day_7', '2026-12-26'],
    ]
  )
})

test('P7-bis: sin fecha de inicio usa el día de creación; sin fecha válida no planifica', () => {
  assert.equal(fechaInicioCliente({ startDate: null, createdAt: '2026-12-20T23:30:00.000Z' }), '2026-12-20')
  assert.equal(fechaInicioCliente({ startDate: '2026-13-99', createdAt: '2026-12-20T10:00:00.000Z' }), '2026-12-20')
  assert.equal(fechaInicioCliente({ startDate: null, createdAt: null }), null)
  const r = planificarToques({
    hoy: '2026-12-20',
    globalActivo: true,
    clientes: [clienteBase({ startDate: null, createdAt: '' })],
  })
  assert.equal(r.pendientes.length, 0)
  assert.equal(r.motivos[0]?.motivo, 'sin_fecha_inicio')
})

test('P7-bis: cada día solo toca el correo que corresponde y una sola vez', () => {
  const clientes = [clienteBase()]
  const dia = (hoy) => planificarToques({ hoy, globalActivo: true, clientes }).pendientes.map((p) => p.clave)
  assert.deepEqual(dia('2026-12-20'), ['day_1'])
  assert.deepEqual(dia('2026-12-21'), [])
  assert.deepEqual(dia('2026-12-22'), ['day_3'])
  assert.deepEqual(dia('2026-12-26'), ['day_7'])
  assert.deepEqual(dia('2026-12-27'), [])
  const ya = new Set(['f1:day_1'])
  assert.deepEqual(planificarToques({ hoy: '2026-12-20', globalActivo: true, clientes, yaEnviados: ya }).pendientes, [])
})

test('P7-bis fail-closed: global apagado, opt-out del cliente, sin email o hub no visible no envían', () => {
  assert.equal(
    planificarToques({ hoy: '2026-12-20', globalActivo: false, clientes: [clienteBase()] }).pendientes.length,
    0
  )
  assert.equal(
    planificarToques({ hoy: '2026-12-20', globalActivo: true, clientes: [clienteBase({ autoTouchesActivo: false })] })
      .pendientes.length,
    0
  )
  const sinEmail = planificarToques({ hoy: '2026-12-20', globalActivo: true, clientes: [clienteBase({ email: null })] })
  assert.equal(sinEmail.pendientes.length, 0)
  assert.equal(sinEmail.motivos[0]?.motivo, 'sin_email')
  const sinHub = planificarToques({
    hoy: '2026-12-20',
    globalActivo: true,
    clientes: [clienteBase({ hubVisible: false })],
  })
  assert.equal(sinHub.pendientes.length, 0)
  assert.equal(sinHub.motivos[0]?.motivo, 'hub_no_visible')
  assert.equal(
    planificarToques({ hoy: 'no-es-fecha', globalActivo: true, clientes: [clienteBase()] }).pendientes.length,
    0
  )
})

test('P7-bis: el pendiente lleva plantilla, remitente y enlace al hub del cliente', () => {
  const r = planificarToques({ hoy: '2026-12-20', globalActivo: true, clientes: [clienteBase({ nombreContacto: '' })] })
  assert.equal(r.pendientes.length, 1)
  const p = r.pendientes[0]
  assert.equal(p.plantilla, 'student_touch_day_1')
  assert.equal(p.email, 'ana@example.test')
  assert.equal(p.nombre, 'cliente')
  assert.equal(p.hubToken, 'token-1')
  assert.equal(p.programa, 'Programa X')
})

test('P7-bis migración: default apagado, unique por toque, RLS restrictiva y sin grants', async () => {
  const mig = await leer('supabase/migrations/20261227140000_student_auto_touches.sql')
  assert.match(mig, /student_auto_touch_optouts/)
  assert.match(mig, /PRIMARY KEY \(tenant_id, formation_id\)/)
  assert.match(mig, /enabled\s+BOOLEAN NOT NULL DEFAULT false/)
  assert.match(mig, /UNIQUE \(tenant_id, formation_id, touch_key\)/)
  assert.match(mig, /student_auto_touch_log', 'student_auto_touch_optouts'/)
  assert.match(mig, /touch_key\s+TEXT NOT NULL CHECK \(touch_key IN \('day_1',\s*'day_3',\s*'day_7'\)\)/)
  assert.match(mig, /ENABLE ROW LEVEL SECURITY/)
  assert.match(mig, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(mig, /AS RESTRICTIVE FOR ALL/)
  assert.match(mig, /auth_tenant_ids\(\)/)
})

test('P7-bis cableado: cron existente, API autorizada, pantalla y plantillas editables', async () => {
  const cron = await leer('app/api/[tenant]/evergreen/cron/reminders/route.ts')
  assert.match(cron, /ejecutarToquesAutomaticos\(sb, tenantId/)
  const api = await leer('app/api/[tenant]/evergreen/students/auto-touches/route.ts')
  assert.match(api, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(api, /scope === 'global'/)
  assert.match(api, /guardarAjusteCliente/)
  const page = await leer('app/[tenant]/students/toques/page.tsx')
  assert.match(page, /Toques automáticos/)
  assert.match(page, /Activar en general/)
  assert.match(page, /Por cliente/)
  // Toques automáticos salió del menú departamental: se llega desde el lugar único de Automatizaciones.
  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/automatizaciones'/)
  const automatizaciones = await leer('app/[tenant]/automatizaciones/page.tsx')
  assert.match(automatizaciones, /\/students\/toques/)
  const servidor = await leer('lib/students/toques-servidor.ts')
  assert.match(servidor, /reclamarToque/)
  assert.match(servidor, /status: 'sending'/)
  assert.match(servidor, /sendEmail\(/)
  assert.match(servidor, /student_auto_touch_settings/)
  assert.doesNotMatch(servidor, /console\.log/)
})
