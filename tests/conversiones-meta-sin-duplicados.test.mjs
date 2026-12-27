import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import vm from 'node:vm'
import { ejecutarBarrido, unirLeadsCrm } from '../lib/conversiones/barrido.ts'
import { despacharCapi } from '../lib/meta/capi-dispatch.ts'
import { despacharConversion } from '../lib/conversiones/despacho.ts'
import { TRACKER_JS } from '../lib/tracking/tracker-js.ts'
import { META_API_VERSION } from '../lib/meta/api-version.ts'

// PRUEBA REAL DE PUNTA A PUNTA:
// el barrido lee contactos y citas del CRM → despachador → petición HTTP real a un Meta local; el píxel
// se ejecuta en un navegador simulado. Comprueba que Meta recibe Lead y Schedule del CRM, que no se
// repiten en la siguiente pasada, que el píxel solo manda PageView (nunca Lead/Schedule/Purchase) y
// que con CONVERSIONES_CONSENTIMIENTO=asumir el consentimiento desconocido no bloquea los envíos.

const AHORA = new Date('2026-12-21T22:00:00Z')
const CFG = {
  CONVERSIONES_ACTIVAS: '1',
  CONVERSIONES_CONSENTIMIENTO: 'asumir',
  META_PIXEL_ID: '123456789012345',
  META_ACCESS_TOKEN: 'TOK_PRUEBA',
  META_CAPI_ENABLED: '1',
}

function metaLocal() {
  const peticiones = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      peticiones.push({ url: req.url, body: JSON.parse(body) })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ events_received: 1, fbtrace_id: 'F_LOCAL' }))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({ peticiones, server, port })
    })
  })
}

function redirigirFetchAMetaLocal(port) {
  const original = globalThis.fetch
  // Sustituye solo las llamadas a graph.facebook.com por una petición HTTP real al Meta local.
  globalThis.fetch = (url, init) => {
    const u = new URL(String(url))
    if (u.hostname !== 'graph.facebook.com') return original(url, init)
    return new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: u.pathname + u.search, method: init.method, headers: init.headers },
        (res) => {
          let body = ''
          res.on('data', (c) => (body += c))
          res.on('end', () => resolve(new Response(body, { status: res.statusCode })))
        }
      )
      req.on('error', reject)
      req.end(init.body)
    })
  }
  return () => (globalThis.fetch = original)
}

function fakeSb() {
  const envios = []
  const sb = {
    envios,
    from(tabla) {
      if (tabla === 'delivery_attempts') return { insert: async () => ({ error: null }) }
      if (tabla !== 'conversion_envios') throw new Error(`tabla no esperada: ${tabla}`)
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        gte: () => q,
        order: () => q,
        range: async (from, to) => ({ data: envios.slice(from, to + 1), error: null }),
        upsert: async (filas) => {
          for (const f of filas) {
            const i = envios.findIndex(
              (e) =>
                e.tenant_id === f.tenant_id &&
                e.evento === f.evento &&
                e.clave === f.clave &&
                e.plataforma === f.plataforma &&
                e.destino_id === f.destino_id
            )
            if (i >= 0) envios[i] = f
            else envios.push(f)
          }
          return { error: null }
        },
      }
      return q
    },
  }
  return sb
}

async function correrBarrido(sb) {
  const candidatos = [
    ...unirLeadsCrm(
      [
        { id: 'ev1', contact_id: 'c1', occurred_at: '2026-12-21T09:00:00Z' },
        { id: 'ev2', contact_id: 'c1', occurred_at: '2026-12-21T09:05:00Z' },
      ],
      [
        { id: 'c1', created_at: '2026-12-21T08:00:00Z', first_seen_at: null, first_contact_at: null },
        { id: 'c2', created_at: '2026-12-21T08:30:00Z', first_seen_at: null, first_contact_at: null },
      ]
    ),
    // El Schedule sale de la cita del CRM, no de un clic del navegador.
    {
      evento: 'agenda',
      clave: 'ap1',
      contactId: 'c1',
      ocurrioEn: new Date('2026-12-21T10:00:00Z'),
    },
  ]
  return ejecutarBarrido({
    sb,
    tenantId: 't1',
    ahora: AHORA,
    leerCfg: async () => CFG,
    leer: async () => ({ candidatos, huecos: [] }),
    pruebas: async () => new Set(),
    identidad: async (_sb, _t, contactId) => ({
      ok: true,
      contacto: { email: `${contactId}@ejemplo.com`, phone: '+34600111222' },
      clics: {},
      avisos: [],
    }),
    // Mismo despachador real; solo se fija la configuración de la subcuenta de la prueba.
    despachar: (a) => despacharConversion({ ...a, cargarConfig: async () => CFG }),
  })
}

test('Meta recibe Lead y Schedule del CRM, sin repetir en la pasada siguiente, y el píxel no manda eventos de negocio', async () => {
  const meta = await metaLocal()
  const restaurar = redirigirFetchAMetaLocal(meta.port)
  try {
    const sb = fakeSb()

    const r1 = await correrBarrido(sb)
    assert.equal(r1.enviados, 3, 'dos contactos -> dos Lead y una cita -> un Schedule')
    assert.equal(r1.omitidos.sin_consentimiento ?? 0, 0, 'asumir no bloquea por consentimiento desconocido')
    assert.equal(meta.peticiones.length, 3, 'tres peticiones HTTP reales al Meta local')

    const enviadosMeta = meta.peticiones.map((p) => p.body.data[0])
    assert.deepEqual(
      enviadosMeta.map((e) => e.event_name),
      ['Lead', 'Lead', 'Schedule']
    )
    assert.deepEqual(
      enviadosMeta.map((e) => e.event_id),
      ['lead_ev1', 'lead_contacto_c2', 'agenda_ap1']
    )
    assert.equal(new Set(enviadosMeta.map((e) => e.event_id)).size, 3, 'event_id únicos')
    assert.ok(meta.peticiones.every((p) => p.url === `/${META_API_VERSION}/123456789012345/events`))
    assert.ok(!JSON.stringify(enviadosMeta).includes('@ejemplo.com'), 'PII hasheada, nunca en claro')

    const r2 = await correrBarrido(sb)
    assert.equal(r2.enviados, 0, 'la segunda pasada no reenvía nada')
    assert.equal(meta.peticiones.length, 3, 'Meta no recibe peticiones nuevas')

    // La ingesta del píxel (que antes mandaba su propio Lead y Schedule) queda bloqueada por el emisor único.
    const pixelLead = await despacharCapi({
      sb,
      tenantId: 't1',
      canonicalEventId: 'ce-navegador',
      eventName: 'lead',
      eventId: 'uuid-del-navegador',
      receivedAt: AHORA,
      body: { url: 'https://web.ejemplo.com/', properties: { email: 'x@ejemplo.com' } },
      cargarConfig: async () => CFG,
    })
    assert.deepEqual(pixelLead, { enviado: false, motivo: 'emisor_unico_activo' })
    const pixelSchedule = await despacharCapi({
      sb,
      tenantId: 't1',
      canonicalEventId: 'ce-navegador-cita',
      eventName: 'appointment_booked',
      eventId: 'uuid-del-navegador-cita',
      receivedAt: AHORA,
      body: { url: 'https://web.ejemplo.com/agenda', properties: { email: 'x@ejemplo.com' } },
      cargarConfig: async () => CFG,
    })
    assert.deepEqual(pixelSchedule, { enviado: false, motivo: 'emisor_unico_activo' })
    assert.equal(meta.peticiones.length, 3, 'el píxel no añade ningún Lead ni Schedule a Meta')

    // El tracker real se ejecuta en un navegador simulado: solo refleja PageView al píxel.
    const fbqCalls = []
    const enviados = []
    const storage = () => {
      const m = new Map()
      return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }
    }
    const sandbox = {
      crypto: globalThis.crypto,
      URLSearchParams,
      Blob,
      console,
      localStorage: storage(),
      sessionStorage: storage(),
      navigator: { sendBeacon: (_url, blob) => (enviados.push(blob), true) },
      fetch: () => Promise.reject(new Error('no se espera fetch si sendBeacon funciona')),
      MutationObserver: class {
        observe() {}
      },
      document: {
        currentScript: {
          src: 'https://app.ejemplo.com/tracker.js',
          getAttribute: (k) =>
            k === 'data-site' ? 'gop_pk_prueba' : k === 'data-meta-pixel' ? '123456789012345' : null,
        },
        getElementsByTagName: () => [],
        cookie: '',
        referrer: '',
        head: { appendChild() {} },
        addEventListener() {},
        querySelectorAll: () => [],
        createElement: () => ({}),
        documentElement: {},
      },
      location: { href: 'https://web.ejemplo.com/gracias?fbclid=ABC', pathname: '/gracias', search: '?fbclid=ABC' },
      history: { pushState() {}, replaceState() {} },
      addEventListener() {},
      fbq: (...args) => fbqCalls.push(args),
    }
    sandbox.window = sandbox
    vm.runInNewContext(TRACKER_JS, sandbox, { filename: 'tracker.js' })
    sandbox.gop('lead', { email: 'lead@ejemplo.com' })
    sandbox.gop('appointment_booked', {})
    sandbox.gop('purchase', { value: 100 })

    const tracks = fbqCalls.filter((c) => c[0] === 'track').map((c) => ({ nombre: c[1], eventID: c[3]?.eventID }))
    assert.equal(tracks.length, 1, 'solo el page_view inicial llegó al píxel')
    assert.equal(tracks[0].nombre, 'PageView')
    assert.ok(tracks[0].eventID && !tracks[0].eventID.startsWith('lead_'), 'event_id del píxel ≠ event_id del CRM')

    const payloads = await Promise.all(enviados.map(async (b) => JSON.parse(await b.text())))
    assert.ok(
      payloads.some((p) => p.event === 'page_view'),
      'el page_view sí se manda a nuestra ingesta'
    )
    assert.ok(
      payloads.some((p) => p.event === 'lead'),
      'el clic/lead manual sigue yendo solo a nuestra ingesta'
    )
  } finally {
    restaurar()
    meta.server.close()
  }
})
