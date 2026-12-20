import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EVENTOS_INTERNOS_LISTA,
  NOMBRES_POR_DEFECTO,
  nombreEnPlataforma,
  validarNombrePersonalizado,
  idEventoConversion,
} from '../lib/conversiones/catalogo.ts'
import {
  normalizarEmail,
  normalizarEmailGoogle,
  normalizarTelefonoE164,
  hashTelefonoE164,
  hashEmailEstandar,
  sha256,
} from '../lib/conversiones/identidad.ts'
import { construirEventoTikTok, tieneSenalTikTok } from '../lib/conversiones/tiktok.ts'
import { construirConversionGoogle, fechaGoogle, tieneSenalGoogle } from '../lib/conversiones/google-ads.ts'
import { configDestinos, emisorActivo, estadoConversiones, politicaConsentimiento } from '../lib/conversiones/config.ts'

const entrada = (extra = {}) => ({
  evento: 'lead',
  eventId: 'lead_abc',
  ocurrioEn: new Date('2026-12-20T10:00:00Z'),
  url: 'https://ejemplo.com/vsl',
  contacto: { email: 'Ana.Lopez@Gmail.com ', phone: '600 11 22 33', externalId: 'c1' },
  clics: {},
  ...extra,
})

test('catálogo: todo evento interno tiene nombre en las tres plataformas y la venta es la única con valor', () => {
  for (const ev of EVENTOS_INTERNOS_LISTA) {
    for (const p of ['meta', 'tiktok', 'google_ads']) assert.ok(NOMBRES_POR_DEFECTO[ev][p].nombre, `${ev}/${p}`)
  }
  assert.equal(NOMBRES_POR_DEFECTO.venta.meta.nombre, 'Purchase')
  assert.equal(NOMBRES_POR_DEFECTO.venta.tiktok.nombre, 'CompletePayment')
  assert.equal(NOMBRES_POR_DEFECTO.agenda.meta.nombre, 'Schedule')
  assert.equal(nombreEnPlataforma('lead', 'meta', 'MiEvento').nombre, 'MiEvento')
  assert.equal(nombreEnPlataforma('lead', 'meta', 'MiEvento').estandar, false)
})

test('nombres personalizados: solo letras, números y guion bajo', () => {
  assert.equal(validarNombrePersonalizado('Llamada_Asistida'), null)
  for (const malo of ['', '1abc', 'a b', 'con-guion', 'x'.repeat(41), null, 5])
    assert.notEqual(validarNombrePersonalizado(malo), null)
})

test('event_id determinista: el mismo hecho siempre produce el mismo id', () => {
  assert.equal(idEventoConversion('venta', 'sale-1'), idEventoConversion('venta', 'sale-1'))
  assert.notEqual(idEventoConversion('venta', 'sale-1'), idEventoConversion('lead', 'sale-1'))
})

test('identidad: email en minúsculas, Google quita los puntos de gmail y el resto no', () => {
  assert.equal(normalizarEmail('  Ana@Ej.com '), 'ana@ej.com')
  assert.equal(normalizarEmail('no es un correo'), null)
  assert.equal(normalizarEmailGoogle('Ana.Lopez@Gmail.com'), 'analopez@gmail.com')
  assert.equal(normalizarEmailGoogle('ana.lopez@empresa.com'), 'ana.lopez@empresa.com')
})

test('identidad: teléfono E.164 solo si se puede normalizar con seguridad, nunca se adivina', () => {
  assert.equal(normalizarTelefonoE164('600 11 22 33'), '+34600112233')
  assert.equal(normalizarTelefonoE164('+34 600 11 22 33'), '+34600112233')
  assert.equal(normalizarTelefonoE164('0034600112233'), '+34600112233')
  assert.equal(normalizarTelefonoE164('+52 55 1234 5678'), '+525512345678')
  assert.equal(normalizarTelefonoE164('5512345678'), null)
  assert.equal(normalizarTelefonoE164('123'), null)
  assert.equal(normalizarTelefonoE164(''), null)
  assert.equal(hashTelefonoE164('600112233'), sha256('+34600112233'))
})

test('TikTok: datos personales hasheados, ttclid sin hashear, valor solo si lo hay', () => {
  const e = construirEventoTikTok(entrada({ clics: { ttclid: 'TT123', ttp: 'ttp-1' } }), 'SubmitForm')
  assert.equal(e.event, 'SubmitForm')
  assert.equal(e.event_id, 'lead_abc')
  assert.equal(e.event_time, Math.floor(Date.parse('2026-12-20T10:00:00Z') / 1000))
  assert.equal(e.user.email, hashEmailEstandar('ana.lopez@gmail.com'))
  assert.equal(e.user.phone, sha256('+34600112233'))
  assert.equal(e.user.ttclid, 'TT123')
  assert.equal(e.user.external_id, sha256('c1'))
  assert.equal(e.properties, undefined)
  assert.equal(JSON.stringify(e).includes('ana.lopez'), false, 'ningún dato personal en claro')
  const v = construirEventoTikTok(
    entrada({ evento: 'venta', valor: { importe: 332.83, moneda: 'eur' } }),
    'CompletePayment'
  )
  assert.deepEqual(v.properties, { value: 332.83, currency: 'EUR' })
})

test('TikTok: sin correo, teléfono ni clic no hay señal para emparejar', () => {
  assert.equal(tieneSenalTikTok(entrada({ contacto: {}, clics: {} })), false)
  assert.equal(tieneSenalTikTok(entrada({ contacto: {}, clics: { ttclid: 'x' } })), true)
})

test('Google Ads: orderId = event_id, fecha UTC, identificadores hasheados y consentimiento declarado', () => {
  const c = construirConversionGoogle(entrada({ clics: { gclid: 'GCLID1' } }), '1234567890', '555')
  assert.equal(c.conversionAction, 'customers/1234567890/conversionActions/555')
  assert.equal(c.orderId, 'lead_abc')
  assert.equal(c.conversionDateTime, '2026-12-20 10:00:00+00:00')
  assert.equal(c.gclid, 'GCLID1')
  assert.deepEqual(c.consent, { adUserData: 'GRANTED', adPersonalization: 'GRANTED' })
  assert.equal(c.userIdentifiers[0].hashedEmail, sha256('analopez@gmail.com'))
  assert.equal(c.userIdentifiers[1].hashedPhoneNumber, sha256('+34600112233'))
  assert.equal(c.conversionValue, undefined)
  assert.equal(fechaGoogle(new Date('2026-01-02T03:04:05Z')), '2026-01-02 03:04:05+00:00')
})

test('Google Ads: el valor y la moneda solo van cuando hay valor', () => {
  const c = construirConversionGoogle(
    entrada({ evento: 'venta', valor: { importe: 1997, moneda: 'eur' } }),
    '1234567890',
    '9'
  )
  assert.equal(c.conversionValue, 1997)
  assert.equal(c.currencyCode, 'EUR')
  assert.equal(tieneSenalGoogle(entrada({ contacto: {}, clics: {} })), false)
  assert.equal(tieneSenalGoogle(entrada({ contacto: {}, clics: { wbraid: 'w' } })), true)
})

const CFG_COMPLETA = {
  META_PIXEL_ID: '1111111111111111',
  META_ACCESS_TOKEN: 'tok',
  META_CAPI_ENABLED: '1',
  TIKTOK_PIXEL_CODE: 'C1ABCDEFGH12',
  TIKTOK_EVENTS_TOKEN: 'tt',
  TIKTOK_EVENTS_ENABLED: '1',
  GOOGLE_ADS_CUSTOMER_ID: '123-456-7890',
  GOOGLE_ADS_DEVELOPER_TOKEN: 'dev',
  GOOGLE_ADS_CLIENT_ID: 'cid',
  GOOGLE_ADS_CLIENT_SECRET: 'sec',
  GOOGLE_ADS_REFRESH_TOKEN: 'ref',
  GOOGLE_ADS_CONVERSIONS_ENABLED: '1',
  GOOGLE_ADS_CA_LEAD: '7000000111',
  GOOGLE_ADS_CA_VENTA: '7000000999',
}

test('config: todo apagado por defecto, el emisor general no se enciende solo y el consentimiento se exige', () => {
  assert.equal(emisorActivo({}), false)
  assert.equal(emisorActivo({ CONVERSIONES_ACTIVAS: '1' }), true)
  assert.equal(politicaConsentimiento({}), 'exigir')
  assert.equal(politicaConsentimiento({ CONVERSIONES_CONSENTIMIENTO: 'asumir' }), 'asumir')
  assert.equal(politicaConsentimiento({ CONVERSIONES_CONSENTIMIENTO: 'cualquier cosa' }), 'exigir')
  const d = configDestinos({})
  assert.deepEqual([d.meta, d.tiktok, d.google_ads], [null, null, null])
})

test('config: con claves e interruptor propio cada destino queda configurado; sin interruptor, no', () => {
  const d = configDestinos(CFG_COMPLETA)
  assert.ok(d.meta && d.tiktok && d.google_ads)
  assert.equal(d.google_ads.customerId, '1234567890')
  assert.deepEqual(d.google_ads.accionesPorEvento, { lead: '7000000111', venta: '7000000999' })
  const apagado = configDestinos({ ...CFG_COMPLETA, TIKTOK_EVENTS_ENABLED: '0', GOOGLE_ADS_CONVERSIONS_ENABLED: '' })
  assert.equal(apagado.tiktok, null)
  assert.equal(apagado.google_ads, null)
  // En modo prueba se ignoran los interruptores pero siguen haciendo falta las claves.
  assert.ok(configDestinos({ ...CFG_COMPLETA, TIKTOK_EVENTS_ENABLED: '0' }, { paraPrueba: true }).tiktok)
  assert.equal(configDestinos({ ...CFG_COMPLETA, TIKTOK_EVENTS_TOKEN: '' }, { paraPrueba: true }).tiktok, null)
})

test('estado: lista las claves que faltan (nombres, nunca valores) y los eventos sin acción de Google Ads', () => {
  const e = estadoConversiones({ META_PIXEL_ID: '1111111111111111', GOOGLE_ADS_CUSTOMER_ID: '1234567890' })
  const por = Object.fromEntries(e.destinos.map((d) => [d.plataforma, d]))
  assert.deepEqual(por.meta.faltan, ['META_ACCESS_TOKEN'])
  assert.deepEqual(por.tiktok.faltan, ['TIKTOK_PIXEL_CODE', 'TIKTOK_EVENTS_TOKEN'])
  assert.equal(por.google_ads.configurado, false)
  assert.equal(JSON.stringify(e).includes('1111111111111111'), false, 'no expone valores')
  assert.equal(e.googleSinAccion.length, EVENTOS_INTERNOS_LISTA.length)
  const completa = estadoConversiones(CFG_COMPLETA)
  assert.deepEqual(completa.googleSinAccion.sort(), ['agenda', 'asistencia', 'lead_cualificado', 'oferta'])
})
