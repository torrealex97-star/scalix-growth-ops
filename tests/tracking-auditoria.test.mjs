// Auditoría de tracking: cita sin estado y UTM con marcadores sin rellenar.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { auditarTracking } from '../lib/tracking/auditoria.ts'
import { esValorUtmSinResolver, parametrosMeta, validarUrlUtm } from '../lib/tracking/utm.ts'

const AHORA = '2026-12-20T12:00:00Z'
const cita = (id, status, appointment_datetime, extra = {}) => ({
  id,
  contact_id: 'c1',
  status,
  appointment_datetime,
  ...extra,
})

test('cita sin estado: pasada de más de 24 h y aún agendada/confirmada/seguimiento', () => {
  const h = auditarTracking({
    ahora: AHORA,
    atribuciones: [],
    citas: [
      cita('a', 'scheduled', '2026-12-18T10:00:00Z'),
      cita('b', 'confirmed', '2026-12-19T10:00:00Z'),
      cita('c', 'seguimiento', '2026-12-10T10:00:00Z'),
      cita('d', 'scheduled', '2026-12-19T13:00:00Z'),
    ],
  })
  assert.deepEqual(h.map((x) => x.ref).sort(), ['a', 'b', 'c'])
  assert.ok(h.every((x) => x.tipo === 'cita_sin_estado'))
})

test('cita sin estado: no marca las ya resueltas ni las de hoy o futuras', () => {
  const h = auditarTracking({
    ahora: AHORA,
    atribuciones: [],
    citas: [
      cita('a', 'show', '2026-12-01T10:00:00Z'),
      cita('b', 'no_show', '2026-12-01T10:00:00Z'),
      cita('c', 'cancelled', '2026-12-01T10:00:00Z'),
      cita('d', 'rescheduled', '2026-12-01T10:00:00Z'),
      cita('e', 'scheduled', '2026-12-20T09:00:00Z'),
      cita('f', 'scheduled', '2026-12-25T09:00:00Z'),
      cita('g', 'scheduled', 'fecha-rota'),
    ],
  })
  assert.deepEqual(h, [])
})

test('valores UTM sin resolver: xxxxx, macros sin sustituir y basura típica', () => {
  for (const v of [
    'xxxxx',
    'XXXXX',
    '{{campaign.id}}',
    '%7B%7Bcampaign.id%7D%7D',
    '{campaign.id}',
    '[campaign]',
    'undefined',
    'null',
  ])
    assert.equal(esValorUtmSinResolver(v), true, v)
  for (const v of ['facebook', 'cpc', 'ig_bio', '120211234567890123', 'webinar-dic', '', null, undefined, 'taxi'])
    assert.equal(esValorUtmSinResolver(v), false, String(v))
})

test('utm sin resolver: se avisa por registro, citas y atribuciones, con los campos afectados', () => {
  const h = auditarTracking({
    ahora: AHORA,
    citas: [cita('a', 'show', '2026-12-19T10:00:00Z', { utm_source: 'ig', utm_campaign: 'xxxxx' })],
    atribuciones: [
      { id: 'x1', contact_id: 'c1', utm_source: 'facebook', utm_campaign: '{{campaign.id}}', utm_content: 'xxxxx' },
      { id: 'x2', contact_id: 'c2', utm_source: 'facebook', utm_campaign: '120211234567890123' },
    ],
  })
  assert.equal(h.length, 2)
  assert.match(h[0].detalle, /utm_campaign/)
  assert.match(h[1].detalle, /utm_campaign.*utm_content/)
  assert.ok(h.every((x) => x.tipo === 'utm_sin_resolver'))
})

test('validarUrlUtm marca xxxxx como error pero deja pasar las macros de Meta bien formadas', () => {
  const mal = validarUrlUtm('https://x.com/?utm_source=ig&utm_medium=bio&utm_campaign=xxxxx&utm_content=a')
  assert.ok(mal.some((a) => a.nivel === 'error' && /utm_campaign/.test(a.mensaje) && /xxxxx/.test(a.mensaje)))
  const bien = validarUrlUtm(
    `https://x.com/?utm_source=facebook&utm_medium=paid&utm_campaign=${encodeURIComponent('{{campaign.name}}')}&utm_content=${encodeURIComponent('{{ad.name}}')}`
  )
  assert.ok(!bien.some((a) => /marcador sin rellenar/.test(a.mensaje)), 'las macros oficiales de Meta no son basura')
  assert.ok(parametrosMeta().includes('campaign'))
})

test('ruta: solo admin/director, filtra por subcuenta y no escribe', () => {
  const src = readFileSync('app/api/[tenant]/evergreen/tracking/integridad/route.ts', 'utf8')
  assert.match(src, /\['admin', 'director'\]/)
  assert.equal((src.match(/\.eq\('tenant_id', t\)/g) ?? []).length, 2)
  assert.doesNotMatch(src, /\.(insert|update|delete|upsert)\(/)
})
