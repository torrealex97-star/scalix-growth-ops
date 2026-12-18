import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADO_INICIAL,
  cuentasPermitidas,
  soloDeCuentas,
  esCualificadaPorEtiquetas,
  hiloDeDm,
  resumenDeHilo,
  sincronizarDmGhl,
  nombreDeAsignado,
} from '../lib/conversaciones/sincronizar.ts'

const AHORA = Date.parse('2026-06-10T12:00:00Z')
const msg = (id, direction, dateAdded, messageType = 'TYPE_INSTAGRAM', source = 'app') => ({
  id,
  direction,
  dateAdded,
  messageType,
  source,
  body: id,
  meta: { ig: { pageId: '1', pageName: 'marca_propia' } },
})

test('del hilo solo entran los DM de redes; el comentario marca el origen y el automatismo no es respuesta', () => {
  const hilo = hiloDeDm(
    [
      msg('com', 'inbound', '2026-06-01T09:00:00Z', 'TYPE_INSTAGRAM_COMMENT'),
      msg('a', 'outbound', '2026-06-01T10:01:00Z', 'TYPE_INSTAGRAM', 'workflow'),
      msg('b', 'inbound', '2026-06-01T10:02:00Z'),
      msg('c', 'outbound', '2026-06-01T10:05:00Z'),
      msg('correo', 'outbound', '2026-06-01T10:06:00Z', 'TYPE_EMAIL'),
      msg('tt', 'inbound', '2026-06-02T10:00:00Z', 'TYPE_TIKTOK'),
      msg('ya', 'inbound', new Date(AHORA - 60_000).toISOString()),
    ],
    { id: 'conv', contactId: 'ct' },
    AHORA
  )
  assert.deepEqual(
    hilo.mensajes.map((m) => [m.externalId, m.autor, m.canal]),
    [
      ['a', 'sistema', 'instagram'],
      ['b', 'lead', 'instagram'],
      ['c', 'humano', 'instagram'],
      ['tt', 'lead', 'tiktok'],
    ]
  )
  assert.equal(hilo.porComentario, true)
  const r = resumenDeHilo(hilo.mensajes)
  assert.equal(r.primeraRespuesta, '2026-06-01T10:05:00.000Z')
  assert.equal(r.ultimoEntrante, '2026-06-02T10:00:00.000Z')
})

test('la etiqueta de cualificada admite variantes y rechaza la negación', () => {
  assert.equal(esCualificadaPorEtiquetas(['Lead Cualificada']), true)
  assert.equal(esCualificadaPorEtiquetas(['no cualificada']), false)
  assert.equal(esCualificadaPorEtiquetas(['no-cualificado', 'descualificada']), false)
  assert.equal(esCualificadaPorEtiquetas(undefined), false)
})

function entorno({ paginas }) {
  const tablas = { integration_settings: [], conversations: [], conversation_messages: [], contacts: [] }
  const sb = {
    from(tabla) {
      const filtros = []
      let escrito = null
      const filas = () => (tablas[tabla] ??= []).filter((f) => filtros.every(([k, v]) => f[k] === v))
      const chain = {
        select: () => chain,
        limit: () => chain,
        is: () => chain,
        eq: (k, v) => (filtros.push([k, v]), chain),
        maybeSingle: async () => ({ data: filas()[0] ?? null, error: null }),
        single: async () => ({ data: escrito, error: null }),
        upsert(entrada) {
          for (const f of [entrada].flat()) {
            const clave = tabla === 'integration_settings' ? 'key' : 'external_id'
            const i = tablas[tabla].findIndex((x) => x[clave] === f[clave])
            escrito = { id: `${tabla}-${tablas[tabla].length}`, ...f }
            if (i < 0) tablas[tabla].push(escrito)
            else if (tabla === 'integration_settings') tablas[tabla][i] = escrito
          }
          return chain
        },
        update: () => chain,
        insert: () => chain,
        then: (ok) => ok({ data: null, error: null }),
      }
      return chain
    },
  }
  const fetchImpl = async (url) => {
    const u = new URL(String(url))
    let cuerpo
    if (u.pathname.endsWith('/conversations/search')) {
      const desde = Number(u.searchParams.get('startAfterDate') ?? Infinity)
      const todas = paginas.filter((c) => Date.parse(c.fecha) < desde)
      cuerpo = {
        total: paginas.length,
        conversations: todas.slice(0, 20).map((c) => ({
          id: c.id,
          contactId: `ct-${c.id}`,
          lastMessageDate: Date.parse(c.fecha),
          tags: c.tags,
        })),
      }
    } else {
      const c = paginas.find((x) => u.pathname.includes(`/${x.id}/`))
      cuerpo = { messages: { messages: [msg(`m-${c.id}`, 'inbound', c.fecha)], nextPage: false } }
    }
    return new Response(JSON.stringify(cuerpo), { status: 200 })
  }
  return { sb, fetchImpl, tablas }
}

const CFG = { token: 't', locationId: 'l' }
const CUENTAS = new Set(['marca_propia'])
const conv = (id, fecha, tags) => ({ id, fecha, tags })

test('el primer barrido importa todo y el siguiente solo lo que es más nuevo', async () => {
  const paginas = [conv('x2', '2026-06-05T10:00:00Z', ['cualificada']), conv('x1', '2026-06-01T10:00:00Z')]
  const e = entorno({ paginas })
  const opts = { cuentas: CUENTAS, deadline: Date.now() + 20_000, ahoraMs: AHORA, fetchImpl: e.fetchImpl }
  const uno = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
  assert.deepEqual([uno.conDm, uno.mensajes, uno.pendiente], [2, 2, false])
  const x2 = e.tablas.conversations.find((c) => c.external_id === 'x2')
  assert.deepEqual(x2.labels, ['cualificada'])
  assert.equal(x2.created_at, '2026-06-05T10:00:00.000Z')
  assert.equal(x2.ai_mode, 'off')
  const estado = JSON.parse(e.tablas.integration_settings[0].value)
  assert.deepEqual(estado, { ...ESTADO_INICIAL, cuentas: 'marca_propia', suelo: Date.parse('2026-06-05T10:00:00Z') })

  paginas.unshift(conv('x3', '2026-06-08T10:00:00Z'))
  const dos = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
  assert.deepEqual([dos.revisadas, dos.conDm, dos.pendiente], [1, 1, false])
})

test('lo que cae en el margen de gracia se vuelve a mirar en el siguiente barrido', async () => {
  const reciente = new Date(AHORA - 60_000).toISOString()
  const e = entorno({ paginas: [conv('y2', reciente), conv('y1', '2026-06-01T10:00:00Z')] })
  const base = { cuentas: CUENTAS, deadline: Date.now() + 20_000, fetchImpl: e.fetchImpl }
  const uno = await sincronizarDmGhl(e.sb, 't1', CFG, { ...base, ahoraMs: AHORA })
  assert.equal(uno.conDm, 1)
  const dos = await sincronizarDmGhl(e.sb, 't1', CFG, { ...base, ahoraMs: AHORA + 3_600_000 })
  assert.equal(dos.conDm, 1)
  assert.ok(e.tablas.conversations.some((c) => c.external_id === 'y2'))
})

test('una conversación que falla siempre deja de frenar el barrido al tercer intento', async () => {
  const e = entorno({ paginas: [conv('z2', '2026-06-05T10:00:00Z'), conv('z1', '2026-06-01T10:00:00Z')] })
  const fetchImpl = async (url, init) =>
    String(url).includes('/z2/') ? new Response('{}', { status: 500 }) : e.fetchImpl(url, init)
  const opts = { cuentas: CUENTAS, deadline: Date.now() + 20_000, ahoraMs: AHORA, fetchImpl }
  for (let intento = 1; intento <= 2; intento++) {
    const r = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
    assert.deepEqual([r.fallidas, r.omitidas, r.pendiente], [1, 0, true])
  }
  const tres = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
  assert.deepEqual([tres.fallidas, tres.omitidas, tres.pendiente], [0, 1, false])
})

test('solo entran los mensajes de las cuentas de la subcuenta; sin lista no se importa nada', async () => {
  const otra = { ...msg('o', 'inbound', '2026-06-01T10:00:00Z'), meta: { ig: { pageId: '2', pageName: 'otra_marca' } } }
  const propia = msg('p', 'inbound', '2026-06-01T11:00:00Z')
  const sinDato = { ...msg('s', 'outbound', '2026-06-01T12:00:00Z'), meta: undefined }
  const ids = (l) => soloDeCuentas(l, cuentasPermitidas('@Marca_Propia')).map((m) => m.id)
  assert.deepEqual(ids([propia, sinDato]), ['p', 's'])
  assert.deepEqual(ids([otra, propia, sinDato]), ['p'])
  assert.deepEqual(ids([otra, sinDato]), [])

  const e = entorno({ paginas: [conv('k1', '2026-06-01T10:00:00Z')] })
  const r = await sincronizarDmGhl(e.sb, 't1', CFG, {
    cuentas: cuentasPermitidas(''),
    deadline: Date.now() + 20_000,
    ahoraMs: AHORA,
    fetchImpl: e.fetchImpl,
  })
  assert.deepEqual([r.sinCuentas, r.conDm, r.cuentasAjenas], [true, 0, ['marca_propia']])
  assert.equal(e.tablas.conversations.length, 0)
  assert.equal(e.tablas.integration_settings.length, 0)
})

test('nombreDeAsignado: conserva el nombre si el setter es el mismo y no lo arrastra al cambiar de persona', () => {
  const previo = { assignee_external_id: 'u1', assignee_name: 'Ana' }
  assert.equal(nombreDeAsignado(previo, { externalId: 'u1', nombre: null }), 'Ana')
  assert.equal(nombreDeAsignado(previo, { externalId: 'u1', nombre: 'Ana María' }), 'Ana María')
  assert.equal(nombreDeAsignado(previo, { externalId: 'u2', nombre: null }), null)
  assert.equal(nombreDeAsignado(previo, { externalId: null, nombre: null }), null)
})
