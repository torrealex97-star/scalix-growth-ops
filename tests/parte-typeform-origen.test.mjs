import test from 'node:test'
import assert from 'node:assert/strict'
import { clasificarOrigenForm, formulariosPorOrigen } from '../lib/parte/typeform-origen.ts'

const envio = (contactId, occurredAt = '2026-12-18T10:00:00Z') => ({ contactId, occurredAt })
const atr = (contactId, extra = {}) => ({
  contactId,
  utmSource: null,
  utmMedium: null,
  firstUtmSource: null,
  lastUtmSource: null,
  isPrimary: true,
  updatedAt: '2026-12-18T09:00:00Z',
  ...extra,
})

test('clasifica el origen: campaña de Meta por ID, enlaces de DM, pruebas, plantillas rotas y orgánico', () => {
  assert.deepEqual(clasificarOrigenForm('120252786405750750', null), { clase: 'pago', fuente: 'meta (campaña)' })
  assert.deepEqual(clasificarOrigenForm('Tk', null), { clase: 'dm', fuente: 'tiktok' })
  assert.deepEqual(clasificarOrigenForm('IG', 'Bio'), { clase: 'dm', fuente: 'instagram' })
  assert.equal(clasificarOrigenForm('meta', 'paid_social').clase, 'pago')
  assert.equal(clasificarOrigenForm('google', 'organic').clase, 'organico')
  assert.equal(clasificarOrigenForm('chatgpt.com', null).clase, 'organico')
  assert.equal(clasificarOrigenForm('xxxxx', null).clase, 'prueba')
  assert.equal(clasificarOrigenForm('{{campaign.id}}', null).clase, 'roto')
  assert.equal(clasificarOrigenForm('', null).clase, 'sin_atribucion')
  assert.equal(clasificarOrigenForm(null, null).clase, 'sin_atribucion')
})

test('una persona que reenvía cuenta como un contacto y dos envíos', () => {
  const r = formulariosPorOrigen(
    [envio('c1'), envio('c1'), envio('c2')],
    [atr('c1', { utmSource: 'Tk' }), atr('c2', { utmSource: 'google' })]
  )
  assert.equal(r.envios, 3)
  assert.equal(r.contactos, 2)
  assert.equal(r.porClase.dm, 1)
  assert.equal(r.porClase.organico, 1)
})

test('sin atribución es un hueco declarado, no se esconde en orgánico', () => {
  const r = formulariosPorOrigen(
    [envio('c1'), envio('c2'), envio('c3'), envio('c4')],
    [atr('c1', { utmSource: '120252786405750750' })]
  )
  assert.equal(r.porClase.pago, 1)
  assert.equal(r.porClase.sin_atribucion, 3)
  assert.equal(r.porClase.organico, 0)
  assert.equal(r.sinAtribucionPct, 75)
})

test('manda el último toque; si falta, el de la atribución, y por último el primero', () => {
  const r = formulariosPorOrigen(
    [envio('c1'), envio('c2'), envio('c3')],
    [
      atr('c1', { utmSource: 'google', lastUtmSource: 'Tk' }),
      atr('c2', { utmSource: 'ig', firstUtmSource: 'google' }),
      atr('c3', { firstUtmSource: 'google' }),
    ]
  )
  const por = Object.fromEntries(r.grupos.map((g) => [g.fuente, g.contactos]))
  assert.equal(por.tiktok, 1)
  assert.equal(por.instagram, 1)
  assert.equal(por.google, 1)
})

test('con varias atribuciones se usa la principal y, si no, la más reciente', () => {
  const r = formulariosPorOrigen(
    [envio('c1'), envio('c2')],
    [
      atr('c1', { utmSource: 'google', isPrimary: false, updatedAt: '2026-12-19T00:00:00Z' }),
      atr('c1', { utmSource: 'Tk', isPrimary: true, updatedAt: '2026-12-01T00:00:00Z' }),
      atr('c2', { utmSource: 'google', isPrimary: false, updatedAt: '2026-12-01T00:00:00Z' }),
      atr('c2', { utmSource: 'ig', isPrimary: false, updatedAt: '2026-12-19T00:00:00Z' }),
    ]
  )
  const por = Object.fromEntries(r.grupos.map((g) => [g.fuente, g.contactos]))
  assert.equal(por.tiktok, 1)
  assert.equal(por.instagram, 1)
  assert.equal(por.google, undefined)
})

test('sin envíos: todo a cero y sin dividir por cero', () => {
  const r = formulariosPorOrigen([], [])
  assert.equal(r.contactos, 0)
  assert.equal(r.sinAtribucionPct, 0)
  assert.deepEqual(r.grupos, [])
})

test('los grupos salen ordenados por contactos y los totales cuadran con las clases', () => {
  const r = formulariosPorOrigen(
    [envio('a'), envio('b'), envio('c'), envio('d'), envio('e')],
    [
      atr('a', { utmSource: '120252786405750750' }),
      atr('b', { utmSource: '120252786405750750' }),
      atr('c', { utmSource: 'Tk' }),
      atr('d', { utmSource: 'xxxxx' }),
    ]
  )
  assert.equal(r.grupos[0].fuente, 'meta (campaña)')
  assert.equal(r.grupos[0].contactos, 2)
  const suma = Object.values(r.porClase).reduce((x, y) => x + y, 0)
  assert.equal(suma, r.contactos)
})
