import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESTADO_INICIAL,
  esCualificadaPorEtiquetas,
  hiloDeDm,
  resumenDeHilo,
  sincronizarDmGhl,
} from '../lib/conversaciones/sincronizar.ts'

const AHORA = Date.parse('2026-06-10T12:00:00Z')
const msg = (id, direction, dateAdded, messageType = 'TYPE_INSTAGRAM', source = 'app') => ({
  id,
  direction,
  dateAdded,
  messageType,
  source,
  body: id,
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
const conv = (id, fecha, tags) => ({ id, fecha, tags })

test('el primer barrido importa todo y el siguiente solo lo que es más nuevo', async () => {
  const paginas = [conv('x2', '2026-06-05T10:00:00Z', ['cualificada']), conv('x1', '2026-06-01T10:00:00Z')]
  const e = entorno({ paginas })
  const opts = { deadline: Date.now() + 20_000, ahoraMs: AHORA, fetchImpl: e.fetchImpl }
  const uno = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
  assert.deepEqual([uno.conDm, uno.mensajes, uno.pendiente], [2, 2, false])
  const x2 = e.tablas.conversations.find((c) => c.external_id === 'x2')
  assert.deepEqual(x2.labels, ['cualificada'])
  assert.equal(x2.created_at, '2026-06-05T10:00:00.000Z')
  assert.equal(x2.ai_mode, 'off')
  const estado = JSON.parse(e.tablas.integration_settings[0].value)
  assert.deepEqual(estado, { ...ESTADO_INICIAL, suelo: Date.parse('2026-06-05T10:00:00Z') })

  paginas.unshift(conv('x3', '2026-06-08T10:00:00Z'))
  const dos = await sincronizarDmGhl(e.sb, 't1', CFG, opts)
  assert.deepEqual([dos.revisadas, dos.conDm, dos.pendiente], [1, 1, false])
})
