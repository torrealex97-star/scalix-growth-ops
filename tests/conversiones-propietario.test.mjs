import assert from 'node:assert/strict'
import test from 'node:test'
import { anuncioDeToque, contarDuenos, decidirPropietario } from '../lib/conversiones/propietario.ts'

const DIA = 86_400_000
const T0 = Date.parse('2026-12-01T10:00:00Z')
const CAT = {
  ids: new Map([['120200000000000001', 'meta']]),
  nombres: new Map([['agenda | vsl | mujer 20', 'meta']]),
}
const toque = (dia, extra) => ({ en: T0 + dia * DIA, ...extra })
const META = { utmSource: '120200000000000001', utmMedium: 'paid', utmCampaign: 'AGENDA | VSL | MUJER 20' }
const BIO = { utmSource: 'IG', utmMedium: 'Bio', utmCampaign: 'organic' }
const dueno = (toques, dejo, hasta) =>
  decidirPropietario(toques, CAT, {
    dejoDatosEn: T0 + dejo * DIA,
    hasta: hasta === undefined ? undefined : T0 + hasta * DIA,
  })

test('primero pasó por un anuncio y luego entró por setting, bio o web: sigue siendo del anuncio', () => {
  for (const despues of [BIO, { utmSource: 'setter', utmMedium: 'setting' }, { source: 'direct' }, {}])
    assert.equal(dueno([toque(0, META), toque(20, despues)], 20).plataforma, 'meta')
})

test('entre dos anuncios gana el último antes de dejar sus datos, y no cambia después', () => {
  const google = { gclid: 'abc' }
  assert.equal(dueno([toque(0, META), toque(5, google)], 5).plataforma, 'google_ads')
  assert.equal(dueno([toque(0, META), toque(5, google)], 1).plataforma, 'meta', 'el de Google llegó después')
})

test('la conocimos por setting y luego pulsó un anuncio: es de ese anuncio, pero no de lo que pasó antes', () => {
  const t = [toque(0, BIO), toque(10, { ttclid: 'x' })]
  assert.equal(dueno(t, 0).plataforma, 'tiktok')
  assert.equal(dueno(t, 0, 3).plataforma, null, 'la agenda del día 3 no la trajo un clic del día 10')
})

test('qué prueba un anuncio y qué no', () => {
  const p = (x) => anuncioDeToque({ en: 0, ...x }, CAT)?.plataforma ?? null
  assert.equal(p({ wbraid: 'w' }), 'google_ads')
  assert.equal(p({ utmSource: 'facebook', utmMedium: 'paid_social' }), 'meta')
  assert.equal(p({ utmSource: 'google', utmMedium: 'cpc' }), 'google_ads')
  assert.equal(p({ source: 'Paid Social', utmSource: 'tiktok', utmMedium: 'paid' }), 'tiktok')
  assert.equal(p({ utmCampaign: 'Agenda | VSL |  Mujer 20' }), 'meta')
  assert.equal(p({ utmCampaign: 'Agenda | VSL | Mujer 20', utmMedium: 'email' }), null, 'un correo no es un anuncio')
  assert.equal(p({ fbclid: 'f' }), null, 'Facebook también lo pone en enlaces normales')
  assert.equal(p({ utmSource: 'google', utmMedium: 'organic_search' }), null)
  assert.equal(p({ utmSource: 'tiktok', utmMedium: 'organic_social' }), null)
  assert.equal(p({ utmSource: 'Tk', utmMedium: 'Bio' }), null)
  assert.equal(p({ utmSource: '999999999999', utmMedium: 'paid' }), null, 'id desconocido: no se adivina')
})

test('sin dueño se dice por qué, empezando por lo que se puede arreglar', () => {
  const m = (...t) =>
    dueno(
      t.map((x, i) => toque(i, x)),
      5
    ).motivo
  assert.equal(m({ utmSource: '{{campaign.id}}', utmMedium: 'organic_social' }, BIO), 'utm_sin_rellenar')
  assert.equal(m({ utmSource: '999999999999', utmMedium: 'paid' }), 'pago_sin_identificar')
  assert.equal(m({ fbclid: 'f' }), 'facebook_sin_prueba')
  assert.equal(m(BIO), 'organico')
  assert.equal(m(), 'sin_rastro')
  const n = contarDuenos([dueno([toque(0, META)], 0), dueno([], 0)])
  assert.equal(n.meta, 1)
  assert.equal(n.nadie.sin_rastro, 1)
})

test('sin cookies, el clic que trae el formulario basta para saber de quién es', async () => {
  const { paginaConClic } = await import('../lib/contacts/origen-y-cualificacion.ts')
  const url = paginaConClic({ gop_page: 'https://web.test/vsl?a=1', gclid: 'g 1', utm_source: 'x' })
  assert.equal(url, 'https://web.test/vsl?gclid=g+1')
  assert.equal(new URL(url).searchParams.get('gclid'), 'g 1')
  assert.equal(paginaConClic({ gop_page: 'https://web.test/vsl' }), null)
  assert.equal(paginaConClic({ gop_page: 'javascript:alert(1)', gclid: 'x' }), null)
  assert.equal(paginaConClic({ gclid: 'x' }), null)
})
