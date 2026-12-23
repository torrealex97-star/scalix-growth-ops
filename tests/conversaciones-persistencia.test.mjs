import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parchePorMensaje, registrarMensaje } from '../lib/conversaciones/persistir.ts'
import { normalizarMensajeGhl } from '../lib/conversaciones/ingesta.ts'

const conv = (extra = {}) => ({
  id: 'c1',
  status: 'abierta',
  snoozed_until: null,
  last_inbound_at: null,
  last_message_at: null,
  first_reply_at: null,
  unread_count: 0,
  ...extra,
})
const msg = (extra = {}) =>
  normalizarMensajeGhl({
    messageId: 'm1',
    conversationId: 'g1',
    contactId: 'k1',
    direction: 'inbound',
    messageType: 'TYPE_INSTAGRAM',
    body: 'hola',
    dateAdded: '2026-10-22T10:00:00Z',
    ...extra,
  })

test('un mensaje entrante suma no leídos, fija el último entrante y reabre lo resuelto', () => {
  const p = parchePorMensaje(conv({ status: 'resuelta', unread_count: 1 }), msg())
  assert.equal(p.status, 'abierta')
  assert.equal(p.unread_count, 2)
  assert.equal(p.last_inbound_at, '2026-10-22T10:00:00.000Z')
})

test('si la atiende la IA (pendiente), un entrante la mantiene pendiente', () => {
  assert.equal(parchePorMensaje(conv({ status: 'pendiente' }), msg()).status, 'pendiente')
})

test('una respuesta humana deja a cero los no leídos, pasa a abierta y fija la primera respuesta', () => {
  const base = conv({ status: 'pendiente', unread_count: 3, last_inbound_at: '2026-10-22T09:00:00.000Z' })
  const p = parchePorMensaje(base, msg({ messageId: 'm2', direction: 'outbound', dateAdded: '2026-10-22T10:05:00Z' }))
  assert.equal(p.status, 'abierta')
  assert.equal(p.unread_count, 0)
  assert.equal(p.first_reply_at, '2026-10-22T10:05:00.000Z')
})

test('la primera respuesta no se pisa y un saliente sin entrante previo no cuenta como respuesta', () => {
  const ya = parchePorMensaje(
    conv({ first_reply_at: '2026-10-22T08:00:00.000Z', last_inbound_at: '2026-10-22T07:00:00.000Z' }),
    msg({ direction: 'outbound' })
  )
  assert.equal(ya.first_reply_at, '2026-10-22T08:00:00.000Z')
  const frio = parchePorMensaje(conv(), msg({ direction: 'outbound' }))
  assert.equal(frio.first_reply_at, null)
})

test('un mensaje antiguo (sincronización) no retrocede las fechas', () => {
  const p = parchePorMensaje(
    conv({ last_message_at: '2026-10-22T12:00:00.000Z', last_inbound_at: '2026-10-22T12:00:00.000Z' }),
    msg()
  )
  assert.equal(p.last_message_at, '2026-10-22T12:00:00.000Z')
  assert.equal(p.last_inbound_at, '2026-10-22T12:00:00.000Z')
})

// Base en memoria mínima, con la forma del cliente de Supabase que usa registrarMensaje.
class Q {
  constructor(db, t) {
    Object.assign(this, { db, t, f: [], op: 'select', payload: null, opts: null, uno: null })
  }
  select() {
    return this
  }
  insert(v) {
    this.op = 'insert'
    this.payload = v
    return this
  }
  upsert(v, o) {
    this.op = 'upsert'
    this.payload = v
    this.opts = o
    return this
  }
  update(v) {
    this.op = 'update'
    this.payload = v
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
  maybeSingle() {
    this.uno = 'maybe'
    return this
  }
  single() {
    this.uno = 'one'
    return this
  }
  then(res, rej) {
    return Promise.resolve(this.exec()).then(res, rej)
  }
  exec() {
    const tabla = (this.db[this.t] ??= [])
    const ok = (r) => this.f.every((fn) => fn(r))
    let filas
    if (this.op === 'insert' || this.op === 'upsert') {
      // Los valores por defecto de la tabla (la BD real los pone sola).
      const porDefecto =
        this.t === 'conversations'
          ? { unread_count: 0, snoozed_until: null, last_inbound_at: null, last_message_at: null, first_reply_at: null }
          : {}
      const n = { id: crypto.randomUUID(), ...porDefecto, ...this.payload }
      const claves = this.opts?.onConflict?.split(',')
      const previa = claves && tabla.find((r) => claves.every((k) => r[k] === n[k]))
      if (previa) {
        filas = this.opts.ignoreDuplicates ? [] : (Object.assign(previa, n, { id: previa.id }), [previa])
      } else {
        tabla.push(n)
        filas = [n]
      }
    } else if (this.op === 'update') {
      filas = tabla.filter(ok)
      for (const r of filas) Object.assign(r, this.payload)
    } else filas = tabla.filter(ok)
    if (this.uno) return { data: filas[0] ?? null, error: null }
    return { data: filas, error: null }
  }
}
const cliente = (db) => ({ from: (t) => new Q(db, t) })

// Cliente con la RPC atómica de contactos, igual que la usan los webhooks.
const clienteConContactos = (db) => ({
  from: (t) => new Q(db, t),
  rpc(nombre, args) {
    assert.equal(nombre, 'contacts_get_or_create')
    const contactos = (db.contacts ??= [])
    const email = String(args.p_email ?? '')
      .trim()
      .toLowerCase()
    const phone = String(args.p_phone ?? '').replace(/\D/g, '')
    const ghl = String(args.p_ghl_contact_id ?? '').trim()
    assert.ok(email || phone || ghl, 'la RPC exige un identificador de contacto')
    let c = contactos.find(
      (x) =>
        x.tenant_id === args.p_tenant_id &&
        ((ghl && x.ghl_contact_id === ghl) ||
          (email && String(x.email ?? '').toLowerCase() === email) ||
          (phone && String(x.phone ?? '').replace(/\D/g, '') === phone))
    )
    let created = false
    if (!c) {
      c = {
        id: crypto.randomUUID(),
        tenant_id: args.p_tenant_id,
        full_name: String(args.p_full_name ?? '').trim() || 'Sin nombre',
        ghl_contact_id: ghl || null,
        email: args.p_email ?? null,
        phone: args.p_phone ?? null,
        merged_into: null,
      }
      contactos.push(c)
      created = true
    }
    return {
      select: () => ({
        maybeSingle: async () => ({
          data: { id: c.id, full_name: c.full_name, ghl_contact_id: c.ghl_contact_id ?? null, created },
          error: null,
        }),
      }),
    }
  },
})

test('registrarMensaje: crea la conversación, vincula el contacto de GHL y es idempotente', async () => {
  const db = { contacts: [{ id: 'ct1', tenant_id: 'T', ghl_contact_id: 'k1', merged_into: null }] }
  const sb = cliente(db)
  const a = await registrarMensaje(sb, 'T', msg())
  const b = await registrarMensaje(sb, 'T', msg())
  assert.equal(a.ok && a.nuevo, true)
  assert.equal(b.ok && b.nuevo, false)
  assert.equal(db.conversations.length, 1)
  assert.equal(db.conversations[0].contact_id, 'ct1')
  assert.equal(db.conversations[0].ai_mode, 'off', 'una conversación nueva nace con la IA apagada')
  assert.equal(db.conversation_messages.length, 1)
  // El reintento NO duplicó el contador de no leídos.
  assert.equal(db.conversations[0].unread_count, 1)
})

test('registrarMensaje: crea el contacto con el nombre del payload y enlaza la conversación', async () => {
  const db = {}
  const r = await registrarMensaje(
    clienteConContactos(db),
    'T',
    msg({ fullName: 'Ana García', email: 'ana@example.test' })
  )
  assert.equal(r.ok, true)
  assert.equal(db.contacts.length, 1)
  assert.equal(db.contacts[0].full_name, 'Ana García')
  assert.equal(db.contacts[0].ghl_contact_id, 'k1')
  assert.equal(db.conversations[0].contact_id, db.contacts[0].id)
})

test('registrarMensaje: completa el nombre de un contacto existente que estaba «Sin nombre»', async () => {
  const db = {
    contacts: [{ id: 'ct1', tenant_id: 'T', ghl_contact_id: 'k1', full_name: 'Sin nombre', merged_into: null }],
  }
  const r = await registrarMensaje(clienteConContactos(db), 'T', msg({ fullName: 'Ana García' }))
  assert.equal(r.ok, true)
  assert.equal(db.contacts[0].full_name, 'Ana García')
  assert.equal(db.conversations[0].contact_id, 'ct1')
})

test('registrarMensaje: enlaza una conversación existente sin contacto al recibir un mensaje', async () => {
  const db = {
    conversations: [
      {
        id: 'C1',
        tenant_id: 'T',
        source: 'ghl',
        external_id: 'g1',
        channel: 'instagram',
        status: 'abierta',
        last_inbound_at: null,
        last_message_at: null,
        first_reply_at: null,
        unread_count: 0,
        snoozed_until: null,
        labels: [],
        contact_id: null,
        contact_external_id: 'k1',
      },
    ],
  }
  const r = await registrarMensaje(clienteConContactos(db), 'T', msg({ fullName: 'Ana García' }))
  assert.equal(r.ok, true)
  const contacto = db.contacts.find((c) => c.ghl_contact_id === 'k1')
  assert.ok(contacto)
  assert.equal(db.conversations[0].contact_id, contacto.id)
  assert.equal(db.conversation_messages.length, 1)
})

test('registrarMensaje: si el payload no trae nombre, usa la ficha del contacto de GHL', async () => {
  const db = {}
  const pedidos = []
  const r = await registrarMensaje(clienteConContactos(db), 'T', msg(), {
    leerContacto: async (id) => {
      pedidos.push(id)
      return { ghlContactId: id, nombre: 'Luis Pérez', email: 'luis@example.test', phone: null }
    },
  })
  assert.deepEqual(pedidos, ['k1'])
  assert.equal(r.ok, true)
  assert.equal(db.contacts[0].full_name, 'Luis Pérez')
  assert.equal(db.conversations[0].contact_id, db.contacts[0].id)
})

test('registrarMensaje: la ficha de GHL completa el nombre sin borrar email ni teléfono del payload', async () => {
  const db = {}
  const r = await registrarMensaje(
    clienteConContactos(db),
    'T',
    msg({ email: 'ana@example.test', phone: '+34 600 111 222' }),
    {
      leerContacto: async (id) => ({ ghlContactId: id, nombre: 'Ana García', email: null, phone: null }),
    }
  )
  assert.equal(r.ok, true)
  assert.equal(db.contacts[0].full_name, 'Ana García')
  assert.equal(db.contacts[0].email, 'ana@example.test')
  assert.equal(db.contacts[0].phone, '+34 600 111 222')
})

test('registrarMensaje: si la ficha de contacto no se puede leer, guarda la conversación igual', async () => {
  const db = {}
  const r = await registrarMensaje(clienteConContactos(db), 'T', msg(), { leerContacto: async () => null })
  assert.equal(r.ok, true)
  assert.equal((db.contacts ?? []).length, 0)
  assert.equal(db.conversations[0].contact_id, null)
  assert.equal(db.conversation_messages.length, 1)
})

test('registrarMensaje: si falla la resolución del contacto en una conversación existente, guarda el mensaje', async () => {
  const db = {
    conversations: [
      {
        id: 'C1',
        tenant_id: 'T',
        source: 'ghl',
        external_id: 'g1',
        channel: 'instagram',
        status: 'abierta',
        last_inbound_at: null,
        last_message_at: null,
        first_reply_at: null,
        unread_count: 0,
        snoozed_until: null,
        labels: [],
        contact_id: null,
        contact_external_id: 'k1',
      },
    ],
  }
  const sb = {
    from: (t) => new Q(db, t),
    rpc: () => ({
      select: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'BD caída' } }) }),
    }),
  }
  const r = await registrarMensaje(sb, 'T', msg({ fullName: 'Ana García' }))
  assert.equal(r.ok, true)
  assert.equal(db.conversations[0].contact_id, null)
  assert.equal(db.conversation_messages.length, 1)
})

test('registrarMensaje: respuesta humana después del entrante actualiza estado, primera respuesta y deja auditoría', async () => {
  const db = { contacts: [] }
  const sb = cliente(db)
  await registrarMensaje(sb, 'T', msg())
  db.conversations[0].status = 'pendiente'
  await registrarMensaje(sb, 'T', msg({ messageId: 'm2', direction: 'outbound', dateAdded: '2026-10-22T10:10:00Z' }))
  assert.equal(db.conversations[0].status, 'abierta')
  assert.equal(db.conversations[0].unread_count, 0)
  assert.equal(db.conversations[0].first_reply_at, '2026-10-22T10:10:00.000Z')
  assert.equal(db.conversation_events.length, 1)
  assert.equal(db.conversation_events[0].data.a, 'abierta')
})

test('la ruta del webhook exige el secreto, responde igual a subcuenta inexistente y es idempotente', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts', 'utf8')
  assert.match(r, /isValidWebhookSecret\(req\.headers\.get\('x-ghl-secret'\), esperado\)/)
  assert.match(r, /if \(!tenantRow\) return NextResponse\.json\(\{ error: 'Unauthorized' \}, \{ status: 401 \}\)/)
  assert.match(r, /normalizarMensajeGhl\(payload\)/)
  assert.match(r, /registrarMensaje\(sb, tenantRow\.id as string, mensaje, \{/)
})

test('los tipos generados incluyen las tablas de conversaciones', () => {
  const t = readFileSync('lib/types/database-generated.ts', 'utf8')
  for (const n of ['Conversations', 'ConversationMessages', 'ConversationEvents'])
    assert.match(t, new RegExp(`    ${n}: \\{`))
})

// ── Revisión 27-oct: reintento tras un fallo parcial
import { cliente as clienteMem } from './fixtures/supabase-memoria.mjs'
import { registrarMensaje as registrar } from '../lib/conversaciones/persistir.ts'

test('reintento de GHL tras fallar la actualización de la conversación: el efecto se aplica y se reactiva al agente', async () => {
  const db = {
    conversations: [
      {
        id: 'C1',
        tenant_id: 'T',
        source: 'ghl',
        external_id: 'g1',
        channel: 'instagram',
        status: 'abierta',
        last_inbound_at: null,
        last_message_at: null,
        first_reply_at: null,
        unread_count: 0,
        snoozed_until: null,
        labels: [],
      },
    ],
    // El mensaje ya se insertó en la primera entrega…
    conversation_messages: [
      {
        id: 'M1',
        tenant_id: 'T',
        conversation_id: 'C1',
        external_id: 'm1',
        direction: 'entrante',
        author: 'lead',
        body: 'hola',
        sent_at: '2026-10-27T10:00:00.000Z',
      },
    ],
    conversation_events: [],
    contacts: [],
  }
  const msg = {
    externalId: 'm1',
    conversationExternalId: 'g1',
    contactExternalId: 'k1',
    canal: 'instagram',
    direccion: 'entrante',
    autor: 'lead',
    texto: 'hola',
    enviadoEn: '2026-10-27T10:00:00.000Z',
  }
  // …pero la conversación no avanzó: el reintento debe aplicarla y devolver `nuevo` para que el agente actúe.
  const r1 = await registrar(clienteMem(db), 'T', msg)
  assert.deepEqual(r1, { ok: true, nuevo: true, conversationId: 'C1' })
  assert.equal(db.conversations[0].last_inbound_at, '2026-10-27T10:00:00.000Z')
  assert.equal(db.conversations[0].unread_count, 1)
  // Un segundo reintento ya no cambia nada ni vuelve a contar el mensaje.
  const r2 = await registrar(clienteMem(db), 'T', msg)
  assert.equal(r2.nuevo, false)
  assert.equal(db.conversations[0].unread_count, 1)
})

test('registrarMensaje: una conversación nueva nace con el modo de las nuevas y «pendiente» si la IA está encendida', async () => {
  const db = {}
  const r = await registrarMensaje(cliente(db), 'T', msg(), { modoNuevas: async () => 'borrador' })
  assert.equal(r.ok, true)
  assert.equal(db.conversations[0].ai_mode, 'borrador')
  assert.equal(db.conversations[0].status, 'pendiente')
})

test('registrarMensaje: sin modo, o si leerlo falla, la conversación nace con la IA APAGADA y abierta', async () => {
  const sin = {}
  await registrarMensaje(cliente(sin), 'T', msg())
  assert.equal(sin.conversations[0].ai_mode, 'off')
  assert.equal(sin.conversations[0].status, 'abierta')
  const roto = {}
  await registrarMensaje(cliente(roto), 'T', msg(), {
    modoNuevas: async () => {
      throw new Error('BD caída')
    },
  })
  assert.equal(roto.conversations[0].ai_mode, 'off')
  const raro = {}
  await registrarMensaje(cliente(raro), 'T', msg(), { modoNuevas: async () => 'loquesea' })
  assert.equal(raro.conversations[0].ai_mode, 'off')
})

test('registrarMensaje: el modo de las nuevas solo se consulta al CREAR una conversación', async () => {
  const db = {}
  let consultas = 0
  const opciones = {
    modoNuevas: async () => {
      consultas++
      return 'borrador'
    },
  }
  await registrarMensaje(cliente(db), 'T', msg(), opciones)
  await registrarMensaje(cliente(db), 'T', msg({ messageId: 'm2' }), opciones)
  assert.equal(consultas, 1)
})

test('ingesta: lee nombre, email y teléfono del contacto si el payload los trae', () => {
  const m = msg({
    fullName: 'Ana García',
    email: 'ana@example.test',
    phone: '+34 600 111 222',
    contact: { firstName: 'Otro' },
  })
  assert.deepEqual(m.contacto, {
    ghlContactId: 'k1',
    nombre: 'Ana García',
    email: 'ana@example.test',
    phone: '+34 600 111 222',
  })
  assert.equal(msg().contacto, undefined)
})

test('el campo `origen` del workflow se normaliza y lo desconocido no se inventa', () => {
  assert.equal(msg({ origen: 'comentario' }).origen, 'comentario')
  assert.equal(msg({ origen: 'Seguidor' }).origen, 'seguidor')
  assert.equal(msg({ origen: 'dm' }).origen, 'privado')
  assert.equal(msg({ origen: 'marciano' }).origen, null)
  assert.equal(msg().origen, null)
})

test('registrarMensaje: el origen declarado se guarda UNA vez, al nacer la conversación', async () => {
  const db = {}
  await registrarMensaje(cliente(db), 'T', msg({ origen: 'comentario' }))
  await registrarMensaje(cliente(db), 'T', msg({ messageId: 'm2', origen: 'privado' }))
  const eventos = (db.conversation_events ?? []).filter((e) => e.kind === 'origen')
  assert.equal(eventos.length, 1)
  assert.deepEqual(eventos[0].data, { tipo: 'comentario', fuente: 'campo' })
})

test('registrarMensaje: sin origen declarado no se escribe ningún evento de origen', async () => {
  const db = {}
  await registrarMensaje(cliente(db), 'T', msg())
  assert.equal((db.conversation_events ?? []).filter((e) => e.kind === 'origen').length, 0)
})

test('la ruta del embudo exige rol de gestión, filtra por subcuenta, acota y declara cuando es parcial', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/conversaciones/embudo/route.ts', 'utf8')
  assert.match(r, /ROLES_GESTION as readonly string\[\]\)\.includes\(rol\)/)
  assert.match(r, /TOPE_CONVERSACIONES/)
  assert.match(r, /parcial/)
  // Todas las lecturas filtran por la subcuenta de la sesión, nunca por un id recibido.
  const lecturas = r.match(/\.from\('/g)?.length ?? 0
  const filtros = r.match(/\.eq\('(tenant_id|tenant_members\.tenant_id)', (sesion\.tenantId|tenantId)\)/g)?.length ?? 0
  assert.ok(lecturas > 0 && filtros >= lecturas, `${filtros} filtros por tenant para ${lecturas} lecturas`)
  // El enlace de agenda se busca en BD (sin traer cuerpos) y los comodines del LIKE se escapan con el helper común.
  assert.match(r, /\.ilike\('body', patron\)/)
  assert.match(r, /enlacesDelGuion\(/, 'cuenta el enlace de agenda de TODOS los canales')
  assert.match(r, /escaparLike\(e\)/)
})

test('el campo `publicacion` del workflow se normaliza: solo https sin credenciales ni parámetros, o un texto corto', () => {
  assert.equal(
    msg({ publicacion: 'https://WWW.instagram.com/p/ABC123/?igsh=secreto#x' }).publicacion,
    'https://www.instagram.com/p/ABC123'
  )
  assert.equal(msg({ post: 'Reel del lunes' }).publicacion, 'Reel del lunes')
  assert.equal(msg({ publicacion: 'http://instagram.com/p/x' }).publicacion, null)
  assert.equal(msg({ publicacion: 'https://user:pw@instagram.com/p/x' }).publicacion, null)
  assert.equal(msg({ publicacion: 'javascript://x' }).publicacion, null)
  assert.equal(msg({ publicacion: '   ' }).publicacion, null)
  assert.equal(msg({ publicacion: 7 }).publicacion, null)
  assert.equal(msg({ publicacion: 'x'.repeat(500) }).publicacion.length, 200)
  assert.equal(msg().publicacion, null)
})

test('registrarMensaje: la publicación se guarda con el origen, una vez, y sola también crea el evento', async () => {
  const db = {}
  await registrarMensaje(cliente(db), 'T', msg({ origen: 'comentario', publicacion: 'Reel del lunes' }))
  await registrarMensaje(cliente(db), 'T', msg({ messageId: 'm2', publicacion: 'Otro' }))
  const ev = (db.conversation_events ?? []).filter((e) => e.kind === 'origen')
  assert.equal(ev.length, 1)
  assert.deepEqual(ev[0].data, { tipo: 'comentario', fuente: 'campo', publicacion: 'Reel del lunes' })
  const solo = {}
  await registrarMensaje(cliente(solo), 'T', msg({ publicacion: 'Reel del lunes' }))
  assert.deepEqual(solo.conversation_events.find((e) => e.kind === 'origen').data, {
    tipo: null,
    fuente: 'campo',
    publicacion: 'Reel del lunes',
  })
})

test('ingesta: el webhook lee el setter asignado (`assignedTo`) o el usuario del mensaje, y no inventa si falta', () => {
  assert.equal(msg({ assignedTo: 'u-ghl-9' }).asignadoExternoId, 'u-ghl-9')
  assert.equal(msg({ assignedTo: '  ', userId: 'u-sender-2' }).asignadoExternoId, 'u-sender-2')
  assert.equal(msg({ assignedToUserId: 'u-3' }).asignadoExternoId, 'u-3')
  assert.equal(msg().asignadoExternoId, undefined)
})

test('webhook: una conversación nueva guarda el setter humano y su nombre; el mismo setter no se vuelve a resolver', async () => {
  const db = { contacts: [] }
  const llamadas = []
  const sb = cliente(db)
  const resolver = async (id) => {
    llamadas.push(id)
    return id === 'u-ghl-9' ? 'Ana' : null
  }
  await registrarMensaje(sb, 'T', msg({ assignedTo: 'u-ghl-9' }), { nombreAsignado: resolver })
  assert.equal(db.conversations[0].assignee_external_id, 'u-ghl-9')
  assert.equal(db.conversations[0].assignee_name, 'Ana')
  assert.deepEqual(llamadas, ['u-ghl-9'])

  // Mensaje nuevo del mismo setter: no repite la llamada externa.
  await registrarMensaje(sb, 'T', msg({ messageId: 'm2', assignedTo: 'u-ghl-9', dateAdded: '2026-10-22T10:05:00Z' }), {
    nombreAsignado: resolver,
  })
  assert.deepEqual(llamadas, ['u-ghl-9'])

  // Reasignación a otro setter: se actualiza la conversación aunque el mensaje llegue después.
  await registrarMensaje(sb, 'T', msg({ messageId: 'm3', assignedTo: 'u-ghl-10', dateAdded: '2026-10-22T10:10:00Z' }), {
    nombreAsignado: resolver,
  })
  assert.equal(db.conversations[0].assignee_external_id, 'u-ghl-10')
  assert.equal(db.conversations[0].assignee_name, null, 'sin nombre resoluble se guarda el id, no un nombre inventado')
  assert.deepEqual(llamadas, ['u-ghl-9', 'u-ghl-10'])
})

test('webhook: la ruta resuelve el nombre del setter de GHL solo al guardar y descarta el usuario si el mensaje es eco de la IA', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts', 'utf8')
  assert.match(r, /descargarUsuariosGhl\(ghlCfg/)
  assert.match(r, /nombreAsignado: async \(externalId\)/)
  assert.match(r, /eco\.autor === 'ia' \? \{ \.\.\.eco, asignadoExternoId: undefined \}/)
  assert.match(r, /leerContacto: async \(externalId\)/)
  assert.match(r, /leerContactoGhl\(ghlCfg, externalId, fetch, Date\.now\(\) \+ 4_000\)/)
  const p = readFileSync('lib/conversaciones/persistir.ts', 'utf8')
  assert.match(p, /assignee_external_id: asignadoNuevo/)
  assert.match(p, /cambioAsignado/)
  assert.match(p, /resolverContactoGhl\(/)
})
