import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIG_POR_DEFECTO } from '../lib/conversaciones/agente.ts'
import {
  aGuardable,
  configConModo,
  GUION_POR_DEFECTO,
  leerConfigAgente,
  modoDeConfig,
  modoParaNuevas,
} from '../lib/conversaciones/config.ts'
import { construirPrompt, MAX_INSTRUCCIONES } from '../lib/conversaciones/redactor.ts'
import {
  calcularPreparacion,
  CONEXION_VACIA,
  evaluarSalidaAutonomo,
  faltasDelGuion,
  tasaAprobacionBorradores,
} from '../lib/conversaciones/preparacion.ts'
import { diagnosticarCuerpo, leerDiagnosticoWebhook } from '../lib/conversaciones/diagnostico-webhook.ts'

const guionOk = {
  ...GUION_POR_DEFECTO,
  negocio: 'Acme',
  pasos: [{ clave: 'ingresos', objetivo: 'sus ingresos mensuales' }],
  enlaceAgenda: 'https://cal.example.com/acme',
}
const conexionOk = {
  tokenConfigurado: true,
  locationConfigurado: true,
  secretoConfigurado: true,
  permisoConversaciones: 'ok',
  ultimoEntranteEn: '2026-12-16T10:00:00.000Z',
}

// ─── Modos ───────────────────────────────────────────────────────────────────────────────────────────────────────

test('modos: por defecto todo apagado y las conversaciones nuevas nacen con la IA apagada', () => {
  const { config } = leerConfigAgente(null)
  assert.equal(modoDeConfig(config), 'off')
  assert.equal(config.modoNuevas, 'off')
  assert.equal(modoParaNuevas(config), 'off')
})

test('modos: cada modo fija los tres interruptores a la vez y no toca topes, horario ni reparto', () => {
  const base = {
    ...CONFIG_POR_DEFECTO,
    maxEnviosDia: 77,
    maxSeguidosSinRespuesta: 4,
    horario: { desde: 10, hasta: 20, zona: 'Europe/Madrid' },
    repartoAutomatico: true,
  }
  const b = configConModo(base, 'borrador')
  assert.deepEqual([b.activo, b.permitirAutonomo, b.modoNuevas], [true, false, 'borrador'])
  const a = configConModo(base, 'autonomo')
  assert.deepEqual([a.activo, a.permitirAutonomo, a.modoNuevas], [true, true, 'autonomo'])
  const o = configConModo(a, 'off')
  assert.deepEqual([o.activo, o.permitirAutonomo, o.modoNuevas], [false, false, 'off'])
  for (const c of [a, b, o]) {
    assert.equal(c.maxEnviosDia, 77)
    assert.equal(c.maxSeguidosSinRespuesta, 4)
    assert.equal(c.repartoAutomatico, true)
    assert.deepEqual(c.horario, base.horario)
  }
})

test('modos: ida y vuelta, y bajar de autónomo a borrador QUITA el permiso de enviar solo', () => {
  for (const m of ['off', 'borrador', 'autonomo']) assert.equal(modoDeConfig(configConModo(CONFIG_POR_DEFECTO, m)), m)
  const bajado = configConModo(configConModo(CONFIG_POR_DEFECTO, 'autonomo'), 'borrador')
  assert.equal(bajado.permitirAutonomo, false)
})

test('modos: una config antigua con autónomo permitido se enseña como AUTÓNOMO, nunca como borrador', () => {
  const vieja = JSON.stringify({ activo: true, permitirAutonomo: true })
  const { config } = leerConfigAgente(vieja)
  assert.equal(config.modoNuevas, 'off')
  assert.equal(modoDeConfig(config), 'autonomo')
})

test('modos: las nuevas solo heredan el modo si el agente está encendido; un valor raro cae a «off»', () => {
  assert.equal(modoParaNuevas({ ...CONFIG_POR_DEFECTO, activo: false, modoNuevas: 'borrador' }), 'off')
  assert.equal(modoParaNuevas({ ...CONFIG_POR_DEFECTO, activo: true, modoNuevas: 'borrador' }), 'borrador')
  const raro = leerConfigAgente(JSON.stringify({ activo: true, modoNuevas: 'todo' })).config
  assert.equal(raro.modoNuevas, 'off')
})

// ─── Instrucciones (el prompt editable) ──────────────────────────────────────────────────────────────────────────

test('instrucciones: se guardan, se recortan al máximo y pasan por la lectura segura', () => {
  const largo = 'x'.repeat(MAX_INSTRUCCIONES + 500)
  const { guion } = leerConfigAgente(aGuardable({ ...guionOk, instrucciones: `  ${largo}  ` }))
  assert.equal(guion.instrucciones.length, MAX_INSTRUCCIONES)
  assert.equal(leerConfigAgente(aGuardable({ instrucciones: 42 })).guion.instrucciones, '')
  assert.equal(leerConfigAgente(null).guion.instrucciones, '')
})

test('instrucciones: entran al prompt ANTES de las reglas duras y no las desplazan', () => {
  const { system } = construirPrompt(
    { ...guionOk, instrucciones: 'Tutea siempre y usa humor suave.' },
    new Set(),
    [],
    null
  )
  const iInstr = system.indexOf('Tutea siempre')
  const iReglas = system.indexOf('REGLAS DURAS (si no puedes')
  assert.ok(iInstr > -1 && iReglas > -1 && iInstr < iReglas)
  assert.match(system, /Nunca des ni insinúes precios/)
  assert.match(system, /Nunca afirmes que eres una persona/)
})

test('instrucciones: vacías o en blanco no añaden bloque al prompt', () => {
  for (const instrucciones of [undefined, '', '   \n ']) {
    const { system } = construirPrompt({ ...guionOk, instrucciones }, new Set(), [], null)
    assert.doesNotMatch(system, /INSTRUCCIONES ADICIONALES/)
  }
})

// ─── Preparación ─────────────────────────────────────────────────────────────────────────────────────────────────

test('preparación: sin nada, el primer paso es conectar GHL y no está listo', () => {
  const p = calcularPreparacion(CONEXION_VACIA, CONFIG_POR_DEFECTO, GUION_POR_DEFECTO)
  assert.equal(p.listo, false)
  assert.equal(p.siguiente.id, 'credenciales')
  assert.deepEqual(
    p.pasos.map((x) => x.id),
    ['credenciales', 'permisos', 'secreto', 'webhook', 'guion', 'activar']
  )
})

test('preparación: lo que no se pudo comprobar es PENDIENTE, nunca «ok»', () => {
  const p = calcularPreparacion({ ...conexionOk, permisoConversaciones: 'no_comprobado' }, CONFIG_POR_DEFECTO, guionOk)
  assert.equal(p.pasos.find((x) => x.id === 'permisos').estado, 'pendiente')
  assert.equal(p.listo, false)
  const sin = calcularPreparacion({ ...conexionOk, permisoConversaciones: 'sin_permiso' }, CONFIG_POR_DEFECTO, guionOk)
  assert.match(sin.pasos.find((x) => x.id === 'permisos').detalle, /falta el permiso/)
})

test('preparación: con todo conectado y guion básico está listo y solo falta encender', () => {
  const p = calcularPreparacion(conexionOk, CONFIG_POR_DEFECTO, guionOk)
  assert.equal(p.listo, true)
  assert.equal(p.siguiente.id, 'activar')
  const encendido = calcularPreparacion(conexionOk, configConModo(CONFIG_POR_DEFECTO, 'borrador'), guionOk)
  assert.equal(encendido.siguiente, null)
})

test('preparación: el guion exige negocio con nombre, un paso y enlace de agenda', () => {
  assert.deepEqual(faltasDelGuion(guionOk), [])
  assert.equal(faltasDelGuion(GUION_POR_DEFECTO).length, 3)
  assert.equal(faltasDelGuion({ ...guionOk, enlaceAgenda: null }).length, 1)
})

// ─── Salida a autónomo ───────────────────────────────────────────────────────────────────────────────────────────

test('autónomo: sin datos o con pocos borradores aprobados NO se recomienda, con motivo claro', () => {
  assert.equal(evaluarSalidaAutonomo(null).recomendable, false)
  const poco = evaluarSalidaAutonomo({ aprobados: 3, descartados: 0 })
  assert.equal(poco.recomendable, false)
  assert.match(poco.motivo, /3 borradores/)
})

test('autónomo: muchos descartes bloquean la recomendación; buen ratio la permite', () => {
  assert.equal(evaluarSalidaAutonomo({ aprobados: 10, descartados: 8 }).recomendable, false)
  assert.equal(evaluarSalidaAutonomo({ aprobados: 20, descartados: 2 }).recomendable, true)
})

test('KPI: la tasa de aprobación de borradores es null sin revisados (no 0 %) y aprobados/revisados si los hay', () => {
  assert.equal(tasaAprobacionBorradores(null), null)
  assert.equal(tasaAprobacionBorradores({ aprobados: 0, descartados: 0 }), null)
  assert.equal(tasaAprobacionBorradores({ aprobados: 3, descartados: 1 }), 75)
})

// ─── Diagnóstico del webhook ─────────────────────────────────────────────────────────────────────────────────────

const cuerpoOk = {
  messageId: 'm1',
  conversationId: 'c1',
  contactId: 'k1',
  direction: 'inbound',
  messageType: 'TYPE_INSTAGRAM',
  body: 'hola',
  dateAdded: '2026-12-16T10:00:00Z',
}

test('diagnóstico: un cuerpo completo no genera nada', () => {
  assert.equal(diagnosticarCuerpo(cuerpoOk), null)
})

test('diagnóstico: dice QUÉ campos faltan por nombre y qué claves sí llegaron, sin guardar valores', () => {
  const d = diagnosticarCuerpo(
    { conversationId: 'c1', body: 'secreto del lead', extra: 1 },
    new Date('2026-12-16T10:00:00Z')
  )
  assert.deepEqual(d.faltan, ['messageId', 'dateAdded', 'direction', 'messageType'])
  assert.deepEqual(d.recomendados, ['contactId', 'origen'])
  assert.deepEqual(d.claves, ['conversationId', 'body', 'extra'])
  assert.doesNotMatch(JSON.stringify(d), /secreto del lead/)
  assert.equal(d.en, '2026-12-16T10:00:00.000Z')
})

test('diagnóstico: acepta los alias que la ingesta ya entiende (id, timestamp, type) y trata vacío como ausente', () => {
  assert.equal(
    diagnosticarCuerpo({ ...cuerpoOk, messageId: undefined, id: 'x', dateAdded: undefined, timestamp: 1 }),
    null
  )
  assert.ok(diagnosticarCuerpo({ ...cuerpoOk, direction: '  ' }).faltan.includes('direction'))
  assert.equal(diagnosticarCuerpo('no es un objeto').faltan.length, 5)
})

test('diagnóstico: lo guardado se lee sin fiarse (JSON roto, fecha rara, tipos erróneos)', () => {
  assert.equal(leerDiagnosticoWebhook('{no json'), null)
  assert.equal(leerDiagnosticoWebhook({ en: 'ayer' }), null)
  const d = leerDiagnosticoWebhook(JSON.stringify({ en: '2026-12-16T10:00:00Z', faltan: ['a', 3], claves: 'x' }))
  assert.deepEqual(d.faltan, ['a'])
  assert.deepEqual(d.claves, [])
})
