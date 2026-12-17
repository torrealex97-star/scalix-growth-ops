import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_CARACTERES_GUION,
  MAX_VERSIONES_GUION,
  avisosGuion,
  marcadoresPendientes,
  tokensAprox,
  validarGuion,
} from '../lib/conversaciones/guion.ts'
import { detectarBloqueos } from '../lib/conversaciones/redactor.ts'

test('constantes: 20.000 caracteres y 10 versiones', () => {
  assert.equal(MAX_CARACTERES_GUION, 20_000)
  assert.equal(MAX_VERSIONES_GUION, 10)
})

test('validarGuion rechaza lo que no es texto, lo vacío y lo que son solo espacios', () => {
  for (const malo of [undefined, null, 42, {}, [], '', '   \n\t  ']) {
    const r = validarGuion(malo)
    assert.equal(r.ok, false, `debería rechazar ${JSON.stringify(malo)}`)
    assert.match(r.error, /\S/)
  }
})

test('validarGuion normaliza saltos de línea \\r\\n y recorta, sin truncar el contenido', () => {
  const r = validarGuion('  Hola\r\nque tal\r\n  ')
  assert.deepEqual(r, { ok: true, texto: 'Hola\nque tal' })
})

test('validarGuion acepta exactamente 20.000 caracteres y rechaza 20.001 citando el máximo', () => {
  assert.equal(validarGuion('a'.repeat(20_000)).ok, true)
  const r = validarGuion('a'.repeat(20_001))
  assert.equal(r.ok, false)
  assert.match(r.error, /20\.000/)
})

test('validarGuion quita caracteres de control salvo salto de línea y tabulador', () => {
  const r = validarGuion('a\u0000b\u0007c\td\ne')
  assert.deepEqual(r, { ok: true, texto: 'abc\td\ne' })
})

test('marcadoresPendientes devuelve la descripción de cada [COMPLETAR: …] y [] si no hay', () => {
  assert.deepEqual(marcadoresPendientes('a [COMPLETAR: oferta] b [COMPLETAR: avatar]'), ['oferta', 'avatar'])
  assert.deepEqual(marcadoresPendientes('guion completo, sin marcadores'), [])
})

test('avisosGuion: un aviso distinto para enlace, precio y credencial; [] para texto limpio', () => {
  const enlace = avisosGuion('Mira https://ejemplo.test/guia')
  const precio = avisosGuion('El curso cuesta 49 €')
  const credencial = avisosGuion('api_key = abc123')
  assert.equal(enlace.length, 1)
  assert.equal(precio.length, 1)
  assert.equal(credencial.length, 1)
  assert.equal(new Set([enlace[0], precio[0], credencial[0]]).size, 3)
  assert.deepEqual(avisosGuion('Pregunta una sola cosa por mensaje y propón una llamada.'), [])
})

test('detectarBloqueos marca precio, enlace y pago con los mismos patrones del validador', () => {
  assert.deepEqual(detectarBloqueos('son 99 euros'), { precio: true, enlace: false, pago: false })
  assert.deepEqual(detectarBloqueos('entra en https://x.test'), { precio: false, enlace: true, pago: false })
  assert.deepEqual(detectarBloqueos('pásame tu IBAN'), { precio: false, enlace: false, pago: true })
  assert.deepEqual(detectarBloqueos('hola, ¿qué tal?'), { precio: false, enlace: false, pago: false })
  // Sin tildes: «garantía» y «financiación» (raíz en español) se detectan igual que en el validador.
  assert.equal(detectarBloqueos('con garantía total').precio, true)
})

test('tokensAprox: caracteres / 4 redondeado hacia arriba', () => {
  assert.equal(tokensAprox('a'.repeat(401)), 101)
  assert.equal(tokensAprox(''), 0)
})
