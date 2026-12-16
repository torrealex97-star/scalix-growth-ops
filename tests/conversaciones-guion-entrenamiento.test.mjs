import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_BASE_PROMPT } from '../lib/setting-ai/default-prompt.ts'
import { validarGuion } from '../lib/conversaciones/guion.ts'
import { detectarBloqueos } from '../lib/conversaciones/redactor.ts'

const tab = readFileSync('app/[tenant]/conversaciones/EntrenamientoTab.tsx', 'utf8')

test('la semilla del prompt base no ordena ocultar que es una IA ni «quitarle importancia»', () => {
  assert.doesNotMatch(DEFAULT_BASE_PROMPT, /nunca.{0,60}(reveles|digas|dices).{0,60}(\bia\b|bot)/i)
  assert.doesNotMatch(DEFAULT_BASE_PROMPT, /quit[aá]ndole importancia/i)
  assert.doesNotMatch(DEFAULT_BASE_PROMPT, /jajaja no crack, soy yo/i)
  assert.doesNotMatch(DEFAULT_BASE_PROMPT, /confesi[oó]n directa de ser una ia/i)
})

test('la semilla pide no afirmar ni negar y pasar a una persona si preguntan si es un bot', () => {
  assert.match(DEFAULT_BASE_PROMPT, /no lo afirmes ni lo niegues/i)
  assert.match(DEFAULT_BASE_PROMPT, /persona del equipo/i)
})

test('la semilla cabe en un guion guardable (≤ 20.000 caracteres)', () => {
  assert.equal(validarGuion(DEFAULT_BASE_PROMPT).ok, true)
})

test('la semilla no trae precios ni cifras de dinero que el validador bloquearía', () => {
  assert.equal(detectarBloqueos(DEFAULT_BASE_PROMPT).pago, false)
})

test('Entrenamiento lee y escribe el guion del SERVIDOR, con AbortController', () => {
  assert.match(tab, /\/evergreen\/conversaciones\/agente\/guion/)
  assert.match(tab, /new AbortController\(\)/)
  assert.match(tab, /\.abort\(\)/)
  assert.match(tab, /Aplicar al agente/)
  assert.match(tab, /method:\s*'PUT'/)
})

test('localStorage ya no es la fuente del prompt base: solo se importa tras confirmar', () => {
  assert.doesNotMatch(tab, /if \(typeof s\.basePrompt === 'string' && s\.basePrompt\) setBasePrompt\(/)
  assert.match(tab, /Importar/)
  assert.match(tab, /confirm\(/)
  // La escritura local ya no guarda `basePrompt` como dato vivo.
  assert.doesNotMatch(tab, /JSON\.stringify\(\{[^}]*\bbasePrompt\b[^}]*\}\)\s*\n?\s*\)\s*\n?\s*\} catch/)
})

test('«Aplicar al agente» no se puede pulsar con la semilla de ejemplo sin editar', () => {
  const i = tab.indexOf('aplicarAlAgente()}')
  assert.notEqual(i, -1)
  assert.match(tab.slice(i, i + 400), /basePrompt === DEFAULT_BASE_PROMPT/)
})
