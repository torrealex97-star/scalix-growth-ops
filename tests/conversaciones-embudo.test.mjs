import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  calcularEmbudo,
  calcularPorPublicacion,
  diaMadrid,
  MAX_PUBLICACIONES,
  normalizarOrigen,
  proporcion,
} from '../lib/conversaciones/embudo.ts'

const AHORA = new Date('2026-12-16T12:00:00Z')
const dia = (n, h = 10) => new Date(Date.UTC(2026, 11, 16 - n, h)).toISOString() // n días antes de AHORA
const conv = (id, contact, created) => ({ id, contact_id: contact, created_at: created })
const m = (conversation_id, direction, author, sent_at) => ({ conversation_id, direction, author, sent_at })
const base = {
  conversaciones: [],
  mensajes: [],
  enlaces: [],
  origenes: [],
  citas: [],
  ventas: [],
  dias: 7,
  ahora: AHORA,
}
const dia16 = (r, f) => r.dias.find((d) => d.fecha === f)

test('día natural en hora de Madrid: las 23:30 UTC de invierno ya son el día siguiente', () => {
  assert.equal(diaMadrid('2026-12-16T23:30:00Z'), '2026-12-17')
  assert.equal(diaMadrid('2026-12-16T10:00:00Z'), '2026-12-16')
  assert.equal(diaMadrid('basura'), null)
})

test('origen: se aceptan sinónimos del workflow y lo desconocido no se inventa', () => {
  assert.equal(normalizarOrigen('Comentario'), 'comentario')
  assert.equal(normalizarOrigen('IG_COMMENT'), 'comentario')
  assert.equal(normalizarOrigen('seguidor'), 'seguidor')
  assert.equal(normalizarOrigen('follower'), 'seguidor')
  assert.equal(normalizarOrigen('DM'), 'privado')
  assert.equal(normalizarOrigen('otra cosa'), null)
  assert.equal(normalizarOrigen(42), null)
})

test('serie: rellena todos los días del periodo con ceros reales y cuenta iniciadas, mensajes y respuestas por día', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(2)), conv('b', 'k2', dia(2))],
    mensajes: [
      m('a', 'entrante', 'lead', dia(2, 9)),
      m('a', 'saliente', 'ia', dia(2, 9)),
      m('a', 'entrante', 'lead', dia(1, 9)),
      m('a', 'saliente', 'humano', dia(1, 10)),
      m('b', 'entrante', 'lead', dia(2, 11)),
    ],
  })
  assert.equal(r.dias.length, 7)
  const d2 = dia16(r, diaMadrid(dia(2)))
  assert.equal(d2.iniciadas, 2)
  assert.equal(d2.porOrigen.privado, 2)
  assert.equal(d2.mensajesLead, 2)
  assert.equal(d2.respondidosIA, 1)
  const d1 = dia16(r, diaMadrid(dia(1)))
  assert.equal(d1.mensajesLead, 1)
  assert.equal(d1.respondidosEquipo, 1)
  assert.equal(dia16(r, diaMadrid(dia(5))).iniciadas, 0)
})

test('una apertura nuestra NO cuenta como «respondido»: solo lo que sigue a un mensaje del lead', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(1))],
    mensajes: [
      m('a', 'saliente', 'ia', dia(1, 9)),
      m('a', 'entrante', 'lead', dia(1, 10)),
      m('a', 'saliente', 'ia', dia(1, 11)),
    ],
  })
  const d = dia16(r, diaMadrid(dia(1)))
  assert.equal(d.respondidosIA, 1)
  assert.equal(d.porOrigen.apertura, 1)
})

test('origen: el declarado manda; sin declarar se infiere por quién escribió primero', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [
      conv('a', 'k1', dia(1)),
      conv('b', 'k2', dia(1)),
      conv('c', 'k3', dia(1)),
      conv('d', 'k4', dia(1)),
    ],
    mensajes: [
      m('a', 'saliente', 'ia', dia(1, 9)),
      m('b', 'saliente', 'ia', dia(1, 9)),
      m('c', 'entrante', 'lead', dia(1, 9)),
      m('d', 'saliente', 'ia', dia(1, 9)),
    ],
    origenes: [
      { conversation_id: 'a', tipo: 'comentario' },
      { conversation_id: 'b', tipo: 'seguidor' },
    ],
  })
  const por = Object.fromEntries(r.porOrigen.map((f) => [f.origen, f.iniciadas]))
  assert.deepEqual(por, { privado: 1, comentario: 1, seguidor: 1, apertura: 1 })
})

test('embudo: cuenta cada paso por persona y una persona con dos conversaciones cuenta UNA vez', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(3)), conv('a2', 'k1', dia(2)), conv('b', 'k2', dia(3))],
    mensajes: [
      m('a', 'entrante', 'lead', dia(3, 9)),
      m('a', 'saliente', 'ia', dia(3, 9)),
      m('a', 'entrante', 'lead', dia(3, 10)),
      m('a2', 'entrante', 'lead', dia(2, 9)),
      m('b', 'saliente', 'ia', dia(3, 9)), // apertura sin respuesta del lead
    ],
    enlaces: [{ conversation_id: 'a', sent_at: dia(3, 11) }],
    citas: [{ contact_id: 'k1', created_at: dia(2, 12), status: 'scheduled' }],
    ventas: [{ contact_id: 'k1', sale_date: dia(1), status: 'active' }],
  })
  assert.deepEqual(r.embudo, {
    iniciadas: 2,
    leadEscribio: 1,
    atendidas: 1,
    continuaron: 1,
    cualificadas: 0,
    conEnlace: 1,
    agendadas: 1,
    ventas: 1,
  })
})

test('embudo: la etiqueta marca «cualificada» y una conversación vieja con actividad nueva no cuenta como iniciada', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [
      { ...conv('a', 'k1', dia(3)), labels: ['cualificada'] },
      conv('vieja', 'k2', '2020-01-01T09:00:00Z'),
    ],
    mensajes: [m('a', 'entrante', 'lead', dia(3, 9)), m('vieja', 'entrante', 'lead', dia(3, 9))],
  })
  assert.equal(r.embudo.iniciadas, 1)
  assert.equal(r.embudo.cualificadas, 1)
})

test('agenda y venta: no cuentan si son ANTERIORES al primer mensaje, canceladas, reembolsadas ni reservas abiertas', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(2)), conv('b', 'k2', dia(2)), conv('c', 'k3', dia(2))],
    mensajes: [
      m('a', 'entrante', 'lead', dia(2, 9)),
      m('b', 'entrante', 'lead', dia(2, 9)),
      m('c', 'entrante', 'lead', dia(2, 9)),
    ],
    citas: [
      { contact_id: 'k1', created_at: dia(5), status: 'scheduled' }, // antes del primer mensaje
      { contact_id: 'k2', created_at: dia(1), status: 'cancelled' },
      { contact_id: 'k3', created_at: dia(1), status: 'scheduled' },
    ],
    ventas: [
      { contact_id: 'k1', sale_date: dia(1), status: 'refunded' },
      {
        contact_id: 'k2',
        sale_date: dia(1),
        status: 'active',
        payment_plan_method: 'reserva',
        reservation_completed_at: null,
      },
      {
        contact_id: 'k3',
        sale_date: dia(1),
        status: 'active',
        payment_plan_method: 'reserva',
        reservation_completed_at: dia(1),
      },
    ],
  })
  assert.equal(r.embudo.agendadas, 1)
  assert.equal(r.embudo.ventas, 1)
})

test('sin enlace configurado, sin citas o sin ventas: es null («sin datos»), nunca 0', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(1))],
    mensajes: [m('a', 'entrante', 'lead', dia(1, 9))],
    enlaces: null,
    citas: null,
    ventas: null,
  })
  assert.equal(r.embudo.conEnlace, null)
  assert.equal(r.embudo.agendadas, null)
  assert.equal(r.embudo.ventas, null)
  assert.equal(r.dias[0].enlaces, null)
  assert.equal(r.dias[0].agendados, null)
  assert.equal(r.embudo.iniciadas, 1)
})

test('una conversación anterior al periodo no es «iniciada» pero sí aporta actividad a la serie', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('vieja', 'k9', dia(40))],
    mensajes: [
      m('vieja', 'entrante', 'lead', dia(40, 9)),
      m('vieja', 'entrante', 'lead', dia(1, 9)),
      m('vieja', 'saliente', 'ia', dia(1, 10)),
    ],
  })
  assert.equal(r.embudo.iniciadas, 0)
  const d = dia16(r, diaMadrid(dia(1)))
  assert.equal(d.mensajesLead, 1)
  assert.equal(d.respondidosIA, 1)
})

test('enlace: cuenta la conversación UNA vez, el día del primer envío', () => {
  const r = calcularEmbudo({
    ...base,
    conversaciones: [conv('a', 'k1', dia(3))],
    mensajes: [m('a', 'entrante', 'lead', dia(3, 9))],
    enlaces: [
      { conversation_id: 'a', sent_at: dia(2, 9) },
      { conversation_id: 'a', sent_at: dia(1, 9) },
    ],
  })
  assert.equal(dia16(r, diaMadrid(dia(2))).enlaces, 1)
  assert.equal(dia16(r, diaMadrid(dia(1))).enlaces, 0)
})

test('proporción: null sin base y sin parte; nunca 0 % inventado', () => {
  assert.equal(proporcion(5, 0), null)
  assert.equal(proporcion(null, 10), null)
  assert.equal(proporcion(1, 4), 25)
})

test('por publicación: reparte la cohorte, las citas y las ventas según la publicación de cada conversación', () => {
  const r = calcularPorPublicacion({
    ...base,
    conversaciones: [
      conv('a', 'k1', dia(2)),
      conv('b', 'k2', dia(2)),
      conv('c', 'k3', dia(2)),
      conv('d', 'k4', dia(2)),
    ],
    mensajes: [
      m('a', 'entrante', 'lead', dia(2, 10)),
      m('a', 'saliente', 'ia', dia(2, 11)),
      m('b', 'entrante', 'lead', dia(2, 10)),
      m('c', 'entrante', 'lead', dia(2, 10)),
      m('d', 'entrante', 'lead', dia(2, 10)),
    ],
    enlaces: [{ conversation_id: 'a', sent_at: dia(2, 11) }],
    origenes: [
      { conversation_id: 'a', tipo: 'comentario', publicacion: 'Reel A' },
      { conversation_id: 'b', tipo: 'comentario', publicacion: 'Reel A' },
      { conversation_id: 'c', tipo: 'comentario', publicacion: 'https://www.instagram.com/p/XYZ/?igsh=1' },
    ],
    citas: [{ contact_id: 'k1', created_at: dia(1), status: 'confirmed' }],
    ventas: [{ contact_id: 'k1', sale_date: dia(0).slice(0, 10), status: 'completed' }],
  })
  assert.equal(r.total, 2)
  assert.equal(r.sinPublicacion, 1) // d: sin publicación declarada
  const a = r.filas.find((f) => f.publicacion === 'Reel A')
  assert.deepEqual({ i: a.iniciadas, at: a.atendidas, e: a.conEnlace, ag: a.agendadas }, { i: 2, at: 1, e: 1, ag: 1 })
  const c = r.filas.find((f) => f.publicacion === 'https://www.instagram.com/p/XYZ')
  assert.deepEqual({ i: c.iniciadas, e: c.conEnlace, ag: c.agendadas, v: c.ventas }, { i: 1, e: 0, ag: 0, v: 0 })
  // Ordenadas por conversaciones iniciadas.
  assert.equal(r.filas[0].publicacion, 'Reel A')
})

test('por publicación: sin enlace o sin citas configurados son «sin datos» (null), nunca 0; sin publicaciones, vacío', () => {
  const vacio = calcularPorPublicacion({ ...base, enlaces: null, citas: null, ventas: null })
  assert.deepEqual(vacio, { filas: [], total: 0, sinPublicacion: 0 })
  const r = calcularPorPublicacion({
    ...base,
    conversaciones: [conv('a', 'k1', dia(2))],
    mensajes: [m('a', 'entrante', 'lead', dia(2))],
    enlaces: null,
    citas: null,
    ventas: null,
    origenes: [{ conversation_id: 'a', tipo: null, publicacion: 'Reel A' }],
  })
  assert.equal(r.filas[0].conEnlace, null)
  assert.equal(r.filas[0].agendadas, null)
  assert.equal(r.filas[0].ventas, null)
})

test('por publicación: se muestran como mucho MAX_PUBLICACIONES y el total real se declara', () => {
  const n = MAX_PUBLICACIONES + 5
  const ids = Array.from({ length: n }, (_, i) => `c${i}`)
  const r = calcularPorPublicacion({
    ...base,
    conversaciones: ids.map((id, i) => conv(id, `k${i}`, dia(2))),
    mensajes: ids.map((id) => m(id, 'entrante', 'lead', dia(2))),
    origenes: ids.map((id, i) => ({ conversation_id: id, tipo: 'comentario', publicacion: `Post ${i}` })),
  })
  assert.equal(r.filas.length, MAX_PUBLICACIONES)
  assert.equal(r.total, n)
})

test('la ruta del embudo devuelve el rendimiento por publicación y la pantalla lo enseña con su aviso de campo', () => {
  const ruta = readFileSync('app/api/[tenant]/evergreen/conversaciones/embudo/route.ts', 'utf8')
  assert.match(ruta, /publicaciones: calcularPorPublicacion\(entrada\)/)
  assert.match(ruta, /publicacion: ev\.data\?\.publicacion/)
  const ui = readFileSync('components/conversaciones/agente/KpisAgente.tsx', 'utf8')
  assert.match(ui, /Rendimiento por publicación/)
  assert.match(ui, /rel="noopener noreferrer"/)
})
