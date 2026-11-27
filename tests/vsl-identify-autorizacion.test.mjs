import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { origenIdentidadPermitido } from '../lib/vsl/tracking.ts'

// `/api/vsl/identify` escribe email/nombre (PII) sobre una sesión. El UUID no puede ser la única
// capacidad: se exige que el Origin sea el de la app o uno de los dominios del pixel de la
// subcuenta (la misma allowlist de `tracking_sites` que ya usa `/api/track/[site]`).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const route = readFileSync(join(root, 'app/api/vsl/identify/route.ts'), 'utf8')
const APP = 'https://app.scalix.test'

const sitio = (allowed_origins, allow_localhost = false) => ({ allowed_origins, allow_localhost })

test('sin Origin ni Referer no hay credencial: se rechaza', () => {
  assert.equal(origenIdentidadPermitido(null, APP, []), false)
  assert.equal(origenIdentidadPermitido(null, APP, [sitio(['https://landing.cliente.test'])]), false)
})

test('el propio origen de la app (embed same-origin) sigue permitido', () => {
  assert.equal(origenIdentidadPermitido(APP, APP, []), true)
  assert.equal(origenIdentidadPermitido(`${APP}/`, APP, []), true)
})

test('un dominio del pixel de la subcuenta está permitido; uno ajeno no', () => {
  const sitios = [sitio(['https://landing.cliente.test'])]
  assert.equal(origenIdentidadPermitido('https://landing.cliente.test', APP, sitios), true)
  assert.equal(origenIdentidadPermitido('https://atacante.test', APP, sitios), false)
  assert.equal(origenIdentidadPermitido('https://landing.cliente.test.evil.test', APP, sitios), false)
})

test('localhost solo si el sitio lo permite (desarrollo)', () => {
  assert.equal(origenIdentidadPermitido('http://localhost:3000', APP, [sitio([], false)]), false)
  assert.equal(origenIdentidadPermitido('http://localhost:3000', APP, [sitio([], true)]), true)
})

test('la ruta consulta la allowlist de la subcuenta y rechaza con 403', () => {
  assert.match(route, /origenIdentidadPermitido/, 'la decisión debe pasar por el helper existente')
  assert.match(
    route,
    /SELECT allowed_origins, allow_localhost FROM tracking_sites WHERE tenant_id =/,
    'allowlist por subcuenta'
  )
  assert.match(route, /status: 403/, 'sin origen autorizado no se escribe')
  assert.match(
    route,
    /WHERE id = \$\{sessionId\} AND tenant_id = \$\{sesion\.tenant_id\}/,
    'el UPDATE se acota a la subcuenta leída'
  )
  assert.match(route, /SET\s+lead_email = COALESCE/, 'el flujo legítimo sigue escribiendo email/nombre igual que antes')
})
