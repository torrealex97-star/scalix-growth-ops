import assert from 'node:assert/strict'
import test from 'node:test'
import {
  claveReferencia,
  componerGuion,
  partesDeReferencia,
  queFalta,
  rendimientoPropio,
  tituloDeGuion,
} from '../lib/content/piezas.ts'
import { asegurarPiezaDeBorrador } from '../lib/content/pieza-de-borrador.ts'
import { radarParado } from '../lib/social/radar-estado.ts'

const pieza = (o) => ({
  status: 'idea',
  content_type: 'reel',
  tiene_guion: true,
  assigned_to: 'u1',
  our_reel_url: null,
  ...o,
})

test('la misma publicación tiene la misma clave aunque cambie el enlace, y respeta mayúsculas', () => {
  const a = claveReferencia('https://www.instagram.com/reel/AbC_1/?igsh=x')
  assert.equal(a, claveReferencia('https://instagram.com/p/AbC_1'))
  assert.notEqual(a, claveReferencia('https://instagram.com/p/abc_1'))
  assert.equal(claveReferencia('  '), null)
  assert.equal(claveReferencia('https://ejemplo.com/a/?b=1'), 'https://ejemplo.com/a')
})

test('qué falta sigue la fase y no da por lista una pieza sin guion o sin editor', () => {
  const falta = (o) => queFalta(pieza(o))?.texto ?? null
  assert.equal(falta({ tiene_guion: false }), 'Falta guion')
  assert.equal(falta({}), 'Falta cerrar el guion')
  assert.equal(falta({ status: 'guionizado' }), 'Falta grabar')
  assert.equal(falta({ status: 'guionizado', content_type: 'email' }), 'Falta producir')
  assert.equal(falta({ status: 'grabado', tiene_guion: false }), 'Falta guion')
  assert.equal(falta({ status: 'grabado', assigned_to: null }), 'Falta editor')
  assert.equal(falta({ status: 'grabado' }), 'Lista para editar')
  assert.equal(falta({ status: 'editado' }), 'Falta publicar')
  assert.equal(falta({ status: 'publicado' }), 'Falta el enlace')
  assert.equal(falta({ status: 'publicado', our_reel_url: 'https://x' }), null)
})

test('las partes salen del texto real; sin transcripción no hay partes', () => {
  assert.deepEqual(partesDeReferencia(null), [])
  assert.deepEqual(
    partesDeReferencia('¿Por qué faltan? Nadie les escribe. Confirma ya. Comenta CITAS.').map((p) => [
      p.titulo,
      p.texto,
    ]),
    [
      ['Gancho', '¿Por qué faltan?'],
      ['Desarrollo', 'Nadie les escribe. Confirma ya.'],
      ['Llamada a la acción', 'Comenta CITAS.'],
    ]
  )
  assert.deepEqual(
    partesDeReferencia('Uno. Dos.').map((p) => p.titulo),
    ['Gancho', 'Desarrollo']
  )
  assert.equal(partesDeReferencia('x', [{ desde: 0, hasta: 3.2, tipo: 'hook', resumen: 'r' }])[0].tiempo, '0–3 s')
})

test('el guion se compone como en el tablero y el título sale de su primera línea', () => {
  assert.equal(componerGuion('Gancho', ' '), null)
  assert.equal(componerGuion('G', 'Texto', 'C'), 'HOOK: G\n\nTexto\n\nCAPTION: C')
  assert.equal(tituloDeGuion('**HOOK:** Pierdes llamadas\n\nresto', 'x'), 'Pierdes llamadas')
  assert.equal(tituloDeGuion('', 'Texto del reel'), 'Texto del reel')
  assert.equal(tituloDeGuion(null, null), 'Pieza sin título')
})

test('lo publicado se compara con la mediana de la cuenta solo con base suficiente', () => {
  const reels = [100, 200, 300, 900, 0].map((views, i) => ({
    permalink: `https://www.instagram.com/reel/r${i}/`,
    views,
  }))
  assert.deepEqual(rendimientoPropio('https://instagram.com/p/r3', reels), { views: 900, multiplo: 3.6 })
  assert.equal(rendimientoPropio('https://instagram.com/p/r4', reels), null)
  assert.equal(rendimientoPropio('https://instagram.com/p/otro', reels), null)
  assert.deepEqual(rendimientoPropio('https://instagram.com/p/r0', reels.slice(0, 3)), { views: 100, multiplo: null })
})

test('el radar parado dice el motivo sin copiar el mensaje del proveedor', () => {
  assert.deepEqual(radarParado(true, { status: 'error', error_message: 'Monthly usage hard limit exceeded' }, 'f'), {
    motivo: 'limite',
    ultimaLectura: 'f',
  })
  assert.equal(radarParado(true, { status: 'error', error_message: 'boom' }, null).motivo, 'proveedor')
  assert.equal(radarParado(true, { status: 'ok' }, 'f'), null)
  assert.equal(radarParado(false, { status: 'error' }, 'f'), null)
  assert.equal(radarParado(true, null, null), null)
})

function bdFalsa(filas, { falla } = {}) {
  const log = { filtros: [], insertadas: [] }
  const consulta = {
    select: () => consulta,
    eq: (k, v) => (log.filtros.push([k, v]), consulta),
    not: () => consulta,
    order: () => consulta,
    range: async () => (falla ? { data: null, error: { message: 'x' } } : { data: filas, error: null }),
    insert: (fila) => {
      log.insertadas.push(fila)
      return { select: () => ({ single: async () => ({ data: { id: 'nueva' }, error: null }) }) }
    },
  }
  return { log, from: () => consulta }
}
const borrador = {
  source_permalink: 'https://www.instagram.com/reel/AAA/',
  caption: 'c',
  transcript: 't',
  adapted_script: 'HOOK: Mi gancho\n\nTexto',
  testimonio_id: null,
}
const autor = { tenantId: 't1', userId: 'u1', rol: 'marketing' }

test('aprobar un borrador crea la pieza guionizada con su referencia', async () => {
  const sb = bdFalsa([])
  assert.deepEqual(await asegurarPiezaDeBorrador(sb, borrador, autor), { id: 'nueva', creada: true })
  const [f] = sb.log.insertadas
  assert.equal(f.tenant_id, 't1')
  assert.equal(f.status, 'guionizado')
  assert.equal(f.title, 'Mi gancho')
  assert.equal(f.assigned_to, null)
  assert.deepEqual(sb.log.filtros, [['tenant_id', 't1']])
})

test('aprobar dos veces no duplica; sin guion queda como idea; el editor se la asigna', async () => {
  const repetida = bdFalsa([{ id: 'p9', reference_reel_url: 'https://instagram.com/p/AAA?x=1' }])
  assert.deepEqual(await asegurarPiezaDeBorrador(repetida, borrador, autor), { id: 'p9', creada: false })
  assert.equal(repetida.log.insertadas.length, 0)
  const sb = bdFalsa([])
  await asegurarPiezaDeBorrador(sb, { ...borrador, adapted_script: ' ' }, { ...autor, rol: 'editor' })
  assert.equal(sb.log.insertadas[0].status, 'idea')
  assert.equal(sb.log.insertadas[0].assigned_to, 'u1')
})

test('si no se puede comprobar el duplicado, no se crea nada', async () => {
  const sb = bdFalsa([], { falla: true })
  await assert.rejects(asegurarPiezaDeBorrador(sb, borrador, autor), /ya existe/)
  assert.equal(sb.log.insertadas.length, 0)
})
