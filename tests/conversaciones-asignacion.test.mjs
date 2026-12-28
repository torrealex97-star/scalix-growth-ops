import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ambitoDe, puedeAsignar, puedeAsignarLibres } from '../lib/conversaciones/asignacion.ts'
import {
  candidatasDeAgenda,
  datosEscritos,
  unirChatDeLaAgenda,
  vincularPorDatoEscrito,
} from '../lib/conversaciones/vinculo.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const API = 'app/api/[tenant]/evergreen/conversaciones/'

test('una setter coge una libre o suelta la suya; nunca le quita una a otra ni reparte', () => {
  const p = (actual, nueva) => puedeAsignar({ rol: 'setter', userId: 'yo', actual, nueva })
  assert.equal(p(null, 'yo'), true)
  assert.equal(p('yo', null), true)
  assert.equal(p('otra', 'yo'), false)
  assert.equal(p('otra', null), false)
  assert.equal(p(null, 'otra'), false)
  assert.equal(puedeAsignar({ rol: 'manager', userId: 'yo', actual: 'otra', nueva: 'yo' }), true)
})

test('todas las libres: liderazgo a cualquiera del equipo; una setter solo a sí misma y si es la única', () => {
  const ana = { id: 'ana', nombre: 'Ana', rol: 'setter' }
  const eva = { id: 'eva', nombre: 'Eva', rol: 'setter' }
  const p = (rol, userId, destino, equipo) => puedeAsignarLibres({ rol, userId, destino, equipo })
  assert.equal(p('setter', 'ana', 'ana', [ana]), true)
  assert.equal(p('setter', 'ana', 'ana', [ana, eva]), false)
  assert.equal(p('setter', 'ana', 'eva', [eva]), false)
  assert.equal(p('admin', 'jefa', 'eva', [ana, eva]), true)
  assert.equal(p('admin', 'jefa', 'de-otra-cuenta', [ana, eva]), false)
})

test('el inicio enseña las de la cuenta solo mientras la setter no lleve ninguna', () => {
  const filas = [{ assignee_id: null }, { assignee_id: 'otra' }]
  assert.deepEqual(ambitoDe(filas, 'yo'), { ambito: 'cuenta', filas, sinAsignar: 1 })
  const mia = { assignee_id: 'yo' }
  assert.deepEqual(ambitoDe([...filas, mia], 'yo'), { ambito: 'mias', filas: [mia], sinAsignar: 1 })
})

test('datos escritos: correo y teléfono con prefijo; dos distintos o sin prefijo no identifican', () => {
  assert.deepEqual(datosEscritos(['mi correo es Lola@Ejemplo.com.', 'y el +34 600 000 001']), {
    email: 'lola@ejemplo.com',
    phone: '+34600000001',
  })
  assert.deepEqual(datosEscritos(['a@ejemplo.com o b@ejemplo.com', '600 000 001']), { email: null, phone: null })
  assert.deepEqual(datosEscritos(['cobro 1.000 al mes']), { email: null, phone: null })
})

/** Doble mínimo de la base de datos: aplica de verdad los filtros, para que un filtro de menos se note. */
function base(tablas) {
  class Q {
    constructor(t) {
      this.t = t
      this.f = []
    }
    select() {
      return this
    }
    eq(c, v) {
      this.f.push((r) => r[c] === v)
      return this
    }
    is(c, v) {
      this.f.push((r) => (r[c] ?? null) === v)
      return this
    }
    limit() {
      return this
    }
    order() {
      return this
    }
    in(c, v) {
      this.f.push((r) => v.includes(r[c]))
      return this
    }
    ilike(c, patron) {
      const trozos = patron.replace(/\\(.)/g, '$1').toLowerCase().split('%')
      this.f.push((r) => {
        let desde = 0
        return trozos.every((t) => {
          const i = r[c].toLowerCase().indexOf(t, desde)
          desde = i + t.length
          return i >= 0
        })
      })
      return this
    }
    update(v) {
      this.cambio = v
      return this
    }
    insert(v) {
      tablas[this.t].push(v)
      return Promise.resolve({ error: null })
    }
    filas() {
      const r = tablas[this.t].filter((x) => this.f.every((f) => f(x)))
      if (this.cambio) r.forEach((x) => Object.assign(x, this.cambio))
      return r.map((x) => ({ ...x }))
    }
    maybeSingle() {
      return Promise.resolve({ data: this.filas()[0] ?? null, error: null })
    }
    then(ok) {
      return Promise.resolve({ data: this.filas(), error: null }).then(ok)
    }
  }
  return { from: (t) => new Q(t) }
}
const escena = (contactos, ficha = {}) => ({
  conversations: [
    {
      id: 'c1',
      tenant_id: 'A',
      contact_id: 'ig',
      contacts: { email_normalized: null, phone_normalized: null, ...ficha },
    },
  ],
  contacts: contactos,
  conversation_events: [],
})
const lola = { id: 'agenda', tenant_id: 'A', email_normalized: 'lola@ejemplo.com', merged_into: null }

test('unir: el correo que escribió es de un único contacto de la subcuenta; el registro no guarda el correo', async () => {
  const t = escena([lola])
  assert.equal(await vincularPorDatoEscrito(base(t), 'A', 'c1', ['soy lola@ejemplo.com']), 'agenda')
  assert.equal(t.conversations[0].contact_id, 'agenda')
  assert.deepEqual(t.conversation_events[0].data, { de: 'ig', a: 'agenda', metodo: 'email_exacto' })
})

test('unir: nunca con otra subcuenta, ni si hay dos candidatos, ni si la ficha ya está identificada', async () => {
  for (const t of [
    escena([{ ...lola, tenant_id: 'B' }]),
    escena([lola, { ...lola, id: 'otra' }]),
    escena([lola], { email_normalized: 'propio@ejemplo.com' }),
  ]) {
    assert.equal(await vincularPorDatoEscrito(base(t), 'A', 'c1', ['soy lola@ejemplo.com']), null)
    assert.equal(t.conversations[0].contact_id, 'ig')
    assert.equal(t.conversation_events.length, 0)
  }
})

test('asignar comprueba en el servidor que la persona es de la subcuenta', () => {
  const una = leer(`${API}[id]/route.ts`)
  const lote = leer(`${API}asignar/route.ts`)
  assert.match(una, /equipoDeConversaciones\(sb, sesion\.tenantId\)/)
  assert.ok(una.indexOf('equipo.some(') < una.indexOf('.update('), 'se comprueba antes de escribir')
  assert.match(lote, /requirePantalla\(tenant, '\/conversaciones'\)/)
  const escritura = lote.slice(lote.indexOf('.update('))
  assert.match(escritura, /\.eq\('tenant_id', c\.sesion\.tenantId\)\s*\.is\('assignee_id', null\)/)
  assert.match(leer('lib/conversaciones/equipo.ts'), /\.eq\('tenant_id', tenantId\)/)
})

test('la importación y quien contesta solo rellenan un hueco', () => {
  for (const f of ['lib/conversaciones/sincronizar.ts', `${API}[id]/responder/route.ts`])
    assert.match(leer(f), /\.update\(\{ assignee_id: [^}]+\}\)[\s\S]{0,120}\.is\('assignee_id', null\)/)
  assert.match(leer(`${API}embudo/route.ts`), /ambitoDe\(leidas, sesion\.userId\)/)
})

const conAgenda = (mensaje, extra = {}) => ({
  ...escena([{ ...lola, phone_normalized: '34600000001' }]),
  conversation_messages: [{ tenant_id: 'A', conversation_id: 'c1', direction: 'entrante', body: mensaje }],
  appointments: [{ tenant_id: 'A', contact_id: 'agenda', setter_id: 'ana' }],
  roles: [{ id: 'r', key: 'setter' }],
  tenant_members: [{ tenant_id: 'A', user_id: 'ana' }],
  users: [{ id: 'ana', full_name: 'Ana', email: null, role_id: 'r', is_active: true }],
  ...extra,
})

test('al entrar la agenda, el chat donde dio antes su correo o su teléfono pasa a su ficha y a su setter', async () => {
  for (const mensaje of ['mi correo: Lola@ejemplo.com', 'llámame al +34 600 000 001']) {
    const t = conAgenda(mensaje)
    await unirChatDeLaAgenda(base(t), 'A', 'agenda')
    assert.equal(t.conversations[0].contact_id, 'agenda', mensaje)
    assert.equal(t.conversations[0].assignee_id, 'ana', mensaje)
  }
})

test('al entrar la agenda: sin dato, con el chat de otra subcuenta o ya asignado, no se pisa nada', async () => {
  const sinDato = conAgenda('hola, soy Lola')
  await unirChatDeLaAgenda(base(sinDato), 'A', 'agenda')
  assert.equal(sinDato.conversations[0].contact_id, 'ig', 'el nombre nunca une')

  const ajena = conAgenda('lola@ejemplo.com')
  ajena.conversations[0].tenant_id = 'B'
  ajena.conversation_messages[0].tenant_id = 'B'
  await unirChatDeLaAgenda(base(ajena), 'A', 'agenda')
  assert.equal(ajena.conversations[0].contact_id, 'ig')

  const deOtra = conAgenda('lola@ejemplo.com')
  deOtra.conversations[0].assignee_id = 'eva'
  await unirChatDeLaAgenda(base(deOtra), 'A', 'agenda')
  assert.equal(deOtra.conversations[0].assignee_id, 'eva')

  // Un fallo de la base de datos no puede tumbar el webhook que trae la cita.
  await unirChatDeLaAgenda({ from: () => assert.fail('caída') }, 'A', 'agenda')
})

test('elegir a mano: una fila por persona, la más reciente, y el nombre solo ordena', () => {
  const cita = (id, contact_id, nombre, dia) => ({ id, contact_id, nombre, appointment_datetime: `2026-12-${dia}` })
  const r = candidatasDeAgenda(
    [cita('1', 'p1', 'Eva Ruiz', '20'), cita('2', 'p2', 'Lucía Gil', '10'), cita('3', 'p2', 'Lucía Gil', '12')],
    'lucia_92 lucia'.split(' ')[1]
  )
  assert.deepEqual(
    r.map((c) => [c.id, c.pista]),
    [
      ['3', true],
      ['1', false],
    ]
  )
})

test('la ruta de unir a mano: solo agendas de la subcuenta y, para una setter, solo las suyas', () => {
  const ruta = leer(`${API}[id]/agenda/route.ts`)
  assert.match(ruta, /requirePantalla\(tenant, '\/conversaciones'\)/)
  assert.match(ruta, /lidera \? q\.not\('setter_id', 'is', null\) : q\.eq\('setter_id', sesion\.userId\)/)
  assert.match(ruta, /conv\.assignee_id !== sesion\.userId/)
  const escritura = ruta.slice(ruta.indexOf('.update('))
  assert.match(escritura, /\.eq\('tenant_id', sesion\.tenantId\)/)
  for (const f of ['webhooks/calendly', 'webhooks/ghl'])
    assert.equal(leer(`app/api/[tenant]/evergreen/${f}/route.ts`).match(/await unirChatDeLaAgenda\(/g)?.length, 2, f)
})
