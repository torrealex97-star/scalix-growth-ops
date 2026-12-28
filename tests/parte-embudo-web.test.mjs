import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { visitasPorPagina, origenPorUtm, embudoPagado, leadsCrmPorOrigen } from '../lib/parte/embudo-web.ts'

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
  const e = embudoPagado({
    gasto: 100,
    impresiones: 10000,
    clics: 200,
    leads: 20,
    visitasPagina: 150,
    visitasMeta: 120,
  })
  assert.equal(e.cpm.valor, 10)
  assert.equal(e.ctr.valor, 2)
  assert.equal(e.cpc.valor, 0.5)
  assert.equal(e.cpl.valor, 5)
  assert.equal(e.clicsAVisita.valor, 75)
  assert.equal(e.visitasMeta, 120)
  const v = embudoPagado({ gasto: 0, impresiones: 0, clics: 0, leads: 0, visitasPagina: 0 })
  assert.equal(v.cpm.valor, null)
  assert.equal(v.cpl.valor, null)
  assert.ok(v.cpl.motivo)
  // Si el píxel no se pudo leer, no se convierte en 0 % de llegada: queda sin dato con motivo.
  const n = embudoPagado({ gasto: 100, impresiones: 10000, clics: 200, leads: 20, visitasPagina: null })
  assert.equal(n.clicsAVisita.valor, null)
  assert.ok(n.clicsAVisita.motivo)
})

test('visitas por página: ordena por sesiones únicas y suma el total de sesiones', () => {
  const r = visitasPorPagina([
    ev('https://x.com/a', 's1'),
    ev('https://x.com/a', 's1'),
    ev('https://x.com/a', 's1'),
    ev('https://x.com/b', 's2'),
    ev('https://x.com/b', 's3'),
  ])
  assert.equal(r.paginas[0].ruta, '/b')
  assert.equal(r.paginas[0].sesiones, 2)
  assert.equal(r.paginas[1].ruta, '/a')
  assert.equal(r.paginas[1].visitas, 3)
  assert.equal(r.totalSesiones, 3)
})

test('visitas por página: filtra por los dominios de los sitios configurados y declara lo que queda fuera', () => {
  const r = visitasPorPagina(
    [
      ev('https://landing.example/vsl', 's1'),
      ev('https://app.example/dashboard', 's1'),
      ev('https://landing.example/gracias', 's2'),
    ],
    12,
    { origenes: ['https://landing.example'] }
  )
  assert.equal(r.total, 2)
  assert.equal(r.totalSesiones, 2)
  assert.equal(r.fuera, 1)
  assert.ok(r.paginas.every((p) => p.ruta !== '/dashboard'))
})

test('visitas por página: el filtro de dominios compara origen exacto (esquema y puerto) y admite host suelto', () => {
  const r = visitasPorPagina(
    [
      ev('https://landing.example/vsl', 's1'),
      ev('http://landing.example/vsl', 's2'),
      ev('https://landing.example:8443/vsl', 's3'),
      ev('https://app.example/dashboard', 's4'),
    ],
    12,
    { origenes: ['https://landing.example'] }
  )
  assert.equal(r.total, 1)
  assert.equal(r.fuera, 3)
  const soloHost = visitasPorPagina([ev('https://landing.example/vsl', 's1')], 12, {
    origenes: ['landing.example'],
  })
  assert.equal(soloHost.total, 1)
})

test('leads del CRM: todos los contactos del periodo, de pago si traen atribución de anuncio y sin los de prueba', () => {
  const contactos = [
    { id: 'c1', campaignId: null, leadDate: '2026-12-10T10:00:00Z' },
    { id: 'c2', campaignId: null, leadDate: '2026-12-10T11:00:00Z' },
    { id: 'c3', campaignId: '1234567890', leadDate: '2026-12-10T12:00:00Z' },
    { id: 'c4', campaignId: null, leadDate: '2026-12-10T13:00:00Z' },
    { id: 'c5', campaignId: null, leadDate: '2026-12-10T14:00:00Z' },
  ]
  const atrib = [
    {
      contactId: 'c1',
      utmSource: 'facebook',
      utmMedium: 'paid',
      firstUtmSource: 'facebook',
      lastUtmSource: 'facebook',
    },
    {
      contactId: 'c2',
      utmSource: 'instagram',
      utmMedium: 'bio',
      firstUtmSource: 'instagram',
      lastUtmSource: 'instagram',
    },
    { contactId: 'c4', utmSource: null, utmMedium: null, firstUtmSource: null, lastUtmSource: null },
    { contactId: 'c5', utmSource: 'xxxxx', utmMedium: 'paid', firstUtmSource: 'xxxxx', lastUtmSource: 'xxxxx' },
  ]
  const r = leadsCrmPorOrigen(contactos, atrib)
  assert.equal(r.total, 4)
  assert.equal(r.pago, 2)
})

test('leads del CRM: usa la atribución vigente (principal o última), no la que tenga más campos', () => {
  const contactos = [{ id: 'c1', campaignId: null }]
  const atrib = [
    {
      contactId: 'c1',
      utmSource: 'organico',
      utmMedium: null,
      firstUtmSource: 'organico',
      lastUtmSource: 'organico',
      isPrimary: false,
      updatedAt: '2026-12-11T10:00:00Z',
    },
    {
      contactId: 'c1',
      utmSource: 'facebook',
      utmMedium: 'paid',
      firstUtmSource: null,
      lastUtmSource: null,
      isPrimary: true,
      updatedAt: '2026-12-10T10:00:00Z',
    },
  ]
  const r = leadsCrmPorOrigen(contactos, atrib)
  assert.deepEqual(r, { total: 1, pago: 1 })
})

test('embudo pagado: sin leads del CRM el CPL es null con motivo, no 0', () => {
  const e = embudoPagado({ gasto: 100, impresiones: 1000, clics: 100, leads: null, visitasPagina: 80, leadsMeta: 40 })
  assert.equal(e.cpl.valor, null)
  assert.ok(e.cpl.motivo)
  assert.equal(e.leadsMeta, 40)
})

test('el embudo pagado y el CPL usan solo los leads de pago del CRM, no los contactos totales', () => {
  const route = readFileSync(new URL('../app/api/[tenant]/evergreen/parte/route.ts', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../components/dashboard/ResumenEscalado.tsx', import.meta.url), 'utf8')
  assert.match(route, /leads: leadsCrm \? leadsCrm\.pago : null/)
  assert.ok(!/leads: leadsCrm \? leadsCrm\.total/.test(route), 'la etapa no usa contactos totales')
  assert.match(panel, /label: 'Leads de pago CRM'/)
  assert.match(panel, /Leads de pago del CRM:<\/span>[\s\S]{0,80}la etapa muestra solo los leads/)
  assert.ok(
    !/Leads de pago del CRM:<\/span> \{formatNumber\(e\.leads\)\}/.test(panel),
    'no repite el total que ya muestra la etapa'
  )
  assert.match(panel, /Contactos del periodo \(todos los orígenes\)/)
  assert.match(panel, /El CPL se calcula solo con los leads de pago del CRM, no con los contactos totales/)
})

test('las visitas del embudo pagado son sesiones de pago del píxel, no todas las páginas vistas del sitio', () => {
  const route = readFileSync(new URL('../app/api/[tenant]/evergreen/parte/route.ts', import.meta.url), 'utf8')
  assert.match(route, /import \{ contarSesionesPixel \} from '@\/lib\/tracking\/sesiones'/)
  assert.match(route, /const sesionesPixel = pvSinBots[\s\S]{0,160}contarSesionesPixel\(pvSinBots\.map/)
  assert.match(route, /visitasPagina: sesionesPixel \? sesionesPixel\.ads : null/)
  assert.match(route, /visitasMeta: separacion\.conversion\.vistasLanding/)
  assert.ok(!/visitasPagina: visitas\?\.total/.test(route), 'no debe usar el total de páginas vistas del sitio')
  assert.ok(!/visitasPagina: visitas\?\.total \?\? 0/.test(route), 'un fallo de lectura no es un 0')
})
