import assert from 'node:assert/strict'
import test from 'node:test'
import { leerCandidatos } from '../lib/conversiones/barrido.ts'
import { preguntasDeOpciones, preguntasDeTypeform } from '../lib/conversiones/formularios.ts'
import { decidirAviso } from '../lib/conversiones/perfil.ts'
import { contarDuenos } from '../lib/conversiones/propietario.ts'
import { saludMedicion, solucionDeRechazo } from '../lib/conversiones/salud.ts'

const META = { plataforma: 'meta', campana: null, en: 0, toque: { en: 0 } }
const solo = { soloCualificados: true, apagados: new Set() }

test('un lead cualificado sale a su plataforma; no cualificado, de prueba u orgánico, a ninguna', () => {
  const x = { veredicto: true, dueno: META, prueba: false }
  assert.deepEqual(decidirAviso('lead_cualificado', x, solo), { a: 'meta' })
  assert.deepEqual(decidirAviso('agenda', { ...x, veredicto: false }, solo), { no: 'no_cualificado' })
  assert.deepEqual(decidirAviso('agenda', { ...x, veredicto: null }, solo), { no: 'sin_dato_de_cualificacion' })
  assert.deepEqual(decidirAviso('venta', { ...x, prueba: true }, solo), { no: 'contacto_de_prueba' })
  assert.deepEqual(decidirAviso('venta', { ...x, dueno: { plataforma: null, motivo: 'organico' } }, solo), {
    no: 'organico',
  })
  assert.deepEqual(decidirAviso('venta', { ...x, dueno: undefined }, solo), { no: 'sin_rastro' })
})

/** Base simulada: cada tabla devuelve sus filas, sin filtrar. */
const baseDe = (tablas) => ({
  from(tabla) {
    const r = { data: tablas[tabla] ?? [], error: null }
    const q = new Proxy(
      {},
      { get: (_, k) => (k === 'then' ? (ok) => ok(r) : k === 'range' ? async (a) => (a ? { data: [] } : r) : () => q) }
    )
    return q
  },
})

test('quien rellena dos veces o reagenda cuenta una vez, y un formulario excluido no cuenta', async () => {
  const evento = (id, form_id, dia) => ({
    id,
    contact_id: 'k1',
    occurred_at: `2026-12-${dia}T10:00:00Z`,
    event_name: 'typeform.formulario.enviado',
    properties: { form_id },
  })
  const cita = (id, dia) => ({
    id,
    contact_id: 'k1',
    status: 'scheduled',
    created_at: `2026-12-${dia}T11:00:00Z`,
    appointment_datetime: '2026-12-30T10:00:00Z',
  })
  const sb = baseDe({
    canonical_events: [evento('e1', 'a', 20), evento('e2', 'a', 21), { ...evento('e3', 'b', 19), contact_id: 'k2' }],
    appointments: [cita('c1', 20), cita('c2', 22)],
  })
  const r = await leerCandidatos(sb, 't', new Date('2026-12-15T00:00:00Z'), { preguntas: {}, fuera: ['typeform:b'] })
  const de = (e) => r.candidatos.filter((c) => c.evento === e).map((c) => [c.clave, c.ocurrioEn.toISOString()])
  assert.deepEqual(de('agenda'), [['k1', '2026-12-20T11:00:00.000Z']])
  assert.ok(!r.candidatos.some((c) => c.contactId === 'k2'))
  assert.equal(de('lead_cualificado').length, 1)
  assert.equal(de('lead_cualificado')[0][1], '2026-12-20T10:00:00.000Z', 'cuenta la primera vez')
  assert.ok(r.repetidos >= 2)
})

test('las preguntas de Typeform se juntan de varias respuestas y las de texto libre no salen', () => {
  const p = (title, ...labels) => ({ type: 'multiple_choice', title, choices: labels.map((label) => ({ label })) })
  assert.deepEqual(
    preguntasDeTypeform([
      [{ type: 'short_text', title: '¿Cómo te llamas?' }, p('¿Ingresos?', 'Menos', 'Más')],
      [{ type: 'short_text', title: '¿Cómo te llamas?' }, p('¿Edad?', '18-30'), p('¿Ingresos?', 'Menos', 'Más')],
    ]),
    [
      { texto: '¿Edad?', opciones: ['18-30'] },
      { texto: '¿Ingresos?', opciones: ['Menos', 'Más'] },
    ]
  )
})

test('sin definición, solo es de opciones lo que se repite; lo que dijo una sola persona no viaja', () => {
  const persona = (ingresos, historia) => [
    { pregunta: '¿Ingresos?', respuesta: ingresos },
    { pregunta: 'Cuéntame', respuesta: historia },
  ]
  const r = preguntasDeOpciones([
    persona('Más', 'a'),
    persona('Más', 'b'),
    persona('Menos', 'c'),
    persona('menos', 'd'),
    persona('Más', 'e'),
    persona('Solo mi caso', 'f'),
  ])
  assert.deepEqual(r, [{ texto: '¿Ingresos?', opciones: ['Más', 'Menos'] }])
})

const salud = (extra = {}) =>
  saludMedicion({
    total: 10,
    reparto: contarDuenos([]),
    repetidos: 0,
    conVisita: { total: 10, unidas: 10 },
    anunciosActivos: { total: 3, sinUtm: 0 },
    rechazos: [],
    pixelMeta: [{ evento: 'PageView', n: 90 }],
    metaConectado: true,
    ultimoEnviado: null,
    ...extra,
  })

test('la salud señala otro emisor, enlaces mal puestos y rechazos, cada uno con su arreglo', () => {
  assert.deepEqual(
    salud().map((r) => r.id),
    ['todo-bien', 'unico-emisor']
  )
  const mal = salud({
    pixelMeta: [
      { evento: 'PageView', n: 90 },
      { evento: 'Lead', n: 12 },
    ],
    reparto: contarDuenos([{ plataforma: null, motivo: 'utm_sin_rellenar' }]),
    rechazos: [{ plataforma: 'meta', n: 2, motivo: 'Error validating access token' }],
    conVisita: { total: 10, unidas: 3 },
  })
  assert.deepEqual(
    mal.map((r) => r.id),
    ['rechazo-meta', 'otro-emisor', 'utm', 'visitas']
  )
  assert.ok(mal.every((r) => r.tono === 'ambar' && r.solucion))
  assert.match(solucionDeRechazo('Error validating access token'), /caducado/)
})

test('si Meta no deja mirar, se dice; no se da por bueno', () => {
  const r = salud({ pixelMeta: null })
  assert.ok(r.some((x) => x.id === 'sin-comprobar'))
  assert.ok(!r.some((x) => x.id === 'unico-emisor'))
})
