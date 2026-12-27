import assert from 'node:assert/strict'
import test from 'node:test'
import { ejecutarBarrido } from '../lib/conversiones/barrido.ts'
import { estadoConversiones, pasosApagados, soloCualificados } from '../lib/conversiones/config.ts'
import { juicioCloser, juzgarPersona, leerVeredictos, motivoNoEnviar } from '../lib/conversiones/perfil.ts'
import { despacharCapi } from '../lib/meta/capi-dispatch.ts'
import { evaluarCualificacion } from '../lib/metrics/cualificacion.ts'

const solo = (apagados = []) => ({ soloCualificados: true, apagados: new Set(apagados) })
const todos = { soloCualificados: false, apagados: new Set() }

test('por defecto solo salen cualificados; hace falta escribir «todos» para abrirlo', () => {
  assert.equal(soloCualificados({}), true)
  assert.equal(soloCualificados({ CONVERSIONES_PERFIL: 'cualquier cosa' }), true)
  assert.equal(soloCualificados({ CONVERSIONES_PERFIL: ' Todos ' }), false)
  assert.deepEqual(pasosApagados({ CONVERSIONES_PASOS_APAGADOS: 'asistencia, inventado ,lead' }), [
    'asistencia',
    'lead',
  ])
  assert.equal(estadoConversiones({}).soloCualificados, true)
})

test('cualquier «no» manda; un hueco no es un sí', () => {
  assert.equal(juzgarPersona(false, true), false)
  assert.equal(juzgarPersona(true, false), false)
  assert.equal(juzgarPersona(null, true), true)
  assert.equal(juzgarPersona(null, null), null)
  assert.equal(juicioCloser({ offered: null, result: null }), null, 'una llamada sin marcar no aprueba a nadie')
  assert.equal(juicioCloser({ offered: true, result: 'no_cualificado' }), false)
})

test('con el filtro, quien no encaja no sale en ningún paso y la venta sale siempre', () => {
  for (const paso of ['lead_cualificado', 'agenda', 'asistencia']) {
    assert.equal(motivoNoEnviar(paso, false, solo()), 'no_cualificado', paso)
    assert.equal(motivoNoEnviar(paso, null, solo()), 'sin_dato_de_cualificacion', paso)
    assert.equal(motivoNoEnviar(paso, true, solo()), null, paso)
  }
  assert.equal(motivoNoEnviar('lead', true, solo()), 'solo_cualificados', 'el lead a secas nunca sale con el filtro')
  assert.equal(motivoNoEnviar('venta', false, solo()), null)
  assert.equal(motivoNoEnviar('venta', true, solo(['venta'])), 'paso_apagado')
  assert.equal(motivoNoEnviar('agenda', false, todos), null)
  assert.equal(motivoNoEnviar('lead_cualificado', false, todos), 'no_cualificado', 'su nombre siempre dice la verdad')
})

test('formulario con dos preguntas de situación: cuenta la que declara el problema, esté donde esté', () => {
  const r = (sentir) => [
    { pregunta: '¿Cuál es tu situación laboral actual?', respuesta: 'Trabajo para otra persona presencial' },
    { pregunta: 'Ahora mismo, ¿cuánto estás generando al mes?', respuesta: 'Entre 1.000€ y 2.000€' },
    ...(sentir ? [{ pregunta: '¿Cómo te sientes con tu situación laboral actual?', respuesta: sentir }] : []),
  ]
  assert.equal(evaluarCualificacion(r('Me gusta, pero quiero aumentar mis ingresos')).cualificada, true)
  assert.equal(evaluarCualificacion(r(null)).cualificada, null)
})

const barrer = async (veredictos, cfg = {}) => {
  const enviados = []
  const cadena = {
    select: () => cadena,
    eq: () => cadena,
    in: () => cadena,
    gte: () => cadena,
    order: () => cadena,
    range: () => cadena,
    limit: () => cadena,
    upsert: async () => ({ error: null }),
    then: (ok) => ok({ data: [], error: null }),
  }
  const c = (evento, contactId) => ({ evento, clave: `${evento}-${contactId}`, contactId, ocurrioEn: new Date() })
  const resumen = await ejecutarBarrido({
    sb: { from: () => cadena },
    tenantId: 't',
    leerCfg: async () => ({ CONVERSIONES_ACTIVAS: '1', ...cfg }),
    leer: async () => ({
      candidatos: ['si', 'no', 'nada'].flatMap((k) =>
        ['lead', 'lead_cualificado', 'agenda', 'venta'].map((e) => c(e, k))
      ),
      huecos: [],
    }),
    pruebas: async () => new Set(),
    veredictos: async () => veredictos,
    identidad: async () => ({ ok: true, contacto: {}, clics: {} }),
    despachar: async (a) => {
      enviados.push(a.entrada.eventId)
      return { resultados: [{ plataforma: 'meta', destinoId: 'P', estado: 'enviado' }] }
    },
  })
  return { enviados: enviados.sort(), resumen }
}
const V = new Map([
  ['si', true],
  ['no', false],
])

test('barrido: de quien no encaja solo sale su compra', async () => {
  const { enviados, resumen } = await barrer(V)
  assert.deepEqual(enviados, [
    'agenda_agenda-si',
    'lead_cualificado_lead_cualificado-si',
    'venta_venta-nada',
    'venta_venta-no',
    'venta_venta-si',
  ])
  assert.equal(resumen.omitidos.no_cualificado, 2)
  assert.equal(resumen.omitidos.sin_dato_de_cualificacion, 2)
})

test('barrido: si no se puede leer quién encaja, no sale nadie (salvo compras) y se dice', async () => {
  const { enviados, resumen } = await barrer(null)
  assert.deepEqual(enviados, ['venta_venta-nada', 'venta_venta-no', 'venta_venta-si'])
  assert.match(resumen.huecos.join(), /cualificada/)
})

test('barrido: un paso apagado no sale; con «todos» salen todos los leads', async () => {
  const a = await barrer(V, { CONVERSIONES_PASOS_APAGADOS: 'agenda,venta' })
  assert.deepEqual(a.enviados, ['lead_cualificado_lead_cualificado-si'])
  const b = await barrer(V, { CONVERSIONES_PERFIL: 'todos' })
  assert.equal(b.enviados.filter((x) => x.startsWith('lead_lead-')).length, 3)
  assert.equal(b.enviados.filter((x) => x.startsWith('lead_cualificado')).length, 1)
})

test('leerVeredictos: une formulario y closer, y un fallo de lectura es null, no «nadie encaja»', async () => {
  const resp = (ingresos) => [
    { q: '¿Cómo te sientes con tu situación laboral actual?', a: 'Siento que estoy estancada' },
    { q: '¿Cuánto estás generando al mes?', a: ingresos },
  ]
  const sb = (error = null) => ({
    from: (tabla) => {
      const data =
        tabla === 'contacts'
          ? [
              { id: 'a', respuestas: resp('Más de 3.000€') },
              { id: 'b', respuestas: resp('Menos de 600€') },
              { id: 'c', respuestas: resp('Más de 3.000€') },
              { id: 'd', respuestas: null },
            ]
          : [{ id: '1', contact_id: 'c', offered: false, result: 'no_cualificado' }]
      const q = { select: () => q, eq: () => q, in: () => q, or: () => q, order: () => q, range: () => q }
      q.then = (ok) => ok({ data: error ? null : data, error })
      return q
    },
  })
  const v = await leerVeredictos(sb(), 't', ['a', 'b', 'c', 'd'])
  assert.deepEqual(
    [...v],
    [
      ['a', true],
      ['b', false],
      ['c', false],
      ['d', null],
    ]
  )
  assert.equal(await leerVeredictos(sb({ message: 'x' }), 't', ['a']), null)
})

test('el envío inmediato desde la web tampoco deja pasar un lead sin juzgar', async () => {
  const CFG = { META_PIXEL_ID: '123456789012', META_ACCESS_TOKEN: 't', META_CAPI_ENABLED: 'true' }
  const r = await despacharCapi({
    sb: {},
    tenantId: 't',
    canonicalEventId: null,
    eventName: 'lead',
    eventId: 'e1',
    receivedAt: new Date(),
    body: { properties: { email: 'a@example.com' } },
    cargarConfig: async () => CFG,
  })
  assert.deepEqual(r, { enviado: false, motivo: 'solo_cualificados' })
})
