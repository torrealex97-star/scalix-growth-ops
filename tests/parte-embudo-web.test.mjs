import test from 'node:test'
import assert from 'node:assert/strict'
import { visitasPorPagina, origenPorUtm, embudoPagado } from '../lib/parte/embudo-web.ts'

const ev = (url, sessionId, bot = false) => ({ url, sessionId, bot })

test('visitas por página: agrupa por ruta exacta sin query ni barra final y cuenta sesiones únicas', () => {
  const r = visitasPorPagina([
    ev('https://x.com/vsl?utm_source=a', 's1'),
    ev('https://x.com/vsl/', 's1'),
    ev('https://x.com/vsl#top', 's2'),
    ev('https://x.com/gracias', 's2'),
  ])
  assert.deepEqual(r.paginas[0], { ruta: '/vsl', visitas: 3, sesiones: 2 })
  assert.deepEqual(r.paginas[1], { ruta: '/gracias', visitas: 1, sesiones: 1 })
  assert.equal(r.total, 4)
})

test('visitas por página: los bots no cuentan y se dice cuántos eran', () => {
  const r = visitasPorPagina([ev('https://x.com/vsl', 's1'), ev('https://x.com/vsl', 's2', true)])
  assert.equal(r.total, 1)
  assert.equal(r.bots, 1)
})

test('visitas por página: sin URL no inventa ruta, la cuenta aparte', () => {
  const r = visitasPorPagina([ev(null, 's1'), ev('https://x.com/vsl', 's2')])
  assert.equal(r.total, 1)
  assert.equal(r.sinUrl, 1)
})

test('visitas por página: recorta al límite y agrupa el resto en otras sin perder visitas', () => {
  const eventos = ['/a', '/a', '/a', '/b', '/b', '/c', '/d'].map((p, i) => ev(`https://x.com${p}`, `s${i}`))
  const r = visitasPorPagina(eventos, 2)
  assert.equal(r.paginas.length, 2)
  assert.equal(r.otras.visitas, 2)
  assert.equal(r.paginas.reduce((a, p) => a + p.visitas, 0) + r.otras.visitas, r.total)
})

const ses = (o) => ({ utmSource: null, utmMedium: null, fbclid: null, ...o })

test('origen: fbclid o medium de pago es pago; sin utm ni clid es sin_utm', () => {
  const r = origenPorUtm([
    ses({ utmSource: 'facebook', utmMedium: 'paid', fbclid: 'abc' }),
    ses({ utmSource: 'ig', utmMedium: 'cpc' }),
    ses({ fbclid: 'zzz' }),
    ses({ utmSource: 'instagram', utmMedium: 'bio' }),
    ses({}),
  ])
  assert.equal(r.total, 5)
  assert.equal(r.pago, 3)
  assert.equal(r.organico, 1)
  assert.equal(r.sinUtm, 1)
})

test('origen: los porcentajes salen del total y un total vacío da 0 sin NaN', () => {
  const r = origenPorUtm([ses({ utmSource: 'facebook', fbclid: 'a' }), ses({})])
  assert.equal(r.pagoPct, 50)
  assert.equal(r.sinUtmPct, 50)
  const v = origenPorUtm([])
  assert.equal(v.pagoPct, 0)
  assert.equal(v.fuentes.length, 0)
})

test('origen: agrupa por fuente/medio y marca una plantilla sin resolver como rota', () => {
  const r = origenPorUtm([
    ses({ utmSource: 'facebook', utmMedium: 'paid', fbclid: 'a' }),
    ses({ utmSource: 'facebook', utmMedium: 'paid', fbclid: 'b' }),
    ses({ utmSource: '{{campaign.id}}', utmMedium: 'paid', fbclid: 'c' }),
  ])
  assert.deepEqual(r.fuentes[0], { fuente: 'facebook', medio: 'paid', sesiones: 2, pago: true, roto: false })
  assert.equal(r.fuentes[1].roto, true)
})

test('embudo pagado: CPM, CTR, CPC y CPL salen del gasto y no inventan con denominador 0', () => {
  const e = embudoPagado({ gasto: 100, impresiones: 10000, clics: 200, leads: 20, visitasPagina: 150 })
  assert.equal(e.cpm.valor, 10)
  assert.equal(e.ctr.valor, 2)
  assert.equal(e.cpc.valor, 0.5)
  assert.equal(e.cpl.valor, 5)
  assert.equal(e.clicsAVisita.valor, 75)
  const v = embudoPagado({ gasto: 0, impresiones: 0, clics: 0, leads: 0, visitasPagina: 0 })
  assert.equal(v.cpm.valor, null)
  assert.equal(v.cpl.valor, null)
  assert.ok(v.cpl.motivo)
})
