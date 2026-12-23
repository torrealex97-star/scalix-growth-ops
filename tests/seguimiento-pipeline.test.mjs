import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { derivarEtapaSeguimiento } from '../lib/agenda/seguimiento-pipeline.ts'

test('una llamada asistida sin venta ni descarte va a seguimiento de pago', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'show' }), 'en_seguimiento_pago')
  assert.equal(derivarEtapaSeguimiento({ status: 'completed' }), 'en_seguimiento_pago')
  assert.equal(derivarEtapaSeguimiento({ status: 'seguimiento' }), 'en_seguimiento_pago')
  assert.equal(derivarEtapaSeguimiento({ status: 'scheduled', needs_followup: true }), 'en_seguimiento_pago')
})

test('la grabación de Fathom infiere asistencia cuando el estado seguía sin resolver', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'scheduled', hasFathomEvidence: true }), 'en_seguimiento_pago')
  assert.equal(derivarEtapaSeguimiento({ status: 'confirmed', hasFathomEvidence: true }), 'en_seguimiento_pago')
  // Un hueco sin grabación no se convierte en no-show ni en asistida.
  assert.equal(derivarEtapaSeguimiento({ status: 'scheduled' }), null)
  assert.equal(derivarEtapaSeguimiento({ status: 'confirmed', hasFathomEvidence: false }), null)
  // La asistencia probada por Fathom (status show) manda sobre un resultado viejo de no-show.
  assert.equal(derivarEtapaSeguimiento({ status: 'show', result: 'no_show' }), 'en_seguimiento_pago')
})

test('no-show va a pendiente de recontactar', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'no_show' }), 'pendiente_recontacto')
  assert.equal(derivarEtapaSeguimiento({ status: 'scheduled', result: 'no_show' }), 'pendiente_recontacto')
})

test('reagendada queda pendiente de nueva fecha', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'rescheduled' }), 'reagendado_pendiente')
})

test('venta activa, contacto vendido o resultado venta cierran la tarjeta', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'no_show', hasSale: true }), 'cerrado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', result: 'venta' }), 'cerrado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', contactLeadStatus: 'venta' }), 'cerrado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', contactLeadStatus: 'cliente' }), 'cerrado')
})

test('descartada, cancelada o lead descartado van a descualificado', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'show', result: 'no_interesado' }), 'descualificado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', result: 'no_cualificado' }), 'descualificado')
  assert.equal(derivarEtapaSeguimiento({ status: 'cancelled' }), 'descualificado')
  assert.equal(derivarEtapaSeguimiento({ status: 'no_show', result: 'no_cualificado' }), 'descualificado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', contactLeadStatus: 'descartado' }), 'descualificado')
})

test('una venta activa manda sobre cualquier descarte', () => {
  assert.equal(derivarEtapaSeguimiento({ status: 'cancelled', hasSale: true }), 'cerrado')
  assert.equal(derivarEtapaSeguimiento({ status: 'show', result: 'no_interesado', hasSale: true }), 'cerrado')
})

const page = readFileSync('app/[tenant]/crm/seguimiento/page.tsx', 'utf8')
const statusRoute = readFileSync('app/api/[tenant]/evergreen/appointments/status/route.ts', 'utf8')
const updateRoute = readFileSync('app/api/[tenant]/evergreen/appointments/update/route.ts', 'utf8')
const followUpRoute = readFileSync('app/api/[tenant]/evergreen/appointments/follow-up/route.ts', 'utf8')

test('el pipeline carga ventas activas y evidencia de Fathom para clasificar cada tarjeta', () => {
  assert.match(page, /from\('sales'\)[\s\S]*?ACTIVE_SALE_STATUSES/)
  assert.match(page, /hasSale:/)
  assert.match(page, /hasFathomEvidence: Boolean\(a\.fathom_meeting_id \|\| a\.recording_url\)/)
  assert.match(page, /RELEVANT_STATUSES.*'show'/)
  assert.match(page, /etapaLocalDe/)
})

test('las rutas de estado, marcado y seguimiento usan las mismas señales completas', () => {
  for (const route of [statusRoute, updateRoute, followUpRoute]) {
    assert.match(route, /derivarEtapaDeCita/)
    assert.match(route, /contacts\(lead_status\)/)
  }
  assert.match(statusRoute, /fathom_meeting_id, recording_url/)
  assert.match(updateRoute, /fathom_meeting_id/)
  assert.match(followUpRoute, /fathom_meeting_id, recording_url/)
})
