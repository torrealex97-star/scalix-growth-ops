import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildContactTimeline, grupoDeEvento } from '../lib/contact-timeline.ts'
import { enlaceLlamada, numeroWhatsapp } from '../lib/crm/enlaces-contacto.ts'
import { estadoDeHechos, estadoReal, opcionesDeEstado } from '../lib/crm/estado-real.ts'
import { esIntento } from '../lib/crm/intentos.ts'
import { bloquesDeMensajes } from '../lib/crm/mensajes-actividad.ts'
import { puedeEditarContacto, puedeVerMensajes, ROLES_LEEN_RESPUESTAS_CONTACTO } from '../lib/crm/permisos-contacto.ts'
import { recogerVueltaALista, recordarLista } from '../lib/crm/vuelta-lista.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const cita = (status, dia = '01') => ({ status, appointment_datetime: `2026-12-${dia}T10:00:00Z` })
const venta = (status, method = 'unico', reservation_completed_at = null) => ({
  status,
  reservation_completed_at,
  payment_plans: { method },
})

test('el estado sale de las ventas: una reserva abierta no es venta y una devuelta tampoco', () => {
  assert.equal(estadoDeHechos([cita('show')], [venta('active')]), 'venta')
  assert.equal(estadoDeHechos([], [venta('partial_refund')]), 'venta')
  assert.equal(estadoDeHechos([cita('show')], [venta('active', 'reserva')]), 'reserva')
  assert.equal(estadoDeHechos([], [venta('active', 'reserva', '2026-12-02')]), 'venta')
  for (const s of ['refunded', 'chargeback', 'cancelled']) {
    assert.equal(estadoDeHechos([cita('show')], [venta(s)]), 'asistio', s)
    assert.equal(estadoDeHechos([], [venta(s)]), null, s)
  }
})

test('el estado sale de las citas cuando no hay venta', () => {
  assert.equal(estadoDeHechos([cita('scheduled')], []), 'agendado')
  assert.equal(estadoDeHechos([cita('no_show')], []), 'no_asistio')
  // Faltó y volvió a agendar: manda la cita más reciente, venga en el orden que venga.
  assert.equal(estadoDeHechos([cita('no_show', '01'), cita('scheduled', '09')], []), 'agendado')
  assert.equal(estadoDeHechos([cita('show', '01'), cita('cancelled', '09')], []), 'asistio')
  assert.equal(estadoDeHechos([cita('cancelled'), cita('rescheduled')], []), null)
  assert.equal(estadoDeHechos([], []), null)
})

test('el descarte a mano manda; sin hechos vale lo guardado', () => {
  assert.equal(estadoReal('descartado', 'venta'), 'descartado')
  assert.equal(estadoReal('registrado', 'venta'), 'venta')
  assert.equal(estadoReal('llamado', null), 'llamado')
  assert.equal(estadoReal('inventado', null), 'registrado')
})

test('con una venta o una cita solo se puede descartar', () => {
  const valores = (g, h) => opcionesDeEstado(g, h).map((o) => o.value)
  assert.deepEqual(valores('registrado', 'venta'), ['venta', 'descartado'])
  assert.deepEqual(valores('descartado', 'venta'), ['descartado', 'registrado'])
  assert.ok(!valores('registrado', null).includes('venta'))
  // Un estado antiguo que ya no se pone a mano sigue viéndose.
  assert.equal(valores('cliente', null)[0], 'cliente')
})

test('un intento es una llamada o un mensaje saliente, no una reagenda automática', () => {
  assert.equal(esIntento({ direction: 'saliente', result: 'no_contesta', notes: null }), true)
  assert.equal(esIntento({ direction: 'saliente', result: 'cita_agendada', notes: 'Agenda el lunes' }), true)
  assert.equal(esIntento({ direction: 'entrante', result: 'contactado', notes: null }), false)
  assert.equal(esIntento({ direction: 'saliente', result: 'cita_agendada', notes: 'Reagendada de 1 a 2' }), false)
})

test('los mensajes se agrupan por conversación y día, en orden', () => {
  const m = (id, sent_at) => ({ id, direction: 'entrante', body: id, sent_at })
  const bloques = bloquesDeMensajes([
    {
      id: 'c1',
      channel: 'whatsapp',
      conversation_messages: [
        m('b', '2026-12-02T12:00:00Z'),
        m('a', '2026-12-02T10:00:00Z'),
        m('z', '2026-12-05T10:00:00Z'),
      ],
    },
  ])
  assert.deepEqual(
    bloques.map((b) => b.mensajes.map((x) => x.id)),
    [['a', 'b'], ['z']]
  )
  assert.equal(bloques[0].canal, 'WhatsApp')
  const eventos = buildContactTimeline(
    [],
    [],
    [],
    [],
    [
      {
        id: '1',
        type: 'llamada',
        direction: 'saliente',
        result: 'no_contesta',
        notes: null,
        created_at: '2026-12-03T10:00:00Z',
        author: 'Persona A',
      },
    ],
    [],
    {
      conversaciones: [{ id: 'c1', channel: 'instagram', conversation_messages: [m('a', '2026-12-02T10:00:00Z')] }],
    }
  )
  assert.deepEqual(eventos.map(grupoDeEvento), ['mensajes', 'llamadas'])
  assert.equal(eventos[1].title, 'Llamada · No contesta')
  assert.equal(grupoDeEvento({ type: 'activity', canal: 'whatsapp' }), 'mensajes')
})

test('WhatsApp solo se ofrece con prefijo de país', () => {
  assert.equal(numeroWhatsapp('+34 600 000 002'), '34600000002')
  assert.equal(numeroWhatsapp('0034600000002'), '34600000002')
  assert.equal(numeroWhatsapp('600000002'), null)
  assert.equal(numeroWhatsapp(null), null)
  assert.equal(enlaceLlamada('+34 600 000 002'), 'tel:+34600000002')
  assert.equal(enlaceLlamada(''), null)
})

test('permisos: la colaboradora lee y el equipo comercial trabaja', () => {
  for (const r of ['admin', 'director', 'manager', 'setter', 'closer', 'triager', 'cold_caller'])
    assert.ok(puedeEditarContacto(r), r)
  for (const r of ['affiliate', 'csm', 'editor', 'gestoria', 'marketing', null]) assert.ok(!puedeEditarContacto(r), r)
  assert.ok(!puedeVerMensajes('affiliate') && !puedeVerMensajes('triager') && !puedeVerMensajes('csm'))
  assert.ok(!ROLES_LEEN_RESPUESTAS_CONTACTO.includes('affiliate'))
})

test('editar y leer respuestas comprueban con la sesión que esa persona ve el contacto', () => {
  const patch = leer('app/api/[tenant]/evergreen/contacts/[id]/route.ts')
  const guarda = patch.indexOf('puedeEditarContacto(t.role)')
  const visible = patch.indexOf('await createSessionClient()')
  assert.ok(guarda > 0 && visible > guarda && visible < patch.indexOf('.update(patch)'))
  const forms = leer('app/api/[tenant]/evergreen/contacts/[id]/form-responses/route.ts')
  assert.ok(forms.indexOf('await createClient(') < forms.indexOf(".from('form_responses')"))
  assert.match(forms, /audience !== 'empleados'/)
})

test('el permiso extra no abre el módulo de formularios', () => {
  assert.match(leer('lib/forms/admin.ts'), /write \? WRITE_ROLES : \[\.\.\.READ_ROLES, \.\.\.rolesLecturaExtra\]/)
  assert.match(leer('lib/forms/admin.ts'), /READ_ROLES = \['admin', 'director', 'manager', 'marketing', 'csm'\]/)
})

test('el estado se calcula en el servidor y no devuelve importes ni vendedores', () => {
  const src = leer('app/api/[tenant]/evergreen/contacts/estados/route.ts')
  assert.doesNotMatch(src, /gross_amount|closer_id|setter_id/)
  assert.equal(src.match(/\.eq\('tenant_id', t\.tenantId\)/g).length, 4)
})

test('volver a la lista la deja como estaba, una sola vez', () => {
  const datos = new Map()
  const almacen = {
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => datos.set(k, v),
    removeItem: (k) => datos.delete(k),
  }
  const v = {
    q: 'ana',
    estado: 'asistio',
    seguimiento: 'all',
    canal: 'all',
    calientes: false,
    porVsl: true,
    campo: 'all',
    paginas: 3,
    scroll: 900,
  }
  recordarLista('demo', v, almacen)
  assert.equal(recogerVueltaALista('otra', almacen), null)
  assert.deepEqual(recogerVueltaALista('demo', almacen), v)
  assert.equal(recogerVueltaALista('demo', almacen), null)
})

test('la lista de contactos pagina: la base de datos corta en 1.000 sin avisar', () => {
  assert.match(leer('components/crm/ContactsAllView.tsx'), /fetchAllRows<ContactRow>/)
})
