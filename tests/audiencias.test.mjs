import test from 'node:test'
import assert from 'node:assert/strict'
import { audienciasActivas, destinosAudiencias } from '../lib/audiencias/config.ts'
import { filaMeta, construirPayloadMeta, hashTelefonoMeta } from '../lib/audiencias/meta.ts'
import { construirOperaciones, cuerpoCrearTrabajo } from '../lib/audiencias/google-ads.ts'
import { bajaMasiva, diferencias, ejecutarSincronizacionAudiencias } from '../lib/audiencias/sincronizar.ts'
import { leerSegmentos } from '../lib/audiencias/segmentos.ts'

const CFG = {
  AUDIENCIAS_ACTIVAS: '1',
  CONVERSIONES_CONSENTIMIENTO: 'asumir',
  META_ACCESS_TOKEN: 'token-de-prueba',
  AUDIENCIAS_DESTINOS: JSON.stringify({ compradoras: { meta: '1234567890' } }),
}

test('config: apagada por defecto y destinos explícitos validados', () => {
  assert.equal(audienciasActivas({}), false)
  assert.equal(audienciasActivas({ AUDIENCIAS_ACTIVAS: 'true' }), true)
  const ok = destinosAudiencias(CFG)
  assert.deepEqual(ok.destinos, { compradoras: { meta: '1234567890' } })
  const mal = destinosAudiencias({
    AUDIENCIAS_DESTINOS: JSON.stringify({
      inventado: { meta: '1234567890' },
      compradoras: { meta: 'abc', tiktok: '1' },
    }),
  })
  assert.deepEqual(mal.destinos, {})
  assert.equal(mal.errores.length, 3)
  assert.match(destinosAudiencias({ AUDIENCIAS_DESTINOS: '{no' }).errores[0], /JSON/)
})

test('meta: dos columnas hasheadas, teléfono sin «+» y sin datos → null', () => {
  const f = filaMeta('Persona@Example.com ', '+34600000000')
  assert.equal(f[0].length, 64)
  assert.equal(f[1], hashTelefonoMeta('+34600000000'))
  assert.deepEqual(filaMeta('persona@example.com', null)[1], '')
  assert.equal(filaMeta(null, null), null)
  assert.deepEqual(construirPayloadMeta([f]).schema, ['EMAIL_SHA256', 'PHONE_SHA256'])
})

test('google: altas y bajas son operaciones distintas y el consentimiento solo va en altas', () => {
  const filas = [
    { email: 'persona@example.com', phone: null },
    { email: null, phone: null },
  ]
  const altas = construirOperaciones(filas, false)
  const bajas = construirOperaciones(filas, true)
  assert.equal(altas.length, 1)
  assert.ok(altas[0].create)
  assert.ok(bajas[0].remove)
  assert.ok(cuerpoCrearTrabajo('1234567890', '55555', true).job.customerMatchUserListMetadata.consent)
  assert.equal(cuerpoCrearTrabajo('1234567890', '55555', false).job.customerMatchUserListMetadata.consent, undefined)
})

test('diferencias y baja masiva', () => {
  const d = diferencias(new Set(['a', 'b']), new Set(['b', 'c']))
  assert.deepEqual(d, { altas: ['a'], bajas: ['c'] })
  assert.equal(bajaMasiva(11, 20), true)
  assert.equal(bajaMasiva(10, 20), false)
  assert.equal(bajaMasiva(5, 6), false) // listas pequeñas: sin umbral
})

const contactos = [
  { id: 'k1', email: 'uno@example.com', phone: null },
  { id: 'k2', email: 'dos@example.com', phone: null },
  { id: 'k3', email: null, phone: null },
]
function fakes(over = {}) {
  const log = { meta: [], guardados: [], borrados: [] }
  return {
    log,
    deps: {
      sb: {},
      tenantId: 't1',
      leerCfg: async () => CFG,
      leerSegmentos: async () => ({
        compradoras: { ok: true, contactos: new Set(['k1', 'k3']) },
        asistieron_sin_comprar: { ok: false, error: 'x' },
        leads_sin_agenda: { ok: false, error: 'x' },
        no_show_sin_recuperar: { ok: false, error: 'x' },
      }),
      leerMiembros: async () => new Set(['k2']),
      leerContactos: async () => contactos,
      guardarMiembros: async (_s, _t, _g, _p, _a, ids) => (log.guardados.push(...ids), null),
      borrarMiembros: async (_s, _t, _g, _p, _a, ids) => (log.borrados.push(...ids), null),
      enviarMeta: async (_tk, aud, filas, borrar) => (
        log.meta.push({ aud, n: filas.length, borrar }),
        { ok: true, recibidos: filas.length }
      ),
      ahora: new Date('2026-12-21T22:30:00Z'),
      ...over,
    },
  }
}

test('motor: sube altas con datos, retira bajas y anota solo lo confirmado', async () => {
  const { deps, log } = fakes()
  const r = await ejecutarSincronizacionAudiencias(deps)
  assert.equal(r.activo, true)
  assert.equal(r.listas.length, 1)
  const l = r.listas[0]
  assert.deepEqual([l.altas, l.bajas, l.subidas, l.retiradas], [2, 1, 1, 1])
  assert.equal(l.omitidos.sin_datos_de_contacto, 1) // k3 no tiene correo ni teléfono
  assert.deepEqual(log.guardados, ['k1'])
  assert.deepEqual(log.borrados, ['k2'])
  assert.deepEqual(log.meta.map((m) => m.borrar).sort(), [false, true])
})

test('motor: apagado no hace nada; política exigir no sube pero sí retira', async () => {
  const off = fakes({ leerCfg: async () => ({}) })
  assert.equal((await ejecutarSincronizacionAudiencias(off.deps)).activo, false)
  assert.equal(off.log.meta.length, 0)

  const exigir = fakes({ leerCfg: async () => ({ ...CFG, CONVERSIONES_CONSENTIMIENTO: 'exigir' }) })
  const r = await ejecutarSincronizacionAudiencias(exigir.deps)
  assert.equal(r.listas[0].subidas, 0)
  assert.equal(r.listas[0].omitidos.sin_consentimiento, 2)
  assert.equal(r.listas[0].retiradas, 1)
})

test('motor: un segmento mal leído no se trata como vacío (no da de baja a nadie)', async () => {
  const f = fakes({
    leerSegmentos: async () => ({
      compradoras: { ok: false, error: 'lectura recortada' },
      asistieron_sin_comprar: { ok: false, error: 'x' },
      leads_sin_agenda: { ok: false, error: 'x' },
      no_show_sin_recuperar: { ok: false, error: 'x' },
    }),
  })
  const r = await ejecutarSincronizacionAudiencias(f.deps)
  assert.match(r.listas[0].errores[0], /no se toca la lista/)
  assert.equal(f.log.meta.length, 0)
})

test('motor: baja masiva bloqueada y fallo de envío no anota estado', async () => {
  const grande = new Set(Array.from({ length: 30 }, (_, i) => `m${i}`))
  const masiva = fakes({
    leerSegmentos: async () => ({
      compradoras: { ok: true, contactos: new Set() },
      asistieron_sin_comprar: { ok: false, error: 'x' },
      leads_sin_agenda: { ok: false, error: 'x' },
      no_show_sin_recuperar: { ok: false, error: 'x' },
    }),
    leerMiembros: async () => grande,
  })
  const r = await ejecutarSincronizacionAudiencias(masiva.deps)
  assert.equal(r.listas[0].bajas, 0)
  assert.equal(r.listas[0].omitidos.baja_masiva_bloqueada, 30)
  assert.equal(masiva.log.borrados.length, 0)

  const fallo = fakes({ enviarMeta: async () => ({ ok: false, error: 'rechazado' }) })
  const r2 = await ejecutarSincronizacionAudiencias(fallo.deps)
  assert.equal(fallo.log.guardados.length, 0)
  assert.equal(r2.listas[0].errores.length, 2)
})

test('segmentos: lectura fallida de ventas deja el segmento como no fiable', async () => {
  const q = (res) => {
    const o = {
      select: () => o,
      eq: () => o,
      in: () => o,
      not: () => o,
      gte: () => o,
      order: () => o,
      range: () => o,
      then: (f) => f(res),
    }
    return o
  }
  const sb = {
    from: (t) => q(t === 'sales' ? { data: null, error: { message: 'caída' } } : { data: [], error: null }),
  }
  const r = await leerSegmentos(sb, 't1', new Date('2026-12-21T22:00:00Z'))
  assert.equal(r.compradoras.ok, false)
  assert.equal(r.asistieron_sin_comprar.ok, false)
})
