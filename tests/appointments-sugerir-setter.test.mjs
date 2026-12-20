import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sugerirSetter } from '../lib/appointments/sugerir-setter.ts'
import { normalizarMensajeGhl } from '../lib/conversaciones/ingesta.ts'

const AGENDA = '2026-12-16T12:00:00Z'
const dia = (n) => new Date(Date.parse(AGENDA) - n * 86_400_000).toISOString()
const msg = (n, por, autor = 'humano') => ({ enviadoEn: dia(n), enviadoPorExterno: por, autor })
const mapa = new Map([
  ['ghl-a', 'user-a'],
  ['ghl-b', 'user-b'],
])
const base = { agendaCreadaEn: AGENDA, mapaUsuariosGhl: mapa }

test('el enlace personal manda y da confianza alta', () => {
  const s = sugerirSetter({ ...base, setterPorEnlace: 'user-x', mensajes: [msg(1, 'ghl-a')] })
  assert.equal(s.setterId, 'user-x')
  assert.equal(s.confianza, 'alta')
})

test('sin remitentes conocidos no se sugiere nada', () => {
  assert.equal(sugerirSetter({ ...base, mensajes: [msg(1, null), msg(2, 'ghl-desconocido')] }), null)
  assert.equal(sugerirSetter({ ...base, mensajes: [] }), null)
})

test('la mayoría clara de mensajes manuales sugiere con confianza alta', () => {
  const s = sugerirSetter({ ...base, mensajes: [msg(1, 'ghl-a'), msg(2, 'ghl-a'), msg(3, 'ghl-a'), msg(4, 'ghl-a')] })
  assert.equal(s.setterId, 'user-a')
  assert.equal(s.confianza, 'alta')
})

test('un empate en cabeza no elige a nadie', () => {
  assert.equal(sugerirSetter({ ...base, mensajes: [msg(1, 'ghl-a'), msg(2, 'ghl-b')] }), null)
})

test('ignora la IA, los mensajes fuera de ventana y los posteriores a la agenda', () => {
  const s = sugerirSetter({
    ...base,
    mensajes: [msg(1, 'ghl-a', 'ia'), msg(30, 'ghl-a'), msg(-2, 'ghl-a'), msg(1, 'ghl-b')],
  })
  assert.equal(s.setterId, 'user-b')
  // Un solo mensaje válido: cuota 100% pero menos de 3 mensajes → media, no alta.
  assert.equal(s.confianza, 'media')
})

test('una cuota de 60% a 80% da confianza media', () => {
  const s = sugerirSetter({
    ...base,
    mensajes: [msg(1, 'ghl-a'), msg(2, 'ghl-a'), msg(3, 'ghl-a'), msg(4, 'ghl-b'), msg(5, 'ghl-b')],
  })
  assert.equal(s.setterId, 'user-a')
  assert.equal(s.confianza, 'media')
})

test('fecha de agenda inválida no sugiere', () => {
  assert.equal(sugerirSetter({ ...base, agendaCreadaEn: 'x', mensajes: [msg(1, 'ghl-a')] }), null)
})

test('la ingesta guarda el remitente solo en salientes de una persona', () => {
  const salida = normalizarMensajeGhl({
    messageId: 'm1',
    conversationId: 'c1',
    contactId: 'k1',
    direction: 'outbound',
    messageType: 'TYPE_INSTAGRAM',
    dateAdded: AGENDA,
    body: 'hola',
    userId: 'ghl-a',
  })
  assert.equal(salida.enviadoPorExterno, 'ghl-a')
  const entrada = normalizarMensajeGhl({
    messageId: 'm2',
    conversationId: 'c1',
    direction: 'inbound',
    messageType: 'TYPE_INSTAGRAM',
    dateAdded: AGENDA,
    body: 'hola',
    userId: 'ghl-a',
  })
  assert.equal(entrada.enviadoPorExterno, null)
})

test('los dos caminos de guardado (webhook y sincronización) persisten el remitente', async () => {
  const { readFileSync } = await import('node:fs')
  for (const f of ['lib/conversaciones/persistir.ts', 'lib/conversaciones/sincronizar.ts']) {
    assert.match(
      readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'),
      /sent_by_external_id: m\.enviadoPorExterno \?\? null/
    )
  }
})

test('con una sola setter activa y sin otra señal, se sugiere a ella con confianza media', () => {
  const s = sugerirSetter({ ...base, mensajes: [], settersActivos: ['user-m'] })
  assert.equal(s.setterId, 'user-m')
  assert.equal(s.confianza, 'media')
})

test('con varias setters activas o ninguna, el fallback no sugiere', () => {
  assert.equal(sugerirSetter({ ...base, mensajes: [], settersActivos: ['a', 'b'] }), null)
  assert.equal(sugerirSetter({ ...base, mensajes: [], settersActivos: [] }), null)
})

test('el enlace personal y el remitente mandan sobre el fallback', () => {
  assert.equal(
    sugerirSetter({ ...base, setterPorEnlace: 'user-x', mensajes: [], settersActivos: ['user-m'] }).setterId,
    'user-x'
  )
  const s = sugerirSetter({
    ...base,
    mensajes: [msg(1, 'ghl-a'), msg(2, 'ghl-a'), msg(3, 'ghl-a')],
    settersActivos: ['user-m'],
  })
  assert.equal(s.setterId, 'user-a')
})
