import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import vm from 'node:vm'

import { TRACKER_JS } from '../lib/tracking/tracker-js.ts'
import { calcularTraficoWeb } from '../lib/analytics/trafico-web.ts'
import { paginaLimpia } from '../lib/tracking/formulario-web.ts'

function navegador(embeds = [], { bloqueado = false, query = '?x=1' } = {}) {
  const enviados = []
  const oyentes = {}
  const guardado = new Map()
  const falla = () => {
    throw new Error('bloqueado')
  }
  const storage = bloqueado
    ? { getItem: falla, setItem: falla }
    : { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) }
  const script = {
    src: 'https://app.test/tracker.js',
    getAttribute: (n) => (n === 'data-site' ? 'gop_pk_prueba' : null),
  }
  const window = {
    location: { href: 'https://web.test/vsl?x=1', origin: 'https://web.test', pathname: '/vsl', search: query },
    addEventListener: (n, f) => (oyentes[n] = f),
  }
  const contexto = {
    window,
    URL,
    URLSearchParams,
    localStorage: storage,
    sessionStorage: storage,
    crypto: {
      randomUUID: () => (bloqueado ? randomUUID() : '11111111-2222-4333-8444-555555555555'),
    },
    document: {
      currentScript: script,
      referrer: '',
      cookie: '',
      documentElement: {},
      querySelectorAll: () => embeds,
      addEventListener: (n, f) => (oyentes[`doc:${n}`] = f),
    },
    history: { pushState() {}, replaceState() {} },
    navigator: { sendBeacon: () => false },
    Blob,
    MutationObserver: class {
      observe() {}
    },
    fetch: (_u, o) => (enviados.push(JSON.parse(o.body)), { catch() {} }),
  }
  vm.runInNewContext(TRACKER_JS, contexto)
  return { enviados, oyentes }
}

const enlace = (href) => {
  const a = {
    href,
    textContent: '  Quiero   aplicar ',
    getAttribute: () => a.href,
    setAttribute: (_n, v) => (a.href = v),
  }
  return { a, evento: { target: { closest: () => a } } }
}

test('un clic a Typeform anota el CTA y le pasa visitante, vídeo y página como campos ocultos', () => {
  const n = navegador()
  n.oyentes.message({ origin: 'https://otro.test', data: { __tccvsl: 'ready', anonId: 'falso-000000' } })
  n.oyentes.message({ origin: 'https://app.test', data: { __tccvsl: 'ready', anonId: 'visor-123456' } })
  const { a, evento } = enlace('https://x.typeform.com/to/abc?utm_source=ig#user_id=1')
  n.oyentes['doc:click'](evento)
  const hash = new URLSearchParams(new URL(a.href).hash.slice(1))
  assert.equal(hash.get('user_id'), '1')
  assert.equal(hash.get('gop_id'), '11111111-2222-4333-8444-555555555555')
  assert.equal(hash.get('gop_vsl'), 'visor-123456')
  assert.equal(hash.get('gop_page'), 'https://web.test/vsl')
  const clic = n.enviados.at(-1)
  assert.equal(clic.event, 'cta_click')
  assert.deepEqual(clic.properties, { cta: 'Quiero aplicar', tipo: 'formulario', destino: 'x.typeform.com/to/abc' })
})

const ID = '11111111-2222-4333-8444-555555555555'

test('Calendly recibe el visitante en salesforce_uuid y no pisa los UTM del enlace', () => {
  const n = navegador()
  const { a, evento } = enlace('https://calendly.com/equipo/llamada?utm_source=setter')
  n.oyentes['doc:click'](evento)
  const u = new URL(a.href).searchParams
  assert.equal(u.get('salesforce_uuid'), ID)
  assert.equal(u.get('utm_source'), 'setter')
})

test('formularios y calendarios de GoHighLevel y los de la app reciben gop_id', () => {
  for (const [href, tipo] of [
    ['https://link.crm.test/widget/form/abc', 'formulario'],
    ['https://link.crm.test/widget/booking/abc', 'agenda'],
    ['https://app.test/demo/f/registro', 'formulario'],
  ]) {
    const n = navegador()
    const { a, evento } = enlace(href)
    n.oyentes['doc:click'](evento)
    assert.equal(new URL(a.href).searchParams.get('gop_id'), ID, href)
    assert.equal(n.enviados.at(-1).properties.tipo, tipo)
  }
})

test('con las cookies bloqueadas el formulario lleva el identificador de la visita y el clic del anuncio', () => {
  const n = navegador([], { bloqueado: true, query: '?ttclid=clic-1&utm_source=tiktok' })
  const { a, evento } = enlace('https://x.typeform.com/to/abc')
  n.oyentes['doc:click'](evento)
  const hash = new URLSearchParams(new URL(a.href).hash.slice(1))
  assert.ok(n.enviados.length >= 2)
  assert.equal(new Set(n.enviados.map((e) => e.anonymous_id)).size, 1, 'un solo visitante')
  assert.equal(hash.get('gop_id'), n.enviados[0].anonymous_id)
  assert.equal(hash.get('ttclid'), 'clic-1')
})

test('una agenda incrustada se marca una sola vez: volver a mirarla no la recarga', () => {
  const marco = { tagName: 'IFRAME', src: 'https://calendly.com/equipo/llamada', cambios: 0 }
  marco.getAttribute = (k) => (k === 'src' ? marco.src : null)
  marco.setAttribute = (k, v) => {
    if (k === 'src') ((marco.src = v), (marco.cambios += 1))
  }
  const n = navegador([marco])
  assert.equal(new URL(marco.src).searchParams.get('salesforce_uuid'), ID)
  assert.equal(marco.cambios, 1)
  n.oyentes['doc:DOMContentLoaded']?.()
  assert.equal(marco.cambios, 1)
})

test('un enlace que no es del embudo ni se toca ni se anota', () => {
  const n = navegador()
  const antes = n.enviados.length
  const { a, evento } = enlace('https://web.test/blog/articulo')
  n.oyentes['doc:click'](evento)
  assert.equal(a.href, 'https://web.test/blog/articulo')
  assert.equal(n.enviados.length, antes)
})

test('tráfico por página: visitantes, leads y formularios enviados desde ella', () => {
  const e = (visitor_id, event_name, ruta) => ({
    visitor_id,
    session_id: visitor_id,
    event_name,
    url: `https://web.test${ruta}`,
    referrer: null,
    occurred_at: '2026-06-01T10:00:00Z',
  })
  const r = calcularTraficoWeb([
    e('a', 'page_view', '/vsl'),
    e('b', 'page_view', '/vsl'),
    e('a', 'form_submit', '/vsl'),
  ])
  assert.deepEqual([r.topPaginas[0].visitantes, r.topPaginas[0].leads, r.topPaginas[0].formularios], [2, 1, 1])
  assert.equal(paginaLimpia('https://web.test/vsl?email=x#y'), 'https://web.test/vsl')
  assert.equal(paginaLimpia('javascript:alert(1)'), null)
})

test('un Typeform incrustado recibe los campos ocultos sin pisar los de la página', () => {
  const atributos = { 'data-tf-hidden': 'origen=web' }
  const embed = { getAttribute: (k) => atributos[k] ?? null, setAttribute: (k, v) => (atributos[k] = v) }
  const n = navegador([embed])
  assert.equal(
    atributos['data-tf-hidden'],
    'origen=web,gop_id=11111111-2222-4333-8444-555555555555,gop_page=https://web.test/vsl'
  )
  n.oyentes.message({ origin: 'https://app.test', data: { __tccvsl: 'ready', anonId: 'visor-123456' } })
  assert.match(atributos['data-tf-hidden'], /,gop_vsl=visor-123456$/)
  assert.equal(atributos['data-tf-hidden'].split('gop_id=').length, 2)
  const visor = n.enviados.filter((e) => e.event === 'vsl_viewer')
  assert.deepEqual(
    visor.map((e) => e.properties),
    [{ vsl: 'visor-123456' }]
  )
})

test('todo evento que envía el pixel está permitido en la ingesta', async () => {
  const { readFileSync } = await import('node:fs')
  const { TRACKER_JS } = await import('../lib/tracking/tracker-js.ts')
  const ruta = readFileSync(new URL('../app/api/track/[site]/route.ts', import.meta.url), 'utf8')
  const permitidos = new Set(
    ruta.slice(ruta.indexOf('ALLOWED_EVENTS'), ruta.indexOf('MAX_PAYLOAD_BYTES')).match(/'[a-z_]+'/g)
  )
  const enviados = [...TRACKER_JS.matchAll(/\bsend\('([a-z_]+)'/g)].map((m) => `'${m[1]}'`)
  assert.ok(enviados.includes("'vsl_viewer'"))
  assert.deepEqual(
    enviados.filter((e) => !permitidos.has(e)),
    []
  )
})
