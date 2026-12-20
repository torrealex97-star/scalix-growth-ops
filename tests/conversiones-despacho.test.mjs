import test from 'node:test'
import assert from 'node:assert/strict'
import { despacharConversion } from '../lib/conversiones/despacho.ts'
import { sha256 } from '../lib/conversiones/identidad.ts'

const AHORA = new Date('2026-12-21T10:00:00Z')

const CFG = {
  CONVERSIONES_ACTIVAS: '1',
  CONVERSIONES_CONSENTIMIENTO: 'asumir',
  META_PIXEL_ID: '1111111111111111',
  META_ACCESS_TOKEN: 'meta-token',
  META_CAPI_ENABLED: '1',
  TIKTOK_PIXEL_CODE: 'C1ABCDEFGH12',
  TIKTOK_EVENTS_TOKEN: 'tt-token',
  TIKTOK_EVENTS_ENABLED: '1',
  GOOGLE_ADS_CUSTOMER_ID: '1234567890',
  GOOGLE_ADS_DEVELOPER_TOKEN: 'dev',
  GOOGLE_ADS_CLIENT_ID: 'cid',
  GOOGLE_ADS_CLIENT_SECRET: 'sec',
  GOOGLE_ADS_REFRESH_TOKEN: 'ref',
  GOOGLE_ADS_CONVERSIONS_ENABLED: '1',
  GOOGLE_ADS_CA_LEAD: '7000000111',
  GOOGLE_ADS_CA_VENTA: '7000000999',
}

const entrada = (extra = {}) => ({
  evento: 'lead',
  eventId: 'lead_abc',
  ocurrioEn: new Date('2026-12-21T09:00:00Z'),
  url: 'https://ejemplo.com/vsl',
  contacto: { email: 'ana@ejemplo.com', phone: '600112233', externalId: 'c1' },
  clics: { ttclid: 'TT1', gclid: 'G1' },
  ...extra,
})

function entorno(respuestas = {}) {
  const llamadas = []
  const original = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const cuerpo = init?.body ? String(init.body) : ''
    llamadas.push({ url: u, init, cuerpo })
    const por = (k) => respuestas[k]
    if (u.includes('graph.facebook.com'))
      return new Response(JSON.stringify(por('meta') ?? { events_received: 1, fbtrace_id: 'tr' }), { status: 200 })
    if (u.includes('tiktok.com'))
      return new Response(JSON.stringify(por('tiktok') ?? { code: 0, message: 'OK' }), { status: 200 })
    if (u.includes('oauth2.googleapis.com'))
      return new Response(JSON.stringify({ access_token: 'AT' }), { status: 200 })
    if (u.includes('googleads.googleapis.com'))
      return new Response(JSON.stringify(por('google') ?? {}), { status: 200 })
    return new Response('{}', { status: 404 })
  }
  const inserts = []
  const sb = { from: (tabla) => ({ insert: async (fila) => (inserts.push({ tabla, fila }), { error: null }) }) }
  return { llamadas, inserts, sb, restaurar: () => (globalThis.fetch = original) }
}

const correr = async (args, respuestas) => {
  const e = entorno(respuestas)
  try {
    const r = await despacharConversion({
      sb: e.sb,
      tenantId: 't1',
      consentimiento: 'concedido',
      canonicalEventId: 'ce-1',
      ahora: AHORA,
      cargarConfig: async () => CFG,
      entrada: entrada(),
      ...args,
    })
    return { ...r, llamadas: e.llamadas, inserts: e.inserts }
  } finally {
    e.restaurar()
  }
}
const por = (r) => Object.fromEntries(r.resultados.map((x) => [x.plataforma, x]))

test('emisor apagado: no sale nada a ninguna plataforma ni se hace ninguna llamada', async () => {
  const r = await correr({ cargarConfig: async () => ({ ...CFG, CONVERSIONES_ACTIVAS: '' }) })
  assert.equal(r.llamadas.length, 0)
  assert.ok(r.resultados.every((x) => x.estado === 'omitido' && x.motivo === 'emisor_apagado'))
})

test('consentimiento: «exigir» pide concedido; «asumir» solo bloquea el denegado', async () => {
  const exigir = { cargarConfig: async () => ({ ...CFG, CONVERSIONES_CONSENTIMIENTO: 'exigir' }) }
  const a = await correr({ ...exigir, consentimiento: 'desconocido' })
  assert.ok(a.resultados.every((x) => x.motivo === 'sin_consentimiento'))
  const b = await correr({ ...exigir, consentimiento: 'concedido' })
  assert.ok(b.resultados.some((x) => x.estado === 'enviado'))
  const c = await correr({ consentimiento: 'desconocido' })
  assert.ok(c.resultados.some((x) => x.estado === 'enviado'))
  const d = await correr({ consentimiento: 'denegado' })
  assert.ok(d.resultados.every((x) => x.motivo === 'consentimiento_denegado'))
  assert.equal(d.llamadas.length, 0)
})

test('envío a las tres plataformas: datos personales hasheados, event_id compartido y rastro por destino', async () => {
  const r = await correr({})
  const p = por(r)
  assert.deepEqual([p.meta.estado, p.tiktok.estado, p.google_ads.estado], ['enviado', 'enviado', 'enviado'])
  const meta = r.llamadas.find((l) => l.url.includes('graph.facebook.com'))
  const tt = r.llamadas.find((l) => l.url.includes('tiktok.com'))
  const gg = r.llamadas.find((l) => l.url.includes('googleads.googleapis.com'))
  assert.equal(JSON.parse(meta.cuerpo).data[0].event_name, 'Lead')
  assert.equal(JSON.parse(meta.cuerpo).data[0].event_id, 'lead_abc')
  assert.equal(JSON.parse(tt.cuerpo).data[0].event, 'SubmitForm')
  assert.equal(JSON.parse(tt.cuerpo).data[0].event_id, 'lead_abc')
  assert.equal(tt.init.headers['Access-Token'], 'tt-token')
  assert.equal(JSON.parse(gg.cuerpo).conversions[0].orderId, 'lead_abc')
  assert.equal(JSON.parse(gg.cuerpo).validateOnly, false)
  assert.equal(gg.init.headers['developer-token'], 'dev')
  for (const l of [meta, tt, gg])
    assert.equal(l.cuerpo.includes('ana@ejemplo.com'), false, 'sin datos personales en claro')
  assert.equal(r.inserts.length, 3)
  assert.deepEqual(r.inserts.map((i) => i.fila.destination).sort(), ['google_ads', 'meta_capi', 'tiktok_events'])
  assert.ok(
    r.inserts.every(
      (i) => i.tabla === 'delivery_attempts' && i.fila.status === 'accepted' && i.fila.event_id === 'ce-1'
    )
  )
})

test('un fallo de una plataforma no afecta a las demás y se registra como fallido', async () => {
  const r = await correr({}, { tiktok: { code: 40001, message: 'Invalid pixel' } })
  const p = por(r)
  assert.equal(p.meta.estado, 'enviado')
  assert.equal(p.tiktok.estado, 'fallido')
  assert.match(p.tiktok.error, /Invalid pixel/)
  assert.equal(p.google_ads.estado, 'enviado')
  assert.equal(r.inserts.find((i) => i.fila.destination === 'tiktok_events').fila.status, 'failed')
})

test('Google Ads: un fallo parcial (200 con partialFailureError) NO cuenta como enviado', async () => {
  const r = await correr(
    { destinos: ['google_ads'] },
    { google: { partialFailureError: { message: 'Click not found' } } }
  )
  assert.equal(r.resultados[0].estado, 'fallido')
  assert.match(r.resultados[0].error, /Click not found/)
})

test('venta: lleva lo COBRADO con moneda, define el valor y usa Purchase / CompletePayment', async () => {
  const r = await correr({
    entrada: entrada({ evento: 'venta', eventId: 'venta_s1', valor: { importe: 332.83, moneda: 'eur' } }),
  })
  const meta = JSON.parse(r.llamadas.find((l) => l.url.includes('graph.facebook.com')).cuerpo).data[0]
  assert.equal(meta.event_name, 'Purchase')
  assert.deepEqual(meta.custom_data, { valor_definicion: 'cobrado_bruto', value: 332.83, currency: 'EUR' })
  const tt = JSON.parse(r.llamadas.find((l) => l.url.includes('tiktok.com')).cuerpo).data[0]
  assert.equal(tt.event, 'CompletePayment')
  assert.deepEqual(tt.properties, { value: 332.83, currency: 'EUR' })
  const gg = JSON.parse(r.llamadas.find((l) => l.url.includes('googleads.googleapis.com')).cuerpo).conversions[0]
  assert.equal(gg.conversionAction, 'customers/1234567890/conversionActions/7000000999')
  assert.equal(gg.conversionValue, 332.83)
})

test('venta sin importe o moneda válidos, o con reserva abierta, no se envía (un hueco no es un cero)', async () => {
  for (const valor of [
    null,
    { importe: 0, moneda: 'EUR' },
    { importe: -5, moneda: 'EUR' },
    { importe: NaN, moneda: 'EUR' },
    { importe: 10, moneda: '' },
  ]) {
    const r = await correr({ entrada: entrada({ evento: 'venta', valor }) })
    assert.ok(
      r.resultados.every((x) => x.motivo === 'sin_valor_valido'),
      JSON.stringify(valor)
    )
    assert.equal(r.llamadas.length, 0)
  }
  const reserva = await correr({
    reservaAbierta: true,
    entrada: entrada({ evento: 'venta', valor: { importe: 97, moneda: 'EUR' } }),
  })
  assert.ok(reserva.resultados.every((x) => x.motivo === 'reserva_abierta'))
  assert.equal(reserva.llamadas.length, 0)
})

test('un evento que no es venta nunca lleva dinero, aunque se lo pasen', async () => {
  const r = await correr({ entrada: entrada({ valor: { importe: 1997, moneda: 'EUR' } }) })
  const meta = JSON.parse(r.llamadas.find((l) => l.url.includes('graph.facebook.com')).cuerpo).data[0]
  assert.equal(meta.custom_data, undefined)
  const tt = JSON.parse(r.llamadas.find((l) => l.url.includes('tiktok.com')).cuerpo).data[0]
  assert.equal(tt.properties, undefined)
})

test('eventos de más de 7 días: Meta y TikTok los omiten; Google Ads sí los acepta', async () => {
  const r = await correr({ entrada: entrada({ ocurrioEn: new Date('2026-12-10T10:00:00Z') }) })
  const p = por(r)
  assert.equal(p.meta.motivo, 'mas_de_7_dias')
  assert.equal(p.tiktok.motivo, 'mas_de_7_dias')
  assert.equal(p.google_ads.estado, 'enviado')
})

test('nombre personalizado: Meta y TikTok lo envían tal cual; Google Ads no admite nombre libre', async () => {
  const r = await correr({ entrada: entrada({ nombrePersonalizado: 'LlamadaVip' }) })
  const p = por(r)
  assert.equal(
    JSON.parse(r.llamadas.find((l) => l.url.includes('graph.facebook.com')).cuerpo).data[0].event_name,
    'LlamadaVip'
  )
  assert.equal(JSON.parse(r.llamadas.find((l) => l.url.includes('tiktok.com')).cuerpo).data[0].event, 'LlamadaVip')
  assert.equal(p.google_ads.motivo, 'google_no_admite_nombre_libre')
})

test('Google Ads sin acción de conversión para ese evento no se envía; sin señal tampoco', async () => {
  const sinAccion = await correr({ destinos: ['google_ads'], entrada: entrada({ evento: 'agenda' }) })
  assert.equal(sinAccion.resultados[0].motivo, 'sin_accion_de_conversion')
  const sinSenal = await correr({ entrada: entrada({ contacto: {}, clics: {} }) })
  assert.ok(sinSenal.resultados.every((x) => x.motivo === 'sin_senal_de_emparejamiento'))
  assert.equal(sinSenal.llamadas.length, 0)
})

test('destino sin claves o apagado: se omite sin llamar', async () => {
  const r = await correr({
    cargarConfig: async () => ({ ...CFG, TIKTOK_EVENTS_ENABLED: '0', GOOGLE_ADS_REFRESH_TOKEN: '' }),
  })
  const p = por(r)
  assert.equal(p.tiktok.motivo, 'destino_apagado_o_sin_configurar')
  assert.equal(p.google_ads.motivo, 'destino_apagado_o_sin_configurar')
  assert.equal(p.meta.estado, 'enviado')
})

test('modo prueba: funciona con el emisor apagado, exige códigos TEST, valida sin crear en Google y no deja rastro', async () => {
  const apagado = {
    cargarConfig: async () => ({ ...CFG, CONVERSIONES_ACTIVAS: '', META_CAPI_ENABLED: '', TIKTOK_EVENTS_ENABLED: '' }),
  }
  const sinCodigos = await correr({ ...apagado, prueba: {} })
  const p0 = por(sinCodigos)
  assert.equal(p0.meta.motivo, 'falta_codigo_de_prueba')
  assert.equal(p0.tiktok.motivo, 'falta_codigo_de_prueba')
  const r = await correr({ ...apagado, prueba: { metaTestCode: 'TEST123', tiktokTestCode: 'TEST456' } })
  const meta = JSON.parse(r.llamadas.find((l) => l.url.includes('graph.facebook.com')).cuerpo)
  assert.equal(meta.test_event_code, 'TEST123')
  assert.equal(JSON.parse(r.llamadas.find((l) => l.url.includes('tiktok.com')).cuerpo).test_event_code, 'TEST456')
  assert.equal(JSON.parse(r.llamadas.find((l) => l.url.includes('googleads.googleapis.com')).cuerpo).validateOnly, true)
  assert.equal(r.inserts.length, 0, 'las pruebas no se registran como entregas')
  assert.ok(r.resultados.every((x) => x.estado === 'enviado'))
})

test('sin event_id no se envía: sin él no se puede deduplicar', async () => {
  const r = await correr({ entrada: entrada({ eventId: ' ' }) })
  assert.ok(r.resultados.every((x) => x.motivo === 'sin_event_id'))
  assert.equal(r.llamadas.length, 0)
})

test('el hash del teléfono de Meta y el de TikTok/Google son distintos a propósito (sin «+» frente a E.164)', async () => {
  const r = await correr({})
  const meta = JSON.parse(r.llamadas.find((l) => l.url.includes('graph.facebook.com')).cuerpo).data[0].user_data.ph[0]
  const tt = JSON.parse(r.llamadas.find((l) => l.url.includes('tiktok.com')).cuerpo).data[0].user.phone
  assert.equal(meta, sha256('34600112233'))
  assert.equal(tt, sha256('+34600112233'))
})
