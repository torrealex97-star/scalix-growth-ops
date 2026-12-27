import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { originAllowed } from '../lib/tracking/ingest.ts'
import {
  conWww,
  diagnostico,
  estadoPlataforma,
  estadoWeb,
  origenDe,
  slugDe,
  webRepetida,
} from '../lib/tracking/sitios.ts'

const web = (x = {}) => ({
  id: 'a',
  slug: 'a',
  name: 'Web principal',
  public_key: 'k',
  allowed_origins: ['https://midominio.com'],
  allow_localhost: false,
  tracking_enabled: true,
  events24h: 0,
  events7d: 10,
  errors24h: 0,
  lastEventAt: null,
  ...x,
})
const plat = (plataforma, configurado = false, habilitado = false) => ({
  plataforma,
  configurado,
  habilitado,
  faltan: [],
})
const estado = (x = {}) => ({
  emisorActivo: false,
  consentimiento: 'exigir',
  destinos: [plat('meta'), plat('tiktok'), plat('google_ads')],
  googleSinAccion: [],
  ...x,
})

test('una página se guarda como su dominio: con la ruta el navegador nunca coincide', () => {
  assert.equal(originAllowed('https://midominio.com', ['https://midominio.com/gracias'], false), false)
  const o = origenDe('https://midominio.com/gracias?x=1')
  assert.equal(o, 'https://midominio.com')
  assert.equal(originAllowed('https://midominio.com', [o], false), true)
  assert.equal(origenDe('MiDominio.com/'), 'https://midominio.com')
  assert.equal(origenDe('http://localhost:3000'), 'http://localhost:3000')
  for (const malo of ['', 'hola', 'javascript:alert(1)', 'ftp://a.com', 'dos palabras.com'])
    assert.equal(origenDe(malo), null, malo)
})

test('el www se añade solo al dominio principal', () => {
  assert.deepEqual(conWww('https://midominio.com'), ['https://midominio.com', 'https://www.midominio.com'])
  assert.deepEqual(conWww('https://www.midominio.com'), ['https://www.midominio.com', 'https://midominio.com'])
  assert.deepEqual(conWww('https://curso.midominio.com'), ['https://curso.midominio.com'])
})

test('el identificador cumple el formato que exige el servidor', () => {
  for (const n of ['Página de Gracias', 'ñ', '  VSL — 2027!! ', 'x'.repeat(90)])
    assert.match(`${slugDe(n)}-ab12`, /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, n)
})

test('una segunda web en el mismo dominio se marca como repetida, no como averiada', () => {
  const a = web()
  const b = web({ id: 'b', events7d: 0, allowed_origins: ['https://www.midominio.com/gracias'] })
  assert.equal(webRepetida(b, [a, b])?.id, 'a')
  assert.equal(estadoWeb(b, [a, b]).texto, 'Repetida')
  assert.equal(estadoWeb(web({ events7d: 0 }), []).tono, 'ambar')
  assert.equal(estadoWeb(web({ events7d: null }), []).texto, 'Sin dato', 'un fallo de lectura no es un 0')
})

test('«Enviando» solo si de verdad puede salir algo', () => {
  const lista = plat('meta', true, true)
  const on = { emisorActivo: true, consentimiento: 'asumir' }
  assert.equal(estadoPlataforma(lista, estado(on), null).texto, 'Enviando')
  assert.equal(estadoPlataforma(lista, estado({ ...on, emisorActivo: false }), null).tono, 'ambar')
  assert.equal(estadoPlataforma(lista, estado({ ...on, consentimiento: 'exigir' }), null).tono, 'ambar')
  const fallos = { meta: { enviados: 1, fallidos: 2, omitidos: 0 } }
  assert.equal(estadoPlataforma(lista, estado(on), fallos).texto, 'Con fallos')
  assert.equal(estadoPlataforma(plat('meta', true), estado(on), null).texto, 'Apagada')
})

test('el siguiente paso es uno y va en orden', () => {
  const abre = (webs, e) => diagnostico(webs, e, null).accion?.abre
  const con = (...x) => estado({ destinos: [plat('meta', ...x), plat('tiktok'), plat('google_ads')] })
  assert.deepEqual(abre([], estado()), { tipo: 'nueva' })
  assert.deepEqual(abre([web({ events7d: 0 })], estado()), { tipo: 'web', id: 'a' })
  assert.deepEqual(abre([web()], estado()), { tipo: 'meta' })
  assert.deepEqual(abre([web()], con(true)), { tipo: 'meta' })
  assert.deepEqual(abre([web()], con(true, true)), { tipo: 'envio' })
  assert.deepEqual(abre([web()], { ...con(true, true), emisorActivo: true }), { tipo: 'envio' })
  assert.equal(
    diagnostico([web()], { ...con(true, true), emisorActivo: true, consentimiento: 'asumir' }, null).bien,
    true
  )
  assert.equal(abre([web({ events7d: null })], estado()), undefined, 'sin dato no se culpa a la web')
  assert.equal(abre([web()], null), undefined)
})

test('la API cuenta en la base de datos: descargando filas, el número se cortaba en 1.000', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/tracking/sites/route.ts', 'utf8')
  assert.doesNotMatch(r, /select\('site_id, processing_status/)
  assert.match(r, /head: true/)
  assert.equal((r.match(/dominios\(body\.allowed_origins/g) ?? []).length, 2, 'alta y edición limpian el dominio')
})
