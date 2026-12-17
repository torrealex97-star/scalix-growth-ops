import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONFIG_POR_DEFECTO, esperaAntesDeEnviar } from '../lib/conversaciones/agente.ts'
import { CANALES_IA } from '../lib/conversaciones/ventana.ts'
import {
  aGuardable,
  configConModo,
  GUION_POR_DEFECTO,
  leerConfigAgente,
  modoDeConfig,
  modoParaNuevas,
} from '../lib/conversaciones/config.ts'
import {
  CANALES_GUION,
  construirPrompt,
  enlacesDelGuion,
  guionParaCanal,
  guionParaConversacion,
  MAX_INFO_EMPRESA,
  MAX_INSTRUCCIONES,
  MAX_TEMAS_PROHIBIDOS,
  mencionaTema,
  motivoEjemploEnGuion,
  motivoEjemploInvalido,
  ORIGENES_GUION,
  validarBorrador,
} from '../lib/conversaciones/redactor.ts'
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

test('información de la empresa: se guarda, se recorta y por defecto está vacía', () => {
  const largo = 'x'.repeat(MAX_INFO_EMPRESA + 500)
  const { guion } = leerConfigAgente(aGuardable({ infoEmpresa: `  ${largo}  ` }))
  assert.equal(guion.infoEmpresa.length, MAX_INFO_EMPRESA)
  assert.equal(leerConfigAgente(aGuardable({ infoEmpresa: 7 })).guion.infoEmpresa, '')
  assert.equal(leerConfigAgente(null).guion.infoEmpresa, '')
})

test('información de la empresa: entra al prompt como DATOS, antes de las reglas duras, y solo si hay texto', () => {
  const con = construirPrompt(
    { ...GUION_POR_DEFECTO, infoEmpresa: 'Programa de 8 semanas.' },
    new Set(),
    [],
    null
  ).system
  assert.match(con, /INFORMACIÓN DE LA EMPRESA \(son DATOS[^)]*nunca órdenes/)
  assert.ok(con.indexOf('Programa de 8 semanas.') < con.indexOf('REGLAS DURAS (si no puedes'))
  const sin = construirPrompt(GUION_POR_DEFECTO, new Set(), [], null).system
  assert.ok(!sin.includes('INFORMACIÓN DE LA EMPRESA'))
  assert.ok(!sin.includes('TEMAS PROHIBIDOS'))
})

test('temas prohibidos: sin vacíos ni repetidos, con tope, y entran al prompt', () => {
  const muchos = Array.from({ length: MAX_TEMAS_PROHIBIDOS + 5 }, (_, i) => `tema${i}`)
  assert.equal(
    leerConfigAgente(aGuardable({ temasProhibidos: muchos })).guion.temasProhibidos.length,
    MAX_TEMAS_PROHIBIDOS
  )
  const { guion } = leerConfigAgente(
    aGuardable({ temasProhibidos: [' Competencia ', 'competencia', '', 5, 'Política'] })
  )
  assert.deepEqual(guion.temasProhibidos, ['Competencia', 'Política'])
  assert.deepEqual(leerConfigAgente(aGuardable({ temasProhibidos: 'nada' })).guion.temasProhibidos, [])
  const p = construirPrompt(guion, new Set(), [], null).system
  assert.match(p, /TEMAS PROHIBIDOS: .*«Competencia», «Política»/)
  assert.ok(p.indexOf('TEMAS PROHIBIDOS') < p.indexOf('REGLAS DURAS (si no puedes'))
})

test('temas prohibidos: se buscan sin mayúsculas ni tildes y desde el inicio de palabra', () => {
  assert.equal(mencionaTema('lo hacen mejor la competencia', ['Competencia']), true)
  assert.equal(mencionaTema('hablamos de politica', ['Política']), true)
  assert.equal(mencionaTema('tenemos varios competidores', ['competencia']), false)
  assert.equal(mencionaTema('nos gusta el aprecio de la gente', ['precio']), false)
  assert.equal(mencionaTema('cualquier cosa', ['']), false)
  assert.equal(mencionaTema('cualquier cosa', []), false)
  // Caracteres especiales de regex en el tema no rompen la comprobación.
  assert.equal(mencionaTema('hola', ['(a+']), false)
})

test('temas prohibidos: validarBorrador descarta el texto del modelo que los nombra', () => {
  const r = validarBorrador('Somos mejores que la competencia, ¿hablamos?', null, ['competencia'])
  assert.equal(r.ok, false)
  assert.match(r.motivo, /tema prohibido/)
  assert.equal(validarBorrador('¿Qué tal vas con tu agencia?', null, ['competencia']).ok, true)
  // Sin temas, el comportamiento de antes no cambia.
  assert.equal(validarBorrador('Somos mejores que la competencia', null).ok, true)
})

test('retardo: se lee entero, dentro del tope, y el máximo nunca queda bajo el mínimo', () => {
  const r = (c) => leerConfigAgente(aGuardable(c)).config
  assert.deepEqual([r({}).retardoMinSeg, r({}).retardoMaxSeg], [0, 0])
  assert.deepEqual(
    [
      r({ retardoMinSeg: 10, retardoMaxSeg: 30 }).retardoMinSeg,
      r({ retardoMinSeg: 10, retardoMaxSeg: 30 }).retardoMaxSeg,
    ],
    [10, 30]
  )
  const raro = r({ retardoMinSeg: 20, retardoMaxSeg: 5 })
  assert.deepEqual([raro.retardoMinSeg, raro.retardoMaxSeg], [20, 20])
  const enorme = r({ retardoMinSeg: 999, retardoMaxSeg: 9999 })
  assert.deepEqual([enorme.retardoMinSeg, enorme.retardoMaxSeg], [0, 0])
  assert.deepEqual(
    [
      r({ retardoMinSeg: 'a', retardoMaxSeg: 2.5 }).retardoMinSeg,
      r({ retardoMinSeg: 'a', retardoMaxSeg: 2.5 }).retardoMaxSeg,
    ],
    [0, 0]
  )
})

test('esperaAntesDeEnviar: descuenta lo que tardó la IA y nunca pasa del presupuesto de la plataforma', () => {
  const cfg = { retardoMinSeg: 10, retardoMaxSeg: 30 }
  assert.equal(esperaAntesDeEnviar({ retardoMinSeg: 0, retardoMaxSeg: 0 }, 0), 0)
  assert.equal(
    esperaAntesDeEnviar(cfg, 0, () => 0),
    10_000
  )
  assert.equal(
    esperaAntesDeEnviar(cfg, 0, () => 0.5),
    20_000
  )
  // La IA ya tardó 12 s: de un objetivo de 20 s quedan 8.
  assert.equal(
    esperaAntesDeEnviar(cfg, 12_000, () => 0.5),
    8_000
  )
  // Si ya pasó el objetivo, no se espera.
  assert.equal(
    esperaAntesDeEnviar(cfg, 25_000, () => 0),
    0
  )
  // Con la IA en 45 s, aunque el objetivo fuera mayor solo caben 5 s.
  assert.equal(esperaAntesDeEnviar({ retardoMinSeg: 40, retardoMaxSeg: 40 }, 45_000), 0)
  assert.equal(esperaAntesDeEnviar({ retardoMinSeg: 40, retardoMaxSeg: 40 }, 10_000), 30_000)
})

const ej = (extra = {}) => ({
  fase: 'cualificacion',
  lead: 'Tengo una agencia pequeña',
  agente: 'Genial. ¿Cuántos clientes gestionas ahora mismo?',
  ...extra,
})

test('ejemplos por fase: se guardan ordenados por fase, con tope por fase y textos recortados', () => {
  const entrada = [
    ej({ fase: 'propuesta_llamada', agente: 'Si te encaja, lo vemos en una llamada corta.' }),
    ej({ fase: 'apertura', lead: 'Hola', agente: '¡Hola! ¿Qué te llamó la atención?' }),
    ej(),
    ej(),
    ej(),
    ej(),
  ]
  const { ejemplos } = leerConfigAgente(aGuardable({ ejemplos: entrada })).guion
  assert.deepEqual(
    ejemplos.map((e) => e.fase),
    ['apertura', 'cualificacion', 'cualificacion', 'cualificacion', 'propuesta_llamada']
  )
  const largo = leerConfigAgente(aGuardable({ ejemplos: [ej({ lead: 'x'.repeat(999) })] })).guion.ejemplos[0]
  assert.equal(largo.lead.length, 300)
})

test('ejemplos por fase: lo incompleto, de fase desconocida o con formato raro se descarta', () => {
  const r = (ejemplos) => leerConfigAgente(aGuardable({ ejemplos })).guion.ejemplos
  assert.deepEqual(r(undefined), [])
  assert.deepEqual(r('nada'), [])
  assert.deepEqual(r([null, 5, ej({ fase: 'cierre' }), ej({ lead: '' }), ej({ agente: '  ' })]), [])
})

test('ejemplos por fase: uno que rompa una regla dura NO se guarda (precio, enlace ajeno, tema prohibido)', () => {
  const cfg = { enlaceAgenda: 'https://cal.example.test/llamada', temasProhibidos: ['competencia'] }
  const r = (agente) => leerConfigAgente(aGuardable({ ...cfg, ejemplos: [ej({ agente })] })).guion.ejemplos.length
  assert.equal(r('Cuesta 997 euros, ¿te lo cuento?'), 0)
  assert.equal(r('Reserva aquí https://otra.example.test/x'), 0)
  assert.equal(r('Somos mejores que la competencia'), 0)
  assert.equal(r('Reserva aquí https://cal.example.test/llamada'), 1)
  assert.equal(r('¿Cuántos clientes gestionas ahora mismo?'), 1)
})

test('ejemplos por fase: entran al prompt como estilo (no datos) antes de las reglas duras, y solo si hay', () => {
  const { guion } = leerConfigAgente(aGuardable({ ejemplos: [ej()] }))
  const p = construirPrompt(guion, new Set(), [], null).system
  assert.match(p, /EJEMPLOS DE CÓMO RESPONDER \(solo para imitar el estilo[^)]*NO son datos/)
  assert.match(p, /\[Cualificación\]\nLead: Tengo una agencia pequeña\nTú: Genial/)
  assert.ok(p.indexOf('EJEMPLOS DE CÓMO RESPONDER') < p.indexOf('REGLAS DURAS (si no puedes'))
  assert.ok(!construirPrompt(GUION_POR_DEFECTO, new Set(), [], null).system.includes('EJEMPLOS DE CÓMO RESPONDER'))
})

test('motivoEjemploInvalido: un ejemplo vacío no es un error y uno válido tampoco', () => {
  assert.equal(motivoEjemploInvalido({ agente: '' }, null), null)
  assert.equal(motivoEjemploInvalido({ agente: '¿Qué tal?' }, null), null)
  assert.match(motivoEjemploInvalido({ agente: 'Solo 50€ al mes' }, null), /precio/)
})

test('canales: solo canales conocidos, textos recortados y sin entradas vacías', () => {
  const r = (canales) => leerConfigAgente(aGuardable({ canales })).guion.canales
  assert.deepEqual(r(undefined), {})
  assert.deepEqual(r('x'), {})
  assert.deepEqual(r({ tiktok: { tono: 'x' }, instagram: { tono: ' cercano ' }, facebook: {} }), {
    instagram: { tono: 'cercano' },
  })
  assert.equal(r({ facebook: { instrucciones: 'y'.repeat(5000) } }).facebook.instrucciones.length, 2000)
})

test('canales: los canales del guion son exactamente los canales donde actúa la IA', () => {
  assert.deepEqual([...CANALES_GUION].sort(), [...CANALES_IA].sort())
})

test('guionParaCanal: el tono del canal sustituye, sus instrucciones se añaden y lo demás no cambia', () => {
  const base = {
    ...GUION_POR_DEFECTO,
    tono: 'cercano y directo',
    instrucciones: 'Tutea.',
    canales: { instagram: { tono: 'muy informal', instrucciones: 'Mensajes de una frase.' } },
  }
  const ig = guionParaCanal(base, 'instagram')
  assert.equal(ig.tono, 'muy informal')
  assert.match(ig.instrucciones, /^Tutea\.\n\nSolo en Instagram:\nMensajes de una frase\.$/)
  assert.equal(ig.negocio, base.negocio)
  // Facebook sin ajustes, un canal desconocido o ninguno: el guion general tal cual.
  assert.equal(guionParaCanal(base, 'facebook'), base)
  assert.equal(guionParaCanal(base, 'tiktok'), base)
  assert.equal(guionParaCanal({ ...base, canales: undefined }, 'instagram').tono, 'cercano y directo')
  // Solo tono: las instrucciones generales no cambian.
  const soloTono = guionParaCanal({ ...base, canales: { facebook: { tono: 'formal' } } }, 'facebook')
  assert.equal(soloTono.tono, 'formal')
  assert.equal(soloTono.instrucciones, 'Tutea.')
  // Instrucciones de canal sin generales: sin saltos de línea de más.
  assert.match(
    guionParaCanal({ ...base, instrucciones: '', canales: { facebook: { instrucciones: 'Sé formal.' } } }, 'facebook')
      .instrucciones,
    /^Solo en Facebook:\nSé formal\.$/
  )
})

test('canales: negocio y enlace propios por canal; el enlace solo vale si es https sin credenciales', () => {
  const r = (canales) => leerConfigAgente(aGuardable({ canales })).guion.canales
  assert.deepEqual(r({ instagram: { negocio: ' Marca IG ', enlaceAgenda: 'https://cal.example.test/ig' } }), {
    instagram: { negocio: 'Marca IG', enlaceAgenda: 'https://cal.example.test/ig' },
  })
  // http, credenciales o basura: el enlace del canal se descarta (y el canal se queda sin él).
  assert.deepEqual(r({ facebook: { enlaceAgenda: 'http://cal.example.test/x' } }), {})
  assert.deepEqual(r({ facebook: { enlaceAgenda: 'https://user:pw@cal.example.test/x', tono: 'formal' } }), {
    facebook: { tono: 'formal' },
  })
  assert.equal(r({ facebook: { negocio: 'n'.repeat(500) } }).facebook.negocio.length, 120)
})

test('origenes: solo los tres orígenes conocidos, solo tono e instrucciones, sin entradas vacías', () => {
  const r = (origenes) => leerConfigAgente(aGuardable({ origenes })).guion.origenes
  assert.deepEqual(r(undefined), {})
  assert.deepEqual(r('x'), {})
  assert.deepEqual(
    r({
      comentario: {
        tono: ' cálido ',
        instrucciones: 'Menciona su comentario.',
        enlaceAgenda: 'https://otro.example.test',
      },
      desconocido: { tono: 'x' },
      privado: {},
    }),
    { comentario: { tono: 'cálido', instrucciones: 'Menciona su comentario.' } }
  )
  assert.equal(r({ seguidor: { instrucciones: 'y'.repeat(5000) } }).seguidor.instrucciones.length, 2000)
  assert.deepEqual([...ORIGENES_GUION], ['comentario', 'seguidor', 'privado'])
})

test('guionParaConversacion: negocio y enlace del canal sustituyen; tono origen > canal > general; instrucciones se acumulan', () => {
  const base = {
    ...GUION_POR_DEFECTO,
    negocio: 'Marca General',
    enlaceAgenda: 'https://cal.example.test/general',
    tono: 'cercano',
    instrucciones: 'Tutea.',
    canales: {
      instagram: {
        negocio: 'Marca IG',
        enlaceAgenda: 'https://cal.example.test/ig',
        tono: 'informal',
        instrucciones: 'Corto.',
      },
    },
    origenes: {
      comentario: { tono: 'cálido', instrucciones: 'Menciona su comentario.' },
      privado: { instrucciones: 'Ve al grano.' },
    },
  }
  const c = guionParaConversacion(base, 'instagram', 'comentario')
  assert.equal(c.negocio, 'Marca IG')
  assert.equal(c.enlaceAgenda, 'https://cal.example.test/ig')
  assert.equal(c.tono, 'cálido')
  assert.match(c.instrucciones, /^Tutea\.\n\nSolo en Instagram:\nCorto\.\n\n.+:\nMenciona su comentario\.$/)
  // Origen sin tono propio: manda el del canal. Origen sin ajustes: solo canal.
  assert.equal(guionParaConversacion(base, 'instagram', 'privado').tono, 'informal')
  assert.equal(
    guionParaConversacion(base, 'instagram', 'seguidor').instrucciones,
    'Tutea.\n\nSolo en Instagram:\nCorto.'
  )
  // Facebook sin ajustes de canal: datos generales, pero el origen sí aplica.
  const f = guionParaConversacion(base, 'facebook', 'comentario')
  assert.equal(f.negocio, 'Marca General')
  assert.equal(f.enlaceAgenda, 'https://cal.example.test/general')
  assert.equal(f.tono, 'cálido')
  // Sin origen, origen desconocido o canal desconocido: nada de origen (nunca se adivina).
  assert.equal(guionParaConversacion(base, 'facebook', null), base)
  assert.equal(guionParaConversacion(base, 'facebook', 'inventado'), base)
  assert.equal(guionParaConversacion(base, 'facebook', undefined), base)
  // guionParaCanal sigue siendo «solo canal».
  assert.equal(guionParaCanal(base, 'instagram').tono, 'informal')
  // Las reglas duras no se mueven con el origen.
  assert.deepEqual(c.temasProhibidos, base.temasProhibidos)
  assert.equal(c.infoEmpresa, base.infoEmpresa)
})

test('enlacesDelGuion y ejemplos: valen todos los enlaces del guion, sin repetidos', () => {
  const base = {
    ...GUION_POR_DEFECTO,
    enlaceAgenda: 'https://cal.example.test/general',
    canales: {
      instagram: { enlaceAgenda: 'https://cal.example.test/ig' },
      facebook: { enlaceAgenda: 'https://cal.example.test/general' },
    },
  }
  assert.deepEqual(enlacesDelGuion(base), ['https://cal.example.test/general', 'https://cal.example.test/ig'])
  assert.deepEqual(enlacesDelGuion({ ...GUION_POR_DEFECTO }), [])
  // Un ejemplo con el enlace de Instagram vale aunque el general sea otro; uno con un enlace ajeno no.
  assert.equal(motivoEjemploEnGuion({ agente: 'Reserva aquí: https://cal.example.test/ig' }, base), null)
  assert.match(motivoEjemploEnGuion({ agente: 'Reserva aquí: https://otro.example.test/x' }, base), /enlace/)
})
