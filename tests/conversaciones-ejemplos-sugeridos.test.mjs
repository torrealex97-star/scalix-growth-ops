import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  anonimizar,
  cabeEnFase,
  faseProbable,
  MAX_SUGERENCIAS,
  sugerirEjemplos,
} from '../lib/conversaciones/ejemplos-sugeridos.ts'
import { GUION_POR_DEFECTO } from '../lib/conversaciones/config.ts'

const ENLACE = 'https://cal.example.test/llamada'
const guion = { ...GUION_POR_DEFECTO, enlaceAgenda: ENLACE, ejemplos: [] }
const borrador = (n, extra = {}) => ({
  id: `E${n}`,
  conversationId: 'C1',
  texto: `¿Y cuánto facturas ahora mismo? ${n}`,
  mensajeId: `in${n}`,
  respuestaId: null,
  ...extra,
})
const msg = (external_id, body) => ({ external_id, conversation_id: 'C1', body })

test('anonimizar quita correos, teléfonos y usuarios, y conserva el resto', () => {
  assert.equal(anonimizar('Escríbeme a ana@correo.test o al +34 600 123 456'), 'Escríbeme a [email] o al [número]')
  assert.equal(anonimizar('mi insta es @ana_mkt, gracias'), 'mi insta es [usuario], gracias')
  assert.equal(anonimizar('Tengo   3 clientes\n y quiero más'), 'Tengo 3 clientes y quiero más')
  assert.ok(anonimizar(`Reserva: ${ENLACE}`).includes(ENLACE), 'el enlace de agenda se conserva')
})

test('faseProbable: enlace → propuesta de llamada; pega del lead → objeción; resto → cualificación', () => {
  assert.equal(faseProbable('vale', `Reserva aquí ${ENLACE}`, [ENLACE]), 'propuesta_llamada')
  assert.equal(faseProbable('me parece caro', '¿Qué te frena?', [ENLACE]), 'objecion')
  assert.equal(faseProbable('Hola', '¿A qué te dedicas?', [ENLACE]), 'cualificacion')
})

test('sugerirEjemplos: empareja lead y agente y marca el texto corregido por una persona', () => {
  const b = borrador(1, { respuestaId: 'out1' })
  const r = sugerirEjemplos([b], [msg('in1', 'Hola, me interesa'), msg('out1', '¿Qué facturas hoy?')], guion)
  assert.equal(r.length, 1)
  assert.deepEqual(
    { lead: r[0].lead, agente: r[0].agente, editado: r[0].editado, eventoId: r[0].eventoId },
    { lead: 'Hola, me interesa', agente: '¿Qué facturas hoy?', editado: true, eventoId: 'E1' }
  )
  // Sin versión enviada se usa el texto de la IA y no cuenta como editado.
  const s = sugerirEjemplos([borrador(2)], [msg('in2', 'Hola')], guion)
  assert.equal(s[0].agente, '¿Y cuánto facturas ahora mismo? 2')
  assert.equal(s[0].editado, false)
})

test('sugerirEjemplos: descarta lo que rompe reglas, es largo, repetido o ya existe; los editados van primero', () => {
  const l = [
    borrador(1, { texto: 'Son 50€ al mes' }), // precio
    borrador(2, { texto: 'x'.repeat(401) }), // demasiado largo
    borrador(3, { texto: 'Mira https://otro.example.test/x' }), // enlace ajeno
    borrador(4, { texto: '' }),
    borrador(5, { texto: 'Hola, ¿qué tal?' }),
    borrador(6, { texto: 'hola,  ¿qué tal?' }), // repetido (normalizado)
    borrador(7, { texto: 'Ya existe' }),
    borrador(8, { respuestaId: 'out8' }),
  ]
  const g = { ...guion, ejemplos: [{ fase: 'apertura', lead: '', agente: 'Ya existe' }] }
  const r = sugerirEjemplos(l, [msg('out8', 'Texto corregido a mano')], g)
  assert.deepEqual(
    r.map((x) => x.eventoId),
    ['E8', 'E5']
  )
})

test('sugerirEjemplos: el enlace de agenda de cualquier canal vale y los datos personales no se cuelan', () => {
  const g = { ...guion, canales: { instagram: { enlaceAgenda: 'https://cal.example.test/ig' } } }
  const r = sugerirEjemplos(
    [borrador(1, { texto: 'Reserva en https://cal.example.test/ig' }), borrador(2, { texto: 'Te llamo al 600123456' })],
    [msg('in1', 'ok, escríbeme a ana@correo.test'), msg('in2', 'vale')],
    g
  )
  assert.equal(r.find((x) => x.eventoId === 'E1').fase, 'propuesta_llamada')
  assert.equal(r.find((x) => x.eventoId === 'E1').lead, 'ok, escríbeme a [email]')
  assert.equal(r.find((x) => x.eventoId === 'E2').agente, 'Te llamo al [número]')
})

test('sugerirEjemplos: tope de sugerencias y cabeEnFase respeta el máximo por fase', () => {
  const muchos = Array.from({ length: 40 }, (_, i) => borrador(i, { texto: `Mensaje distinto número ${i}` }))
  assert.equal(sugerirEjemplos(muchos, [], guion).length, MAX_SUGERENCIAS)
  const tres = [1, 2, 3].map((n) => ({ fase: 'objecion', lead: '', agente: `a${n}` }))
  assert.equal(cabeEnFase(tres, 'objecion'), false)
  assert.equal(cabeEnFase(tres, 'apertura'), true)
})

test('la ruta es solo lectura, solo admin/director, filtra por subcuenta y acota; la pantalla la pide con botón', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/conversaciones/agente/ejemplos-sugeridos/route.ts', 'utf8')
  assert.match(r, /ROLES_IA as readonly string\[\]/)
  assert.match(r, /export async function GET/)
  assert.doesNotMatch(r, /export async function (POST|PUT|PATCH|DELETE)/)
  assert.doesNotMatch(r, /\.(insert|update|delete|upsert)\(/)
  assert.ok((r.match(/\.eq\('tenant_id', tenantId\)/g) ?? []).length >= 4, 'cada lectura filtra por subcuenta')
  assert.match(r, /\.limit\(TOPE_BORRADORES\)/)
  const u = readFileSync('components/conversaciones/agente/EditorPrompt.tsx', 'utf8')
  assert.match(u, /ejemplos-sugeridos/)
  assert.match(u, /controller|AbortController/)
  assert.match(u, /onClick=\{cargar\}/)
  assert.doesNotMatch(u, /setInterval/)
})
