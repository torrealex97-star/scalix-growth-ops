// Avisos a GHL desde la auditoría de integridad: plan (qué se etiqueta) y ejecución (tope, sin permiso, sin importes).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { aplicarAvisos, planificarAvisos } from '../lib/ghl/avisosIntegridad.ts'

const h = (tipo, contactId, ref = 'x') => ({ tipo, ref, detalle: '500 € vencida', contactId })

test('plan: un aviso por contacto y etiqueta, aunque tenga varias cuotas vencidas', () => {
  const plan = planificarAvisos(
    [h('cuota_vencida_sin_cobrar', 'c1', 'q1'), h('cuota_vencida_sin_cobrar', 'c1', 'q2'), h('venta_sin_pago', 'c1')],
    new Map([['c1', 'g1']])
  )
  assert.deepEqual(plan.avisos.map((a) => a.etiqueta).sort(), ['app-cuota-vencida', 'app-venta-sin-pago'])
  assert.deepEqual(plan.porEtiqueta, { 'app-cuota-vencida': 1, 'app-venta-sin-pago': 1 })
})

test('plan: separa los sin ficha de GHL y los sin contacto; ignora hallazgos sin acción definida', () => {
  const plan = planificarAvisos(
    [h('cuota_vencida_sin_cobrar', 'c2'), h('suscripcion_termina_antes', null), h('fee_stripe_sin_volcar', 'c1')],
    new Map([
      ['c1', 'g1'],
      ['c2', null],
    ])
  )
  assert.equal(plan.avisos.length, 0)
  assert.equal(plan.sinFichaGhl, 1)
  assert.equal(plan.sinContacto, 1)
})

const avisos = (n) =>
  Array.from({ length: n }, (_, i) => ({ contactId: `c${i}`, ghlContactId: `g${i}`, etiqueta: 'app-cuota-vencida' }))
const fetchOk = () => {
  const llamadas = []
  return {
    llamadas,
    fetchImpl: async (u, init) => (
      llamadas.push({ u: String(u), body: init.body }),
      new Response('{}', { status: 200 })
    ),
  }
}

test('ejecución: respeta el tope por llamada y dice cuántos quedan', async () => {
  const { fetchImpl, llamadas } = fetchOk()
  const r = await aplicarAvisos(avisos(5), { token: 't', tope: 3, deadline: Date.now() + 10_000, fetchImpl })
  assert.equal(r.aplicados, 3)
  assert.equal(r.pendientes, 2)
  assert.equal(r.parada, 'tope')
  assert.equal(llamadas.length, 3)
})

test('ejecución: a GHL solo viaja la etiqueta (ni importes ni ids de la app)', async () => {
  const { fetchImpl, llamadas } = fetchOk()
  await aplicarAvisos(avisos(1), { token: 't', tope: 10, deadline: Date.now() + 10_000, fetchImpl })
  assert.deepEqual(JSON.parse(llamadas[0].body), { tags: ['app-cuota-vencida'] })
  assert.match(llamadas[0].u, /\/contacts\/g0\/tags$/)
})

test('ejecución: un 403 para en seco en vez de martillear a GHL', async () => {
  let n = 0
  const fetchImpl = async () => (n++, new Response('{}', { status: 403 }))
  const r = await aplicarAvisos(avisos(10), { token: 't', tope: 100, deadline: Date.now() + 10_000, fetchImpl })
  assert.equal(n, 1)
  assert.equal(r.parada, 'sin_permiso')
  assert.equal(r.aplicados, 0)
  assert.match(r.fallidos[0].error, /contacts\.write/)
  assert.equal(r.pendientes, 9)
})

test('ejecución: un fallo suelto (404) no corta el resto', async () => {
  let n = 0
  const fetchImpl = async () => new Response('{}', { status: n++ === 0 ? 404 : 200 })
  const r = await aplicarAvisos(avisos(3), { token: 't', tope: 100, deadline: Date.now() + 10_000, fetchImpl })
  assert.equal(r.aplicados, 2)
  assert.equal(r.fallidos.length, 1)
  assert.equal(r.parada, null)
})

test('ejecución: sin tiempo, no empieza más llamadas', async () => {
  const { fetchImpl, llamadas } = fetchOk()
  const r = await aplicarAvisos(avisos(3), { token: 't', tope: 100, deadline: Date.now() - 1, fetchImpl })
  assert.equal(llamadas.length, 0)
  assert.equal(r.parada, 'tiempo')
})

test('ruta: ensayo por defecto, solo admin/director, filtra por subcuenta y deja traza', () => {
  const src = readFileSync('app/api/[tenant]/evergreen/finanzas/integridad/avisar-ghl/route.ts', 'utf8')
  assert.match(src, /cuerpo\.confirmar === true/, 'solo escribe con confirmar:true explícito')
  assert.match(src, /\['admin', 'director'\]/)
  assert.match(src, /\.eq\('tenant_id', t\)/)
  assert.match(src, /audit_logs/)
  assert.doesNotMatch(src, /gross_amount|detalle/, 'a GHL no se le pasan importes ni el detalle del hallazgo')
})
