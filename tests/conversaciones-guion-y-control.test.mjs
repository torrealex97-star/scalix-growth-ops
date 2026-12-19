import { test } from 'node:test'
import assert from 'node:assert/strict'
import { construirPrompt } from '../lib/conversaciones/redactor.ts'
import { aGuardable, leerConfigAgente } from '../lib/conversaciones/config.ts'

// El guion de texto versionado (#834) y el centro de control (#835: instrucciones, datos, temas, ejemplos) conviven en el
// mismo prompt. Aquí se fija que ninguno pisa al otro y que las reglas duras siguen mandando al final.

const GUION = {
  negocio: 'Mi negocio',
  tono: 'cercano',
  pasos: [],
  objeciones: [],
  enlaceAgenda: 'https://cal.example/llamada',
  hechosPermitidos: [],
  oferta: 'Programa de ventas',
  avatar: 'Dueños de agencia',
  llamada: 'Llamada de 15 min',
  instrucciones: 'Tutea siempre.',
  infoEmpresa: 'Programa de 8 semanas.',
  temasProhibidos: ['política'],
  ejemplos: [{ fase: 'apertura', lead: 'Hola', agente: '¡Hola! ¿Qué tal?' }],
}

test('el prompt lleva el guion de texto Y las secciones del centro de control, con las reglas duras al final', () => {
  const { system } = construirPrompt(
    GUION,
    new Set(),
    [{ autor: 'lead', texto: 'hola' }],
    null,
    'TEXTO DEL GUION DEL TENANT'
  )
  const pos = (t) => system.indexOf(t)
  for (const t of [
    'GUION DEL NEGOCIO',
    'TEXTO DEL GUION DEL TENANT',
    'EJEMPLOS DE CÓMO RESPONDER',
    'INFORMACIÓN DE LA EMPRESA',
    'TEMAS PROHIBIDOS',
    'INSTRUCCIONES ADICIONALES DEL EQUIPO',
    'REGLAS DURAS (si no puedes cumplirlas',
  ])
    assert.ok(pos(t) >= 0, `falta «${t}» en el prompt`)
  assert.ok(pos('GUION DEL NEGOCIO') < pos('INSTRUCCIONES ADICIONALES DEL EQUIPO'), 'el guion de texto va antes')
  assert.ok(
    pos('INSTRUCCIONES ADICIONALES DEL EQUIPO') < pos('REGLAS DURAS (si no puedes cumplirlas'),
    'las reglas duras mandan al final'
  )
})

test('sin guion de texto el prompt sigue funcionando con las secciones del centro de control', () => {
  const { system } = construirPrompt(GUION, new Set(), [], null, null)
  assert.ok(!system.includes('GUION DEL NEGOCIO'))
  assert.ok(system.includes('INSTRUCCIONES ADICIONALES DEL EQUIPO'))
  assert.ok(system.includes('REGLAS DURAS (si no puedes cumplirlas'))
})

test('la configuración guarda y devuelve los campos de la plantilla (oferta, avatar, llamada) junto a los del control', () => {
  const guardado = leerConfigAgente(aGuardable({ ...GUION, activo: false }))
  const g = guardado.guion
  assert.equal(g.oferta, 'Programa de ventas')
  assert.equal(g.avatar, 'Dueños de agencia')
  assert.equal(g.llamada, 'Llamada de 15 min')
  assert.equal(g.instrucciones, 'Tutea siempre.')
  assert.equal(g.infoEmpresa, 'Programa de 8 semanas.')
  assert.deepEqual(g.temasProhibidos, ['política'])
})
