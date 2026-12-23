import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  ALL_FIELDS,
  INTEGRATION_ONLY_GROUPS,
  INTEGRATION_GROUPS,
  SECRET_KEYS,
  isKnownKey,
} from '../lib/integrations-catalog.ts'
import { claveValida } from '../lib/tracking/clave.ts'
import { pendientesDeMigrar } from '../lib/conectores/registro.ts'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('las claves de audiencias son configurables desde la app y no son secretas', () => {
  for (const k of ['AUDIENCIAS_ACTIVAS', 'AUDIENCIAS_DESTINOS']) {
    assert.ok(isKnownKey(k), `${k} debe estar en el catálogo (si no, el endpoint genérico la rechaza)`)
    assert.ok(!SECRET_KEYS.has?.(k) && !ALL_FIELDS.find((f) => f.key === k)?.secret, `${k} no es un secreto`)
  }
})

test('el grupo audiencias no añade tarjeta a la rejilla ni cuenta como proveedor por migrar', () => {
  assert.ok(INTEGRATION_GROUPS.some((g) => g.id === 'audiencias'))
  assert.ok(!INTEGRATION_ONLY_GROUPS.some((g) => g.id === 'audiencias'))
  assert.ok(!pendientesDeMigrar().includes('audiencias'))
})

test('la ficha tracking sigue en la rejilla, trae guía y la clave es opcional', () => {
  const g = INTEGRATION_ONLY_GROUPS.find((x) => x.id === 'tracking')
  assert.ok(g, 'tracking sigue siendo tarjeta (lleva a la pantalla completa)')
  assert.ok(g.pasos?.length >= 2, 'guía obligatoria')
  assert.ok(!g.required?.length, 'sin herramientas externas no falta nada: la clave no puede ser obligatoria')
  assert.match(JSON.stringify(g.pasos), /OPCIONAL/)
})

test('claveValida: vacías nunca pasan, coincidencia exacta sí', () => {
  assert.equal(claveValida('', ['abc']), false)
  assert.equal(claveValida('abc', ['']), false)
  assert.equal(claveValida('abc', ['  ', '']), false)
  assert.equal(claveValida('abc', ['abd']), false)
  assert.equal(claveValida('abc', ['abcd']), false)
  assert.equal(claveValida('abc', ['x', 'abc']), true)
})

test('el endpoint de eventos acepta la clave guardada por subcuenta (no solo el entorno)', () => {
  const r = read('app/api/[tenant]/evergreen/tracking/events/route.ts')
  assert.match(r, /getTenantConfig/)
  assert.match(r, /claveValida\(/)
  assert.doesNotMatch(r, /=== `Bearer \$\{secret\}`/, 'sin comparación directa con ===')
})

test('la pantalla única reúne los cuatro bloques y cada enlace de plataforma abre su ficha', () => {
  const c = read('components/tracking/TrackingAtribucion.tsx')
  for (const id of ['pixel', 'plataformas', 'audiencias', 'clave']) assert.match(c, new RegExp(`id="${id}"`))
  for (const comp of ['TrackingSitesPanel', 'ConversionesPanel', 'AudienciasPanel'])
    assert.match(c, new RegExp(`<${comp}`))
  for (const ficha of ['meta', 'tiktok', 'google_ads', 'conversiones']) assert.match(c, new RegExp(`'${ficha}'`))
  assert.match(c, /crypto\.getRandomValues/, 'generador de clave en el navegador')
  assert.match(c, /AbortController/, 'cancela las peticiones al salir')
})

test('Integraciones: la tarjeta tracking navega y ?abrir= abre una ficha', () => {
  const p = read('app/[tenant]/settings/integraciones/page.tsx')
  assert.match(p, /settings\/integraciones\/tracking/)
  assert.match(p, /get\('abrir'\)/)
})

test('la API de audiencias es de solo lectura, por subcuenta y no expone credenciales', () => {
  const r = read('app/api/[tenant]/evergreen/settings/integraciones/audiencias/route.ts')
  assert.match(r, /requireTenant/)
  assert.match(r, /\.eq\('tenant_id', auth\.tenantId\)/)
  assert.match(r, /head: true/)
  assert.doesNotMatch(r, /ACCESS_TOKEN\b.*:\s*cfg/, 'solo dice qué clave falta, nunca su valor')
  assert.doesNotMatch(r, /export async function (POST|PUT|PATCH|DELETE)/)
})
