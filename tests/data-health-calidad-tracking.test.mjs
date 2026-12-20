import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calidadTracking, rutaDe, utmRoto } from '../lib/data-health/calidad-tracking.ts'

const AHORA = new Date('2026-12-20T10:00:00Z')
const dia = (n) => new Date(AHORA.getTime() - n * 86_400_000).toISOString()
const ses = (n, ruta, utm = 'IG', medium = 'Bio') => ({
  landingUrl: `https://dominio.test${ruta}?x=1`,
  utmSource: utm,
  utmMedium: medium,
  startedAt: dia(n),
})
const base = { sesiones: [], agendas: [], ahora: AHORA, rutasVigiladas: ['/c-agenda'] }

test('utmRoto detecta plantillas sin resolver y literales nulos', () => {
  assert.equal(utmRoto('{{campaign.id}}'), true)
  assert.equal(utmRoto('%7B%7Bad.id%7D%7D'), true)
  assert.equal(utmRoto('undefined'), true)
  assert.equal(utmRoto('IG'), false)
  assert.equal(utmRoto(''), false)
  assert.equal(utmRoto(null), false)
})

test('rutaDe quita protocolo, dominio, query y barra final', () => {
  assert.equal(rutaDe('https://a.test/vsl?utm=1#x'), '/vsl')
  assert.equal(rutaDe('a.test/blog/post/'), '/blog/post')
  assert.equal(rutaDe('https://a.test'), '/')
  assert.equal(rutaDe(null), null)
})

test('alerta crítica por utm roto con el recuento', () => {
  const r = calidadTracking({ ...base, sesiones: [ses(0, '/vsl', '{{campaign.id}}', 'paid'), ses(0, '/vsl')] })
  assert.equal(r.utmsRotos[0].sesiones, 1)
  assert.equal(r.alertas.find((a) => a.codigo === 'utm_roto').nivel, 'critica')
})

test('página muerta: tuvo tráfico antes y lleva más de 3 días sin sesiones', () => {
  const r = calidadTracking({ ...base, sesiones: [ses(10, '/c-agenda'), ses(5, '/c-agenda')] })
  assert.equal(r.paginasMuertas[0].ruta, '/c-agenda')
  assert.equal(r.paginasMuertas[0].ultimaSesion, '2026-12-15')
})

test('página con tráfico reciente o sin historial no se marca', () => {
  assert.equal(
    calidadTracking({ ...base, sesiones: [ses(10, '/c-agenda'), ses(1, '/c-agenda')] }).paginasMuertas.length,
    0
  )
  assert.equal(calidadTracking({ ...base, sesiones: [ses(1, '/otra')] }).paginasMuertas.length, 0)
  assert.equal(calidadTracking({ ...base, sesiones: [] }).paginasMuertas.length, 0)
})

test('sesiones sin utm: avisa a partir del 20%', () => {
  const sin = { ...ses(0, '/vsl'), utmSource: null, utmMedium: null }
  const r = calidadTracking({ ...base, sesiones: [sin, ses(0, '/vsl'), ses(0, '/vsl'), ses(0, '/vsl')] })
  assert.equal(r.sesionesSinUtmPct, 25)
  assert.ok(r.alertas.some((a) => a.codigo === 'sesiones_sin_utm'))
  const ok = calidadTracking({ ...base, sesiones: [ses(0, '/vsl'), ses(0, '/vsl')] })
  assert.equal(ok.alertas.length, 0)
})

test('agendas: excluye pruebas y avisa si la mitad no tiene setter', () => {
  const a = (setterId, extra = {}) => ({ createdAt: dia(1), utmSource: 'IG', setterId, ...extra })
  const r = calidadTracking({ ...base, agendas: [a(null), a(null), a('s1'), a(null, { esPrueba: true })] })
  assert.equal(r.agendas, 3)
  assert.equal(r.agendasSinSetter, 2)
  assert.ok(r.alertas.some((x) => x.codigo === 'agendas_sin_setter'))
})

test('sin datos no hay alertas ni divisiones por cero', () => {
  const r = calidadTracking(base)
  assert.equal(r.sesionesSinUtmPct, 0)
  assert.deepEqual(r.alertas, [])
})

// --- Cobertura de ad_id en tráfico de pago ---
const pago = (n, adId = null) => ({ ...ses(n, '/vsl', 'facebook', 'paid'), esPago: true, adId })

test('pagoSinAdIdPct mide solo las sesiones de pago y avisa si el ad_id casi nunca llega', () => {
  const sesiones = [...Array.from({ length: 20 }, () => pago(0)), pago(0, '120210000000001'), ses(0, '/vsl', 'IG')]
  const r = calidadTracking({ ...base, sesiones })
  assert.equal(r.sesionesPago, 21)
  assert.equal(r.pagoSinAdIdPct, 95.2)
  assert.ok(r.alertas.some((a) => a.codigo === 'ad_id_ausente' && a.nivel === 'aviso'))
})

test('sin tráfico de pago o con poca muestra no se da la alerta de ad_id', () => {
  const poca = calidadTracking({ ...base, sesiones: Array.from({ length: 5 }, () => pago(0)) })
  assert.equal(poca.sesionesPago, 5)
  assert.ok(!poca.alertas.some((a) => a.codigo === 'ad_id_ausente'))
  const ninguna = calidadTracking({ ...base, sesiones: [ses(0, '/vsl')] })
  assert.equal(ninguna.sesionesPago, 0)
  assert.equal(ninguna.pagoSinAdIdPct, 0)
})

test('un ad_id con plantilla sin resolver cuenta como ausente', () => {
  const sesiones = Array.from({ length: 20 }, () => pago(0, '{{ad.id}}'))
  const r = calidadTracking({ ...base, sesiones })
  assert.equal(r.pagoSinAdIdPct, 100)
})

test('con ad_id presente en el tráfico de pago no hay alerta', () => {
  const sesiones = Array.from({ length: 20 }, () => pago(0, '120210000000009'))
  const r = calidadTracking({ ...base, sesiones })
  assert.equal(r.pagoSinAdIdPct, 0)
  assert.ok(!r.alertas.some((a) => a.codigo === 'ad_id_ausente'))
})
