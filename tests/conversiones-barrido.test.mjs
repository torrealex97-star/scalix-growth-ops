import test from 'node:test'
import assert from 'node:assert/strict'
import {
  destinosCubiertos,
  necesitaEnvio,
  registrosDeResultados,
  ejecutarBarrido,
  MAX_INTENTOS,
  OMISIONES_DEFINITIVAS,
} from '../lib/conversiones/barrido.ts'

const AHORA = new Date('2026-12-21T22:00:00Z')
const reg = (extra = {}) => ({
  evento: 'venta',
  clave: 'c1',
  plataforma: 'meta',
  destinoId: 'P1',
  estado: 'enviado',
  intentos: 1,
  ...extra,
})
const DE_META = { plataforma: 'meta', campana: 'Campaña', en: 0, toque: { en: 0 } }
const cand = (extra = {}) => ({
  evento: 'venta',
  clave: 'c1',
  contactId: 'k1',
  ocurrioEn: new Date('2026-12-21T09:00:00Z'),
  valor: { importe: 332.83, moneda: 'EUR' },
  ...extra,
})

test('necesitaEnvio: sin registros sí; enviado o omitido definitivo no; fallo con intentos de sobra sí', () => {
  assert.equal(necesitaEnvio([], cand()), true)
  assert.equal(necesitaEnvio([reg()], cand()), false)
  assert.equal(necesitaEnvio([reg({ estado: 'omitido' })], cand()), false)
  assert.equal(necesitaEnvio([reg({ estado: 'fallido', intentos: 2 })], cand()), true)
  assert.equal(necesitaEnvio([reg({ estado: 'fallido', intentos: MAX_INTENTOS })], cand()), false)
  assert.equal(
    necesitaEnvio([reg({ clave: 'otro', estado: 'fallido' })], cand()),
    true,
    'registros de otro hecho no cuentan'
  )
})

test('destinosCubiertos: lo enviado, lo omitido y lo agotado se saltan; un fallo reciente se reintenta', () => {
  const s = destinosCubiertos(
    [
      reg({ plataforma: 'meta', destinoId: 'P1' }),
      reg({ plataforma: 'meta', destinoId: 'P2', estado: 'fallido', intentos: 1 }),
      reg({ plataforma: 'tiktok', destinoId: 'T1', estado: 'fallido', intentos: MAX_INTENTOS }),
      reg({ plataforma: 'google_ads', destinoId: 'G1', estado: 'omitido' }),
    ],
    cand()
  )
  assert.deepEqual([...s].sort(), ['google_ads:G1', 'meta:P1', 'tiktok:T1'])
})

test('registrosDeResultados: guarda enviados, fallidos y omisiones definitivas; las transitorias no se guardan', () => {
  const r = registrosDeResultados(
    cand(),
    [
      { plataforma: 'meta', destinoId: 'P1', estado: 'enviado' },
      { plataforma: 'meta', destinoId: 'P2', estado: 'fallido', error: 'Pixel sin permisos' },
      { plataforma: 'tiktok', destinoId: 'T1', estado: 'omitido', motivo: 'mas_de_7_dias' },
      { plataforma: 'google_ads', destinoId: 'G1', estado: 'omitido', motivo: 'sin_accion_de_conversion' },
      { plataforma: 'tiktok', estado: 'omitido', motivo: 'emisor_apagado' },
    ],
    [reg({ plataforma: 'meta', destinoId: 'P2', estado: 'fallido', intentos: 2 })]
  )
  assert.deepEqual(
    r.map((x) => `${x.plataforma}:${x.destinoId}:${x.estado}:${x.intentos}`),
    ['meta:P1:enviado:1', 'meta:P2:fallido:3', 'tiktok:T1:omitido:1']
  )
  assert.ok(OMISIONES_DEFINITIVAS.has('mas_de_7_dias'))
  assert.ok(!OMISIONES_DEFINITIVAS.has('emisor_apagado'), 'apagado es transitorio: al encender se envía')
  assert.ok(!OMISIONES_DEFINITIVAS.has('reserva_abierta'), 'una reserva puede completarse después')
})

function fakeSb(registros = []) {
  const upserts = []
  const consultas = []
  return {
    upserts,
    consultas,
    from(tabla) {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        gte: () => q,
        order: () => q,
        range: async () => ({ data: registros.map((r) => ({ ...r, destino_id: r.destinoId })), error: null }),
        upsert: async (filas) => (upserts.push(...filas), { error: null }),
      }
      consultas.push(tabla)
      return q
    },
  }
}

const base = (extra = {}) => ({
  tenantId: 't1',
  ahora: AHORA,
  leerCfg: async () => ({ CONVERSIONES_ACTIVAS: '1' }),
  pruebas: async () => new Set(),
  duenos: async (_sb, _t, hechos) => new Map(hechos.map((h) => [h.id, DE_META])),
  identidad: async () => ({ ok: true, contacto: { email: 'a@ejemplo.com' }, clics: {}, avisos: [] }),
  ...extra,
})

test('barrido con el emisor apagado: no lee nada ni envía', async () => {
  let leyo = false
  const r = await ejecutarBarrido({
    ...base({ leerCfg: async () => ({}) }),
    sb: fakeSb(),
    leer: async () => ((leyo = true), { candidatos: [], huecos: [] }),
  })
  assert.equal(r.activo, false)
  assert.equal(leyo, false)
})

test('barrido: envía lo pendiente con event_id determinista, valor cobrado y deja el registro', async () => {
  const sb = fakeSb()
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base(),
    sb,
    leer: async () => ({ candidatos: [cand()], huecos: [] }),
    despachar: async (a) => {
      llamadas.push(a)
      return { resultados: [{ plataforma: 'meta', destinoId: 'P1', estado: 'enviado' }] }
    },
  })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].entrada.eventId, 'venta_c1')
  assert.deepEqual(llamadas[0].entrada.valor, { importe: 332.83, moneda: 'EUR' })
  assert.equal(llamadas[0].consentimiento, 'desconocido')
  assert.equal(r.enviados, 1)
  assert.equal(sb.upserts.length, 1)
  assert.equal(sb.upserts[0].estado, 'enviado')
  assert.equal(sb.upserts[0].destino_id, 'P1')
})

test('barrido: no vuelve a enviar lo ya enviado y reintenta solo el destino que falló', async () => {
  const sb = fakeSb([
    { evento: 'venta', clave: 'c1', plataforma: 'meta', destinoId: 'P1', estado: 'enviado', intentos: 1 },
    { evento: 'venta', clave: 'c1', plataforma: 'meta', destinoId: 'P2', estado: 'fallido', intentos: 1 },
    { evento: 'lead', clave: 'l1', plataforma: 'meta', destinoId: 'P1', estado: 'enviado', intentos: 1 },
  ])
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base(),
    sb,
    leer: async () => ({ candidatos: [cand(), cand({ evento: 'lead', clave: 'l1' })], huecos: [] }),
    despachar: async (a) => (
      llamadas.push(a),
      { resultados: [{ plataforma: 'meta', destinoId: 'P2', estado: 'enviado' }] }
    ),
  })
  assert.equal(r.pendientes, 1, 'el lead ya enviado no está pendiente')
  assert.equal(llamadas.length, 1)
  assert.deepEqual([...llamadas[0].yaCubiertos], ['meta:P1'])
  assert.equal(sb.upserts[0].intentos, 2)
})

test('barrido: los contactos de prueba nunca se envían', async () => {
  const llamadas = []
  await ejecutarBarrido({
    ...base({ pruebas: async () => new Set(['k1']) }),
    sb: fakeSb(),
    leer: async () => ({ candidatos: [cand()], huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.equal(llamadas.length, 0)
})

test('barrido: si no se puede leer el registro de envíos se detiene (es lo único que no duplica)', async () => {
  const sb = fakeSb()
  const from = sb.from
  sb.from = (t) => Object.assign(from(t), { range: async () => ({ data: null, error: { message: 'caída' } }) })
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base(),
    sb,
    leer: async () => ({ candidatos: [cand()], huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.equal(llamadas.length, 0)
  assert.match(r.huecos.join(' '), /conversion_envios/)
})

test('barrido: un contacto cuya identidad no se lee se declara como hueco y no se envía', async () => {
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base({ identidad: async () => ({ ok: false, error: 'No se pudo leer el contacto' }) }),
    sb: fakeSb(),
    leer: async () => ({ candidatos: [cand()], huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.equal(llamadas.length, 0)
  assert.match(r.huecos.join(' '), /No se pudo leer el contacto/)
})

test('barrido: el tope por pasada y la reserva abierta se propagan al despachador', async () => {
  const llamadas = []
  const candidatos = [cand({ clave: 'a', reservaAbierta: true }), cand({ clave: 'b' }), cand({ clave: 'c' })]
  const r = await ejecutarBarrido({
    ...base({ limite: 2 }),
    sb: fakeSb(),
    leer: async () => ({ candidatos, huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.equal(r.pendientes, 3)
  assert.equal(llamadas.length, 2)
  assert.equal(llamadas[0].reservaAbierta, true)
  assert.deepEqual(r.sinFuente, ['oferta'])
})

test('barrido: cada hecho va solo a la plataforma de su anuncio; sin anuncio, a ninguna', async () => {
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base({
      duenos: async () =>
        new Map([
          ['venta|a', DE_META],
          ['venta|b', { plataforma: 'google_ads', campana: null, en: 0, toque: { en: 0, gclid: 'clic-del-anuncio' } }],
          ['venta|c', { plataforma: null, motivo: 'organico' }],
        ]),
      identidad: async () => ({ ok: true, contacto: {}, clics: { gclid: 'otro', fbp: 'fb.1.1.1' }, avisos: [] }),
    }),
    sb: fakeSb(),
    leer: async () => ({ candidatos: ['a', 'b', 'c', 'd'].map((clave) => cand({ clave })), huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.deepEqual(
    llamadas.map((l) => l.destinos),
    [['meta'], ['google_ads']]
  )
  assert.equal(llamadas[1].entrada.clics.gclid, 'clic-del-anuncio', 'manda el clic del anuncio dueño')
  assert.deepEqual(r.omitidos, { organico: 1, sin_rastro: 1 })
})

test('barrido: si no se puede leer de quién es cada persona, no sale nada', async () => {
  const llamadas = []
  const r = await ejecutarBarrido({
    ...base({ duenos: async () => null }),
    sb: fakeSb(),
    leer: async () => ({ candidatos: [cand()], huecos: [] }),
    despachar: async (a) => (llamadas.push(a), { resultados: [] }),
  })
  assert.equal(llamadas.length, 0)
  assert.match(r.huecos.join(' '), /de qué anuncio vino/)
})
