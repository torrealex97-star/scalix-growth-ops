import assert from 'node:assert/strict'
import test from 'node:test'
import { contextoDeCita } from '@/lib/insights/perfiles-datos.ts'
import { dichosDe, frasesDelLead, informePerfiles, pFisher } from '@/lib/insights/perfiles.ts'

let n = 0
const persona = (x) => ({
  id: String(n++),
  asistio: null,
  compro: false,
  respuestas: [],
  contexto: [],
  faltas: 0,
  chat: null,
  llamada: null,
  ...x,
})
const varias = (k, f) => Array.from({ length: k }, (_, i) => persona(f(i)))
const r = (respuesta, pregunta = '¿Trabajas?') => [{ pregunta, respuesta }]

test('solo cuentan las frases del lead, nunca las del closer', () => {
  const t =
    '[00:00:01] Ana Closer: no tengo tiempo que perder\n[00:00:02] Bea Lead: lo hablo con mi pareja\nsegunda línea'
  assert.deepEqual(frasesDelLead(t, 'Bea Lead', 'Ana Closer'), ['lo hablo con mi pareja', 'segunda línea'])
  // El lead entra con otro nombre: con dos voces y el closer identificado, la otra es la suya.
  assert.deepEqual(frasesDelLead(t, 'Otro Nombre', 'Ana Closer')?.length, 2)
  // Sin saber quién es quién, la llamada no cuenta.
  assert.equal(frasesDelLead(t, 'Otro Nombre', null), null)
  assert.equal(frasesDelLead('[00:00:01] Ana Uno: hola\n[00:00:02] Ana Dos: hola', 'Ana Dos', 'Ana Uno'), null)
})

test('la cita es literal y es la frase que se ha contado', () => {
  const texto = 'Hola, buenas. Ahora mismo no tengo tiempo, la verdad. Gracias.'
  const d = dichosDe([texto])
  assert.deepEqual(Object.keys(d), ['tiempo'])
  assert.ok(texto.includes(d.tiempo))
  assert.equal(d.tiempo, 'Ahora mismo no tengo tiempo, la verdad.')
  assert.deepEqual(dichosDe(['El tiempo hoy está bien y no es caro']), {})
})

test('Fisher coincide con un caso conocido', () => {
  assert.ok(Math.abs(pFisher(1, 10, 11, 14) - 0.002759) < 1e-5)
  assert.equal(pFisher(5, 10, 5, 10), 1)
})

test('una respuesta que separa de verdad sale con sus personas y el resto', () => {
  const i = informePerfiles([
    ...varias(40, (k) => ({ asistio: k < 34, respuestas: r('Por cuenta propia') })),
    ...varias(40, (k) => ({ asistio: k < 14, respuestas: r('Sin empleo') })),
  ])
  const [s] = i.asistencia.mas
  assert.equal(s.texto, 'Por cuenta propia')
  assert.deepEqual([s.exitos, s.personas, s.restoExitos, s.restoPersonas, s.certeza], [34, 40, 14, 40, 'clara'])
  assert.equal(i.asistencia.menos[0].texto, 'Sin empleo')
})

test('pocas personas o diferencia que explica el azar: no se dice nada', () => {
  const pocas = informePerfiles([
    ...varias(19, () => ({ asistio: true, respuestas: r('A') })),
    ...varias(60, () => ({ asistio: false, respuestas: r('B') })),
  ])
  assert.deepEqual([pocas.asistencia.mas, pocas.asistencia.menos], [[], []])
  const azar = informePerfiles([
    ...varias(40, (k) => ({ asistio: k < 28, respuestas: r('A') })),
    ...varias(40, (k) => ({ asistio: k < 25, respuestas: r('B') })),
  ])
  assert.deepEqual(azar.asistencia.mas, [])
})

test('cada respuesta se compara solo dentro de su pregunta', () => {
  // Formulario antiguo: solo se guardó de quien asistió. No puede hacer parecer peor al nuevo.
  const i = informePerfiles([
    ...varias(60, () => ({ asistio: true, respuestas: r('Sí', 'Pregunta antigua') })),
    ...varias(60, (k) => ({ asistio: k < 30, respuestas: r(k % 2 ? 'Sí' : 'No', 'Pregunta nueva') })),
  ])
  assert.deepEqual([i.asistencia.mas, i.asistencia.menos], [[], []])
})

test('la llamada explica la compra, nunca la asistencia; y la compra va sobre quien asistió', () => {
  const i = informePerfiles([
    ...varias(30, (k) => ({ asistio: true, compro: k < 20, llamada: { urgencia: 'quiero empezar ya' } })),
    ...varias(30, (k) => ({ asistio: true, compro: k < 3, llamada: {} })),
    ...varias(50, () => ({ asistio: false, compro: true })),
  ])
  assert.equal(i.compra.base, 60)
  assert.equal(i.compra.mas[0].texto, 'Quiere empezar cuanto antes')
  assert.deepEqual(i.compra.mas[0].fuentes, { formulario: 0, chat: 0, llamada: 30 })
  assert.equal(i.compra.mas[0].cita, 'quiero empezar ya')
  assert.deepEqual([i.asistencia.mas, i.asistencia.menos], [[], []])
})

test('una persona que lo dice en el chat y en la llamada cuenta una vez', () => {
  const i = informePerfiles([
    ...varias(25, () => ({ asistio: true, compro: true, chat: { hijos: 'mis hijos' }, llamada: { hijos: 'mi hija' } })),
    ...varias(25, () => ({ asistio: true, llamada: {} })),
  ])
  assert.equal(i.compra.mas[0].personas, 25)
  assert.deepEqual(i.compra.mas[0].fuentes, { formulario: 0, chat: 25, llamada: 25 })
})

test('cuatro grupos sin solaparse, y quién falta más de una vez', () => {
  const i = informePerfiles([
    ...varias(3, () => ({ asistio: true, compro: true })),
    ...varias(5, () => ({ asistio: true })),
    ...varias(4, (k) => ({ asistio: false, faltas: k < 1 ? 3 : 1 })),
    ...varias(9, () => ({})),
  ])
  assert.deepEqual(i.grupos, { compran: 3, asistenSinComprar: 5, noAsisten: 4, noAsistenVariasCitas: 1 })
  assert.equal(i.asistencia.base, 12)
})

test('la fuente y la antelación también separan, y no se cuentan como formulario', () => {
  const i = informePerfiles([
    ...varias(30, (k) => ({ asistio: k < 27, contexto: r('Instagram orgánico', 'Fuente') })),
    ...varias(30, (k) => ({ asistio: k < 10, contexto: r('Meta Ads (pago)', 'Fuente') })),
  ])
  assert.deepEqual([i.asistencia.mas[0].texto, i.asistencia.menos[0].texto], ['Instagram orgánico', 'Meta Ads (pago)'])
  assert.equal(i.asistencia.mas[0].fuentes.formulario, 0)
})

test('contexto de la cita en hora de Madrid, sin rellenar lo que no se sabe', () => {
  const c = contextoDeCita(
    { appointment_datetime: '2026-07-01T22:30:00Z', reservada: '2026-06-30T12:00:00Z' },
    { fuente: 'YouTube', campana: 'Sin campaña' }
  )
  assert.deepEqual(
    c.map((x) => x.respuesta),
    ['YouTube', 'Sin campaña', 'Julio de 2026', 'Jueves', 'Antes de las 12:00', 'Reserva de 1 a 3 días antes']
  )
  assert.equal(contextoDeCita({ appointment_datetime: '2026-07-01T10:00:00Z', reservada: null }, undefined).length, 3)
})
